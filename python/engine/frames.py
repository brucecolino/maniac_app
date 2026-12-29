"""Fotogrammi di un video per l'analisi: solo fotogrammi chiave, a distanza regolare."""
import cv2
import av

av.logging.set_level(av.logging.PANIC)


def duration(path):
    with av.open(path) as c:
        return c.duration / av.time_base if c.duration else 0.0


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


def sample(path, times=None, max_side=1280, **kw):
    """Genera (secondi, immagine BGR). Salta i fotogrammi già dati e quelli rovinati."""
    with av.open(path) as c:
        if not c.streams.video:
            return
        st = c.streams.video[0]
        st.thread_type = 'AUTO'
        st.codec_context.skip_frame = 'NONKEY'
        tb = float(st.time_base)
        dur = float(st.duration * tb) if st.duration else (c.duration / av.time_base if c.duration else 0)
        start = (st.start_time or 0) * tb
        rot = 0
        last = None
        for t in (times if times is not None else plan(dur, **kw)):
            try:
                c.seek(int((t + start) / tb), stream=st, backward=True, any_frame=False)
                fr = next(c.decode(st), None)
            except (av.error.FFmpegError, StopIteration, ValueError):
                continue
            if fr is None or fr.pts is None or fr.pts == last:
                continue
            last = fr.pts
            try:
                img = fr.to_ndarray(format='bgr24')
                rot = getattr(fr, 'rotation', 0) or 0
            except (av.error.FFmpegError, ValueError):
                continue
            if rot:
                k = {90: cv2.ROTATE_90_COUNTERCLOCKWISE, -90: cv2.ROTATE_90_CLOCKWISE, 270: cv2.ROTATE_90_CLOCKWISE,
                     -270: cv2.ROTATE_90_COUNTERCLOCKWISE, 180: cv2.ROTATE_180, -180: cv2.ROTATE_180}.get(int(round(rot / 90) * 90))
                if k is not None:
                    img = cv2.rotate(img, k)
            yield max(0.0, fr.pts * tb - start), _fit(img, max_side)
