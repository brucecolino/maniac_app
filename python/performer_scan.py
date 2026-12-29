"""Libreria: chi c'è nei video. Legge il catalogo in sola lettura e manda i risultati su
stdout, una riga JSON per evento; nel catalogo scrive solo library/service.js.

  check   --model M                      cosa manca da scaricare
  run     --db library.sqlite --data DIR --job job.json
  match   --db library.sqlite --model M  riabbina i volti già trovati (nessun video letto)
  groups  --db library.sqlite --model M  raggruppa i volti senza nome
"""
import argparse
import base64
import hashlib
import json
import os
import queue
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import models, performers  # noqa: E402

MIN_FACE = 40          # altezza in pixel sotto cui un volto non dice chi è
LEARN_FILES = 4        # video per performer da cui imparare
DETAIL = {'normal': dict(every=60, lo=32, hi=48), 'fine': dict(every=15, lo=48, hi=160)}
STASH_IMG = 'https://stashdb.org/'


def emit(**o):
    sys.stdout.write(json.dumps(o, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def pack(e):
    return base64.b64encode(np.asarray(e, np.float16).tobytes()).decode()


def unpack(b):
    e = np.frombuffer(b, np.float16).astype(np.float32)
    return e / max(1e-9, float(np.linalg.norm(e)))


def file_key(f):
    h = f['oshash'] or ''
    return h if len(h) == 16 else hashlib.sha1(f['path'].encode('utf-8', 'replace')).hexdigest()[:16]


class Catalog:
    def __init__(self, path, model):
        self.db = sqlite3.connect(Path(path).as_uri() + '?mode=ro', uri=True, timeout=30)
        self.db.row_factory = sqlite3.Row
        self.model = model

    def all(self, sql, *p):
        return self.db.execute(sql, p).fetchall()

    def file(self, fid):
        r = self.all('SELECT id, path, oshash, duration, name FROM files WHERE id = ? AND missing = 0', fid)
        return dict(r[0]) if r else None

    def cast(self, fid):
        return [r[0] for r in self.all("SELECT performer_id FROM file_performers WHERE file_id = ? AND source <> 'face'", fid)]

    def banned(self, fid):
        """Nomi che l'utente ha già scartato per questo video (vale l'ultimo giudizio)."""
        v = {}
        for r in self.all("SELECT value, verdict FROM labels WHERE file_id = ? AND kind = 'performer' ORDER BY id", fid):
            v[r[0]] = r[1]
        return [int(k) for k, ok in v.items() if not ok and str(k).isdigit()]

    def faces(self, fid):
        return self.all('SELECT * FROM faces WHERE file_id = ? AND model = ? ORDER BY idx', fid, self.model)

    def analyzed(self):
        return {r[0] for r in self.all("SELECT id FROM files WHERE json_extract(stages, '$.faces') = ?", self.model)}

    def folder_files(self):
        """performer -> video che l'utente ha già messo sotto il suo nome."""
        out = {}
        for r in self.all("""SELECT fp.performer_id, f.id FROM file_performers fp JOIN files f ON f.id = fp.file_id
                WHERE f.missing = 0 AND fp.source IN ('folder', 'user') ORDER BY f.duration IS NULL, f.duration"""):
            out.setdefault(r[0], []).append(r[1])
        return out


def load_gallery(cat, cfg):
    g = performers.Gallery(cfg)
    for r in cat.all('SELECT performer_id, COUNT(*) FROM file_performers GROUP BY performer_id'):
        g.files[r[0]] = r[1]
    for r in cat.all('SELECT id, gender FROM performers WHERE gender IS NOT NULL'):
        g.gender[r[0]] = r[1]
    for r in cat.all('SELECT performer_id, emb FROM performer_photos WHERE model = ? AND emb IS NOT NULL', cat.model):
        g.add_photo(r[0], unpack(r[1]))
    for r in cat.all("SELECT performer_id, emb FROM faces WHERE model = ? AND source = 'user' AND performer_id IS NOT NULL", cat.model):
        g.add_user(r[0], unpack(r[1]))
    return g


def learn_folder(cat, g, cfg, pid, files, fresh):
    """Volto ricorrente nella cartella del performer, dai video già analizzati."""
    vids = {}
    for f in files:
        rows = fresh.get(f) or [(unpack(r['emb']), r['n']) for r in cat.faces(f)]
        if rows:
            vids[f] = rows
    e = performers.recurring(vids, cfg['same'])
    # Se non è il volto della sua foto, a tornare in quella cartella è qualcun altro.
    if e is None or (pid in g.photo and float(g.photo[pid] @ e) < cfg['possible']):
        return False
    g.add_folder(pid, e)
    return True


class Engine:
    def __init__(self, model, gpu=True):
        models.use_runtime()
        from engine import faces, frames
        self.f, self.frames = faces, frames
        self.cfg = models.EMBEDDERS[model]
        self.det = faces.Detector('scrfd', models.path(models.DETECTOR), gpu)
        self.emb = faces.Embedder('arc', models.path(self.cfg['file']), gpu)
        self.gpu = faces.on_gpu(self.det.sess) and faces.on_gpu(self.emb.sess)

    def photo(self, img):
        r = self.det.detect(img)
        if not len(r):
            return None, None
        b = r[((r[:, 2] - r[:, 0]) * (r[:, 3] - r[:, 1])).argmax()]
        e, _ = self.emb.embed([self.f.align(img, b[5:])])
        return e[0], b

    def video(self, frames_iter):
        """[(impronta, n, qualità, istante migliore, istanti, ritaglio)] ordinati per presenza."""
        meta, crops, wide = [], [], []
        shown = 0
        for t, img in frames_iter:
            shown += 1
            for r in self.det.detect(img):
                h = r[3] - r[1]
                if h < MIN_FACE:
                    continue
                q = float(performers.quality(h, r[4], self.f.frontal(r[5:])))
                meta.append((t, q))
                crops.append(self.f.align(img, r[5:]))
                wide.append(square(img, r, 1.7, 160))
        if not shown:
            raise RuntimeError('non riesco a leggere nessun fotogramma')
        e, _ = self.emb.embed(crops)
        q = np.array([m[1] for m in meta])
        out = []
        for k in performers.clusters(e, self.cfg['same']):
            if len(k) < 2 and q[k].max() <= 0.5:
                continue
            b = k[q[k].argmax()]
            out.append(dict(emb=performers.centroid(e[k], q[k]), n=len(k), q=round(float(q[b]), 3), t=round(meta[b][0], 1),
                            times=sorted({round(meta[i][0], 1) for i in k}), crop=wide[b]))
        out.sort(key=lambda c: (-c['n'], -c['q']))
        return out[:24]


def square(img, box, k, side):
    import cv2
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    r = max(box[2] - box[0], box[3] - box[1]) * k / 2
    m = np.float32([[side / (2 * r), 0, side / 2 - cx * side / (2 * r)], [0, side / (2 * r), side / 2 - cy * side / (2 * r)]])
    return cv2.warpAffine(img, m, (side, side), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


def save_jpg(img, dest, q=88):
    import cv2
    ok, b = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, q])
    if ok:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest + '.part', 'wb') as f:
            f.write(b.tobytes())
        os.replace(dest + '.part', dest)


# ── foto dei performer già in catalogo ──────────────────────────────────
def fetch_photos(cat, eng, g, data):
    todo = [dict(r) for r in cat.all('''SELECT p.id, p.stash_id FROM performers p LEFT JOIN performer_photos ph ON ph.performer_id = p.id
            WHERE p.stash_id IS NOT NULL AND (ph.performer_id IS NULL OR ph.model <> ? OR
              (ph.emb IS NULL AND ph.updated < ?))''', cat.model, int(time.time()) - 30 * 86400)]
    if not todo:
        return
    import cv2
    import stashdb
    import urllib.request
    if not stashdb._load_key():
        emit(type='warn', text='Chiave StashDB mancante: non scarico foto nuove, riconosco solo chi ha già una foto, una cartella o un volto confermato.')
        return
    key, done, fails = stashdb._load_key(), 0, 0
    dirp = os.path.join(data, 'performers')

    def get(job):
        p, url = job
        dest = os.path.join(dirp, '%d.jpg' % p['id'])
        if os.path.exists(dest):
            return p, cv2.imdecode(np.fromfile(dest, np.uint8), cv2.IMREAD_COLOR)
        if not url:
            return p, None
        for a in range(3):
            try:
                req = urllib.request.Request(url + '?size=600', headers={'ApiKey': key, 'User-Agent': 'Maniac/1.0 (StashDB-Client)'})
                with urllib.request.urlopen(req, timeout=30) as r:
                    img = cv2.imdecode(np.frombuffer(r.read(15_000_000), np.uint8), cv2.IMREAD_COLOR)
                if img is not None:
                    k = 900 / max(img.shape[:2])
                    if k < 1:
                        img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
                    save_jpg(img, dest)
                return p, img
            except Exception:
                time.sleep(1.5 * (a + 1))
        return p, False

    emit(type='phase', phase='photos', done=0, total=len(todo))
    with ThreadPoolExecutor(4) as ex:
        for i in range(0, len(todo), 40):
            ch = todo[i:i + 40]
            need = [p for p in ch if not os.path.exists(os.path.join(dirp, '%d.jpg' % p['id']))]
            urls = {}
            if need:
                qy = 'query{' + ' '.join('p%d:findPerformer(id:%s){images{url width height}}' % (j, json.dumps(p['stash_id'])) for j, p in enumerate(need)) + '}'
                d, err = stashdb._gql(qy, timeout=60)
                if d is None:
                    fails += 1
                    emit(type='warn', text='StashDB: ' + str(err)[:120])
                    if fails >= 3:
                        return
                    continue
                for j, p in enumerate(need):
                    im = [x for x in ((d.get('p%d' % j) or {}).get('images') or []) if str(x.get('url', '')).startswith(STASH_IMG)]
                    if im:
                        urls[p['id']] = next((x for x in im if x['height'] >= x['width']), im[0])['url']
            for p, img in ex.map(get, [(p, urls.get(p['id'])) for p in ch]):
                done += 1
                if img is False:
                    continue
                e = None
                if img is not None:
                    e, b = eng.photo(img)
                    if b is None:
                        s = min(img.shape[:2])
                        b = np.array([(img.shape[1] - s) / 2, 0, (img.shape[1] + s) / 2, s], np.float32)
                        av = square(img, b, 1.0, 240)
                    else:
                        av = square(img, b, 1.9, 240)
                    save_jpg(av, os.path.join(dirp, '%d_a.jpg' % p['id']))
                    if e is not None:
                        g.add_photo(p['id'], e)
                emit(type='photo', id=p['id'], image=img is not None, emb=pack(e) if e is not None else None)
            emit(type='phase', phase='photos', done=done, total=len(todo))
            time.sleep(0.15)


# ── lettura dei video: tre alla volta, la scheda video lavora su uno ────
class Reader:
    def __init__(self, frames, files, opts, workers=3):
        self.frames, self.files, self.opts = frames, files, opts
        self.q = [queue.Queue(32) for _ in files]
        self.next, self.lock, self.dead = 0, threading.Lock(), set()
        self.gate = threading.Semaphore(workers + 1)
        for _ in range(min(workers, len(files))):
            threading.Thread(target=self._work, daemon=True).start()

    def _work(self):
        while True:
            self.gate.acquire()
            with self.lock:
                i, self.next = self.next, self.next + 1
            if i >= len(self.files):
                self.gate.release()
                return
            try:
                for x in self.frames.sample(self.files[i]['path'], **self.opts):
                    if i in self.dead:
                        break
                    self.q[i].put(x)
                self.q[i].put(None)
            except Exception as e:
                self.q[i].put(e)

    def read(self, i):
        try:
            while True:
                x = self.q[i].get()
                if x is None:
                    return
                if isinstance(x, Exception):
                    raise x
                yield x
        finally:
            # Anche se l'analisi si ferma a metà video, il lettore non deve restare bloccato.
            self.dead.add(i)
            while not self.q[i].empty():
                self.q[i].get_nowait()
            self.gate.release()


def assign(cat, g, fid, embs, times):
    return g.match(np.stack(embs) if embs else np.zeros((0, 512), np.float32), times, cat.cast(fid), cat.banned(fid))


def scan(cat, eng, g, files, detail, data, phase, on_file):
    """Legge i video, trova i volti e manda il risultato di ciascuno."""
    rd = Reader(eng.frames, files, DETAIL[detail])
    t0 = time.time()
    for i, f in enumerate(files):
        emit(type='phase', phase=phase, done=i, total=len(files), name=f['name'],
             eta=round((time.time() - t0) / i * (len(files) - i)) if i >= 3 else None)
        try:
            cl = eng.video(rd.read(i))
        except Exception as e:
            gone = not os.path.exists(f['path'])
            emit(type='error', id=f['id'], name=f['name'], error='il file non è più lì' if gone else str(e)[:200])
            continue
        key = file_key(f)
        for j, c in enumerate(cl):
            c['img'] = '%s_%d' % (key, j)
            save_jpg(c.pop('crop'), os.path.join(data, 'faces', key[:2], c['img'] + '.jpg'))
        on_file(f, cl)
    emit(type='phase', phase=phase, done=len(files), total=len(files))


def send(cat, g, f, cl, detail):
    """Abbina e manda. I nomi dati dall'utente passano al volto nuovo che somiglia al vecchio."""
    m = assign(cat, g, f['id'], [c['emb'] for c in cl], [c['times'] for c in cl])
    old = [(r['performer_id'], r['source'], unpack(r['emb'])) for r in cat.faces(f['id']) if r['source'] in ('user', 'ignored')]
    rows = []
    for c, a in zip(cl, m):
        src = 'auto'
        near = max(old, key=lambda o: float(o[2] @ c['emb']), default=None)
        if near and float(near[2] @ c['emb']) >= g.cfg['same'] + 0.1:
            src = near[1]
            a = dict(performer=near[0], conf='certain' if near[0] else None, score=1.0 if near[0] else None, candidates=[])
        rows.append(dict(emb=pack(c['emb']), n=c['n'], q=c['q'], t=c['t'], times=c['times'], img=c['img'], source=src, **a))
    dur = f.get('duration') or (max((c['times'][-1] for c in cl), default=0) * 1.02)
    p = DETAIL[detail]
    n = max(p['lo'], min(p['hi'], int(dur / p['every']))) if dur else p['lo']
    emit(type='item', id=f['id'], name=f['name'], model=cat.model, step=round(dur * 0.96 / max(1, n), 2), faces=rows)
    return sum(1 for r in rows if r['performer'] and r['conf'] != 'possible')


def rematch(cat, g, fid):
    rows = [r for r in cat.faces(fid)]
    a = assign(cat, g, fid, [unpack(r['emb']) for r in rows], [json.loads(r['times']) for r in rows])
    emit(type='match', id=fid, faces=[dict(id=r['id'], **x) for r, x in zip(rows, a) if r['source'] == 'auto'])


def cmd_run(a):
    job = json.load(open(a.job, encoding='utf-8'))
    model = job.get('model') or models.DEFAULT
    cfg = models.EMBEDDERS[model]
    models.ensure(model, lambda n, d, t: emit(type='phase', phase='download', name=n, done=d, total=t))
    emit(type='phase', phase='start')
    cat = Catalog(a.db, model)
    eng = Engine(model, job.get('gpu', True))
    emit(type='engine', gpu=eng.gpu, model=model)
    g = load_gallery(cat, cfg)
    if job.get('photos', True):
        fetch_photos(cat, eng, g, a.data)
    detail = job.get('detail') if job.get('detail') in DETAIL else 'normal'
    done = cat.analyzed()
    wanted = [i for i in dict.fromkeys(job.get('ids') or [])]
    fresh, seen = {}, set()

    # 1. Impara il volto di chi ha una cartella: pochi video a testa, poi valgono per tutti.
    own = cat.folder_files()
    teach, learned = {}, []
    if job.get('learn', True):
        for pid, fl in own.items():
            if len(fl) < 2:
                continue
            have = [f for f in fl if f in done]
            mid = [f for f in fl if f not in done]
            step = max(1, len(mid) // LEARN_FILES)
            teach[pid] = have[:LEARN_FILES * 2] + mid[step // 2::step][:max(0, LEARN_FILES - len(have))]
        todo = [f for f in dict.fromkeys(x for l in teach.values() for x in l) if f not in done]
        fs = [f for f in map(cat.file, todo) if f]
        if fs:
            def keep(f, cl):
                fresh[f['id']] = [(c['emb'], c['n']) for c in cl]
                learned.append((f, cl))
                send(cat, g, f, cl, 'normal')  # subito, così fermare l'analisi non lo perde
            scan(cat, eng, g, fs, 'normal', a.data, 'learn', keep)
    else:
        for pid, fl in own.items():
            teach[pid] = [f for f in fl if f in done][:LEARN_FILES * 2]
    known = sum(learn_folder(cat, g, cfg, pid, fl, fresh) for pid, fl in teach.items() if len(fl) >= 2)
    emit(type='gallery', people=len(g), photos=len(g.photo), folders=known)
    # Con la galleria completa i video appena letti si riabbinano (senza rileggerli).
    for f, cl in learned:
        send(cat, g, f, cl, 'normal')
        seen.add(f['id'])

    # 2. I video scelti. Quelli già letti con questo modello si riabbinano soltanto.
    again = bool(job.get('redo'))
    fs = []
    for i in wanted:
        if i in seen and detail == 'normal':
            continue
        if i in done and not again:
            rematch(cat, g, i)
            continue
        f = cat.file(i)
        if f:
            fs.append(f)
    if fs:
        scan(cat, eng, g, fs, detail, a.data, 'scan', lambda f, cl: send(cat, g, f, cl, detail))
    emit(type='done', ok=True, aliases=g.aliases())


def cmd_match(a):
    cat = Catalog(a.db, a.model)
    cfg = models.EMBEDDERS[a.model]
    g, done = load_gallery(cat, cfg), cat.analyzed()
    for pid, fl in cat.folder_files().items():
        l = [f for f in fl if f in done][:LEARN_FILES * 2]
        if len(l) >= 2:
            learn_folder(cat, g, cfg, pid, l, {})
    ids = sorted(done)
    for i, f in enumerate(ids):
        if i % 50 == 0:
            emit(type='phase', phase='match', done=i, total=len(ids))
        rematch(cat, g, f)
    emit(type='done', ok=True, aliases=g.aliases())


def cmd_groups(a):
    cat = Catalog(a.db, a.model)
    rows = cat.all('''SELECT id, emb, n, q FROM faces WHERE model = ? AND source = 'auto' AND
        (performer_id IS NULL OR conf = 'possible') AND (n >= 3 OR q >= 0.6)''', a.model)
    if not rows:
        return emit(type='done', ok=True, groups=[])
    lab = performers.group_unknown(np.stack([unpack(r['emb']) for r in rows]), [r['n'] * r['q'] for r in rows],
                                   models.EMBEDDERS[a.model]['certain'])
    out = {}
    for r, k in zip(rows, lab):
        out.setdefault(int(k), []).append(r['id'])
    emit(type='done', ok=True, groups=sorted(out.values(), key=len, reverse=True))


def main():
    for s in (sys.stdout, sys.stderr):
        try:
            s.reconfigure(encoding='utf-8')
        except Exception:
            pass
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['check', 'run', 'match', 'groups'])
    ap.add_argument('--db')
    ap.add_argument('--data')
    ap.add_argument('--job')
    ap.add_argument('--model', default=models.DEFAULT, choices=list(models.EMBEDDERS))
    a = ap.parse_args()
    if a.cmd == 'check':
        return emit(type='done', ok=True, missing=models.missing(a.model))
    try:
        {'run': cmd_run, 'match': cmd_match, 'groups': cmd_groups}[a.cmd](a)
    except Exception as e:
        emit(type='done', ok=False, error='%s: %s' % (type(e).__name__, str(e)[:300]))
        return 1


if __name__ == '__main__':
    sys.exit(main())
