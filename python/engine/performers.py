"""Chi c'è nel video: raggruppa i volti di un video e li confronta con i performer del catalogo.

La galleria contiene solo persone già in catalogo: foto StashDB, volti ricorrenti nelle
cartelle dei performer, volti confermati dall'utente. Tutto resta sul PC.
"""
import numpy as np


def quality(height, score, front):
    """0-1: grandezza del volto, sicurezza del rilevatore, quanto guarda in camera."""
    return np.clip(np.asarray(height) / 112, .2, 1) * (0.3 + 0.7 * np.asarray(front)) * np.asarray(score)


def clusters(e, thr):
    """Gruppi di volti della stessa persona dentro un video: agglomerativo a legame medio."""
    n = len(e)
    if n < 2:
        return [np.arange(n)] if n else []
    lab, size = np.arange(n), np.ones(n)
    s = e @ e.T
    np.fill_diagonal(s, -1)
    while True:
        i, j = divmod(int(s.argmax()), n)
        if s[i, j] < thr:
            break
        s[i] = (s[i] * size[i] + s[j] * size[j]) / (size[i] + size[j])
        s[:, i] = s[i]
        s[i, i] = -1
        size[i] += size[j]
        s[j] = -1
        s[:, j] = -1
        lab[lab == j] = i
    return [np.flatnonzero(lab == k) for k in np.unique(lab)]


def centroid(e, w=None):
    c = e.sum(0) if w is None else (e * np.asarray(w)[:, None]).sum(0)
    return (c / max(1e-9, float(np.linalg.norm(c)))).astype(np.float32)


def recurring(videos, thr):
    """Il volto che torna in più video dello stesso performer. videos = {file: [(impronta, n)]}."""
    cs = [(c, v, n) for v, l in videos.items() for c, n in l]
    if len({v for _, v, _ in cs}) < 2:
        return None
    m = np.stack([c for c, _, _ in cs])
    s, best = m @ m.T, None
    for i in range(len(cs)):
        k = np.flatnonzero(s[i] > thr)
        nv = len({cs[j][1] for j in k})
        score = (nv, sum(min(cs[j][2], 8) for j in k))
        if nv >= 2 and (best is None or score > best[0]):
            best = (score, k)
    return None if best is None else centroid(m[best[1]])


class Gallery:
    def __init__(self, cfg):
        self.cfg = cfg
        self.photo, self.folder, self.user = {}, {}, {}
        self.files = {}      # performer -> quanti video ha in catalogo
        self.gender = {}
        self._m = None

    def add_photo(self, pid, emb):
        self.photo[pid] = emb
        self._m = None

    def add_folder(self, pid, emb):
        self.folder[pid] = emb
        self._m = None

    def add_user(self, pid, emb):
        self.user.setdefault(pid, []).append(emb)
        self._m = None

    def __len__(self):
        return len(set(self.photo) | set(self.folder) | set(self.user))

    def _build(self):
        rows = list(self.photo.items()) + list(self.folder.items()) + [(p, e) for p, l in self.user.items() for e in l]
        if not rows:
            self._m = (np.zeros((0, 1), np.float32), np.zeros(0, int), [])
            return
        ids = sorted({p for p, _ in rows})
        pos = {p: i for i, p in enumerate(ids)}
        self._m = (np.stack([e for _, e in rows]), np.array([pos[p] for p, _ in rows]), ids)
        # Stessa persona con due nomi: il volto della cartella (o confermato) è quello della foto di un altro.
        dup = self.cfg['same'] + 0.10
        up = {p: p for p in ids}

        def root(p):
            while up[p] != p:
                p = up[p]
            return p
        self.pairs = []
        if self.photo:
            pk = list(self.photo)
            pm = np.stack([self.photo[p] for p in pk])
            own = [(p, e) for p, e in self.folder.items()] + [(p, centroid(np.stack(l))) for p, l in self.user.items()]
            for p, e in own:
                s = pm @ e
                for j in np.flatnonzero(s > dup):
                    q = pk[j]
                    if self.gender.get(p, 0) != self.gender.get(q, 0) and p in self.gender and q in self.gender:
                        continue
                    if root(q) != root(p):
                        up[root(q)] = root(p)
                    if q != p:
                        self.pairs.append((p, q, round(float(s[j]), 3)))
        self.same_as = {}
        for p in ids:
            self.same_as.setdefault(root(p), []).append(p)
        self.group = {p: l for l in self.same_as.values() for p in l}

    def scores(self, e):
        """Righe = volti, colonne = performer (il migliore fra i suoi campioni)."""
        if self._m is None:
            self._build()
        m, col, ids = self._m
        out = np.full((len(e), len(ids)), -1.0, np.float32)
        if len(ids) and len(e):
            s = e @ m.T
            for j in range(len(col)):
                np.maximum(out[:, col[j]], s[:, j], out=out[:, col[j]])
        return out, ids

    def aliases(self):
        if self._m is None:
            self._build()
        return getattr(self, 'pairs', [])

    def match(self, e, times=None, cast=(), banned=()):
        """Per ogni volto {performer, conf, score, candidates}. cast = chi è già noto in quel video."""
        s, ids = self.scores(e)
        c, cast, banned = self.cfg, set(cast), set(banned)
        out = []
        for i in range(len(e)):
            rank = []
            seen = set()
            for j in np.argsort(-s[i])[:12]:
                p, v = ids[j], float(s[i, j])
                g = self.group.get(p, [p])
                key = g[0]
                if key in seen or v < c['possible'] * 0.8:
                    continue
                seen.add(key)
                known = [x for x in g if x in cast]
                best = known[0] if known else max(g, key=lambda x: (self.files.get(x, 0), x == p))
                if best in banned:
                    continue
                rank.append((v + (0.05 if known else 0), v, best, bool(known)))
            rank.sort(reverse=True)
            r = dict(performer=None, conf=None, score=None, candidates=[[p, round(v, 3)] for _, v, p, _ in rank[:3]])
            if rank:
                _, v, p, known = rank[0]
                conf = ('certain' if v >= (c['possible'] if known else c['certain']) else
                        'probable' if v >= c['probable'] else 'possible' if v >= c['possible'] else None)
                if conf:
                    r.update(performer=p, conf=conf, score=round(v, 3))
            out.append(r)
        # Due volti nello stesso fotogramma sono due persone: il meno somigliante resta una proposta.
        if times is not None:
            order = sorted((i for i in range(len(out)) if out[i]['performer']), key=lambda i: -out[i]['score'])
            for a, i in enumerate(order):
                for k in order[:a]:
                    if out[k]['performer'] == out[i]['performer'] and out[k]['conf'] != 'possible' \
                            and len(set(times[i]) & set(times[k])) >= 2:
                        out[i]['conf'] = 'possible'
        return out


def group_unknown(e, weight, thr):
    """Raggruppa i volti senza nome di tutta la Libreria. Soglia alta: meglio due gruppi
    della stessa persona che due persone nello stesso gruppo. -> numero di gruppo per riga."""
    order = np.argsort(-np.asarray(weight, float), kind='stable')
    lab = np.full(len(e), -1)
    sums = np.zeros((0, e.shape[1] if len(e) else 1), np.float32)
    cent = sums.copy()
    for i in order:
        if len(cent):
            s = cent @ e[i]
            j = int(s.argmax())
            if s[j] >= thr:
                lab[i] = j
                sums[j] += e[i]
                cent[j] = sums[j] / max(1e-9, float(np.linalg.norm(sums[j])))
                continue
        lab[i] = len(cent)
        sums = np.concatenate([sums, e[i:i + 1]])
        cent = np.concatenate([cent, e[i:i + 1]])
    return lab
