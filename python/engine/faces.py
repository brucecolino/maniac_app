"""Volti: rilevamento, allineamento e impronta con modelli ONNX intercambiabili.

Le sessioni usano la scheda video (DirectML) se il runtime la offre, altrimenti il processore.
"""
import os
import numpy as np
import cv2

# Posizione di occhi, naso e bocca nel ritaglio 112x112 usato da tutti i modelli ArcFace.
TEMPLATE = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366],
                     [41.5493, 92.3655], [70.7299, 92.2041]], np.float32)


def session(path, gpu=True, threads=0):
    import onnxruntime as ort
    ort.set_default_logger_severity(3)
    so = ort.SessionOptions()
    so.log_severity_level = 3
    if threads:
        so.intra_op_num_threads = threads
    have = ort.get_available_providers()
    if gpu and 'DmlExecutionProvider' in have:
        so.enable_mem_pattern = False
        so.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        try:
            return ort.InferenceSession(path, so, providers=['DmlExecutionProvider', 'CPUExecutionProvider'])
        except Exception:
            so = ort.SessionOptions()
            so.log_severity_level = 3
    return ort.InferenceSession(path, so, providers=['CPUExecutionProvider'])


def on_gpu(sess):
    return sess.get_providers()[0] == 'DmlExecutionProvider'


def letterbox(img, size):
    h, w = img.shape[:2]
    k = size / max(h, w)
    nh, nw = round(h * k), round(w * k)
    out = np.zeros((size, size, 3), np.uint8)
    out[:nh, :nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_LINEAR)
    return out, k


def nms(boxes, scores, thr=0.4):
    idx = cv2.dnn.NMSBoxes(np.c_[boxes[:, :2], boxes[:, 2:] - boxes[:, :2]].tolist(), scores.tolist(), 0.0, thr)
    return np.asarray(idx, int).reshape(-1)


class Detector:
    """detect(img) -> righe [x1, y1, x2, y2, punteggio, 5 punti (x, y)] nelle coordinate di img."""

    def __init__(self, kind, path, gpu=True, size=640, score=0.5):
        self.kind, self.size, self.score = kind, size, score
        if kind == 'yunet':
            self.net = cv2.FaceDetectorYN.create(path, '', (size, size), score, 0.4, 500)
            return
        self.sess = session(path, gpu)
        self.inp = self.sess.get_inputs()[0].name
        if kind == 'scrfd':
            self.grid = {}
            for s in (8, 16, 32):
                n = size // s
                g = np.stack(np.mgrid[:n, :n][::-1], -1).reshape(-1, 2).astype(np.float32) * s
                self.grid[s] = np.repeat(g, 2, 0)
        elif kind == 'retinaface':
            pri = []
            for s, mins in ((8, (16, 32)), (16, (64, 128)), (32, (256, 512))):
                n = int(np.ceil(size / s))
                g = (np.stack(np.mgrid[:n, :n][::-1], -1).reshape(-1, 1, 2).astype(np.float32) + 0.5) * s
                g = np.repeat(g, 2, 1)
                wh = np.broadcast_to(np.array(mins, np.float32)[None, :, None], g.shape)
                pri.append(np.concatenate([g, wh], -1).reshape(-1, 4))
            self.pri = np.concatenate(pri)

    def detect(self, img):
        box, k = letterbox(img, self.size)
        if self.kind == 'yunet':
            _, r = self.net.detect(box)
            if r is None:
                return np.zeros((0, 15), np.float32)
            out = np.c_[r[:, :2], r[:, :2] + r[:, 2:4], r[:, 14], r[:, 4:14]]
        elif self.kind == 'scrfd':
            blob = cv2.dnn.blobFromImage(box, 1 / 128, (self.size, self.size), (127.5,) * 3, swapRB=True)
            o = [x.reshape(-1, x.shape[-1]) for x in self.sess.run(None, {self.inp: blob})]
            rows = []
            for i, s in enumerate((8, 16, 32)):
                sc = o[i][:, 0]
                m = sc >= self.score
                if not m.any():
                    continue
                c, d, p = self.grid[s][m], o[i + 3][m] * s, o[i + 6][m] * s
                rows.append(np.c_[c - d[:, :2], c + d[:, 2:], sc[m], p + np.tile(c, 5)])
            out = np.concatenate(rows) if rows else np.zeros((0, 15), np.float32)
        else:
            blob = (box.astype(np.float32) - (104, 117, 123)).transpose(2, 0, 1)[None].astype(np.float32)
            loc, conf, lm = [x.reshape(-1, x.shape[-1]) for x in self.sess.run(None, {self.inp: blob})]
            sc = conf[:, 1]
            m = sc >= self.score
            p = self.pri[m]
            c = p[:, :2] + loc[m, :2] * 0.1 * p[:, 2:]
            wh = p[:, 2:] * np.exp(loc[m, 2:] * 0.2)
            pts = (p[:, None, :2] + lm[m].reshape(-1, 5, 2) * 0.1 * p[:, None, 2:]).reshape(-1, 10)
            out = np.c_[c - wh / 2, c + wh / 2, sc[m], pts]
        if len(out) and self.kind != 'yunet':
            out = out[nms(out[:, :4], out[:, 4])]
        out = out.astype(np.float32)
        out[:, :4] /= k
        out[:, 5:] /= k
        return out


def _similarity(src, dst):
    """Trasformazione (rotazione, scala, spostamento) ai minimi quadrati, Umeyama."""
    ms, md = src.mean(0), dst.mean(0)
    s, d = src - ms, dst - md
    u, sv, vt = np.linalg.svd(d.T @ s / len(src))
    f = np.array([1.0, np.sign(np.linalg.det(u) * np.linalg.det(vt)) or 1.0])
    r = (u * f) @ vt
    k = (sv * f).sum() / max(1e-9, s.var(0).sum())
    return np.c_[k * r, md - k * r @ ms]


def align(img, pts):
    m = _similarity(pts.reshape(5, 2).astype(np.float64), TEMPLATE.astype(np.float64))
    return cv2.warpAffine(img, m, (112, 112), flags=cv2.INTER_LINEAR)


def frontal(pts):
    """0 = di profilo, 1 = di fronte: posizione del naso tra i due occhi."""
    p = pts.reshape(5, 2)
    eye = p[1] - p[0]
    n = float(eye @ eye)
    if n < 1:
        return 0.0
    u = float((p[2] - p[0]) @ eye) / n
    return max(0.0, 1 - abs(u - 0.5) * 2)


class Embedder:
    """embed(lista di ritagli 112x112 BGR) -> (impronte normalizzate, norma originale)."""

    def __init__(self, kind, path, gpu=True, flip=False, batch=16):
        self.kind, self.flip, self.batch = kind, flip, batch
        self.sess = session(path, gpu)
        i = self.sess.get_inputs()[0]
        self.inp = i.name
        self.fixed = isinstance(i.shape[0], int) and i.shape[0] == 1

    def _pre(self, crops):
        x = np.stack(crops)[..., ::-1].astype(np.float32)
        if self.kind != 'sface':
            x = x / 127.5 - 1
        return x.transpose(0, 3, 1, 2)

    def _run(self, crops):
        x = self._pre(crops)
        step = 1 if self.fixed else self.batch
        return np.concatenate([self.sess.run(None, {self.inp: x[i:i + step]})[0] for i in range(0, len(x), step)])

    def embed(self, crops):
        if not crops:
            return np.zeros((0, 512), np.float32), np.zeros(0, np.float32)
        e = self._run(crops)
        if self.flip:
            e = e + self._run([c[:, ::-1] for c in crops])
        n = np.linalg.norm(e, axis=1)
        return (e / np.maximum(n, 1e-9)[:, None]).astype(np.float32), n.astype(np.float32)
