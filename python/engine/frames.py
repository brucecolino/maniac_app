"""Fotogrammi di un video per l'analisi: solo fotogrammi chiave, a distanza regolare."""
import cv2
import av

av.logging.set_level(av.logging.PANIC)

_ROT = {90: cv2.ROTATE_90_COUNTERCLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_CLOCKWISE}


def plan(dur, every=10.0, lo=24, hi=160):
    """Istanti da leggere: uno ogni `every` secondi, mai meno di `lo` né più di `hi`."""
    if not dur or dur <= 0:
        return []
    n = max(lo, min(hi, int(dur / every)))
    n = min(n, max(1, int(dur)))
    step = dur * 0.96 / n
    return [dur * 0.02 + step * (i + 0.5) for i in range(n)]


def _fit(img, max_side):
    h, w = img.shape[:2]
    m = max(h, w)
    if max_side and m > max_side:
        k = max_side / m
        img = cv2.resize(img, (max(2, round(w * k)), max(2, round(h * k))), interpolation=cv2.INTER_AREA)
    return img


def _key_packet(c, st, cc):
    """Legge un solo pacchetto chiave e svuota subito il decodificatore. Il modo normale
    aspetta i pacchetti seguenti per riordinare i fotogrammi: su un disco meccanico sono
    decine di MB per ogni istante, dieci volte più lento."""
    for i, pk in enumerate(c.demux(st)):
        if pk.dts is None or i > 600:
            return None
        if pk.is_keyframe:
            fr = cc.decode(pk) or cc.decode(None)
            cc.flush_buffers()
            return fr[0] if fr else None
    return None


def sample(path, times=None, max_side=1280, **kw):
    """Genera (secondi, immagine BGR). Salta i fotogrammi già dati e quelli rovinati."""
    with av.open(path) as c:
        if not c.streams.video:
            return
        st = c.streams.video[0]
        cc = st.codec_context
        cc.thread_type = 'SLICE'
        tb = float(st.time_base)
        dur = float(st.duration * tb) if st.duration else (c.duration / av.time_base if c.duration else 0)
        start = (st.start_time or 0) * tb
        last, fast, empty = None, True, 0
        for t in (times if times is not None else plan(dur, **kw)):
            fr = None
            for _ in range(2):
                try:
                    c.seek(int((t + start) / tb), stream=st, backward=True, any_frame=False)
                    if fast:
                        fr = _key_packet(c, st, cc)
                    else:
                        cc.skip_frame = 'NONKEY'
                        fr = next(c.decode(st), None)
                except (av.error.FFmpegError, StopIteration, ValueError):
                    fr = None
                if fr is not None or not fast or last is not None:
                    break
                empty += 1
                if empty < 2:
                    break
                fast = False  # flussi che non danno il fotogramma dal solo pacchetto chiave
            if fr is None or (fr.pts is not None and fr.pts == last):
                continue
            last = fr.pts
            try:
                img = fr.to_ndarray(format='bgr24')
            except (av.error.FFmpegError, ValueError):
                continue
            r = _ROT.get(int(round((getattr(fr, 'rotation', 0) or 0) / 90) * 90) % 360)
            if r is not None:
                img = cv2.rotate(img, r)
            yield (max(0.0, fr.pts * tb - start) if fr.pts is not None else t), _fit(img, max_side)
