"""Modelli dell'analisi volti: cosa serve, da dove si scarica, dove sta.

Niente è incluso nell'app: si scarica al primo uso, dopo il consenso nella Libreria,
e ogni file è accettato solo se la sua impronta SHA-256 è quella attesa.
"""
import hashlib
import os
import sys
import urllib.request
import zipfile

_LV = 'https://huggingface.co/bytedance-research/LVFace/resolve/b12702ab1f5c721748e054a66dc90e1edd1f0724/'
_AU = 'https://huggingface.co/fal/AuraFace-v1/resolve/af6d057c9b0ec4071d4c49c80e3539258798b609/'

FILES = {
    'scrfd_10g.onnx': (_AU + 'scrfd_10g_bnkps.onnx', 16923827,
                       '5838f7fe053675b1c7a08b633df49e7af5495cee0493c7dcf6697200b85b5b91'),
    'lvface_b.onnx': (_LV + 'LVFace-B_Glint360K/LVFace-B_Glint360K.onnx', 455533594,
                      '9d834ed8e927fd35b9123b2bf97c40aad05785b1f9ecfb1c4c1f6242d38d1382'),
    'lvface_t.onnx': (_LV + 'LVFace-T_Glint360K/LVFace-T_Glint360K.onnx', 76653813,
                      'bf8da0e1e93c432d9a1d874a9ba0990f5859f970e8864b3990f2f33d11f9cdb3'),
    'auraface.onnx': (_AU + 'glintr100.onnx', 260694151,
                      'a7933ea5330113b01c9b60351d8f4c33003f145d8470ac5f0e52ee2effe25c60'),
}

# Motore per la scheda video (DirectML: AMD, Nvidia, Intel). Sta in una cartella a parte
# e lo carica solo l'analisi volti: l'onnxruntime del venv resta quello degli altri strumenti.
RUNTIME = ('ortdml-1.24.4',
           'https://files.pythonhosted.org/packages/be/90/99566dc6398028e7691a5b12720fd85f757a0901818b84599d28abb3f085/'
           'onnxruntime_directml-1.24.4-cp311-cp311-win_amd64.whl', 25106000,
           '96642a787e5a6f33bf043521c0f06eb1eb663f6b830e5862a2026d03f9c90543')

# Soglie misurate su 337 video veri (48 performer con cartella, 1.343 foto):
#   same      stessa persona dentro un video
#   certain   almeno 99 nomi giusti su 100
#   probable  almeno 95 su 100, ma vicino alla soglia sbaglia di più: aspetta una conferma
#   possible  circa 90 su 100: proposta debole, aspetta una conferma
EMBEDDERS = {
    'lvface_b': dict(file='lvface_b.onnx', same=0.28, certain=0.32, probable=0.255, possible=0.22),
    'lvface_t': dict(file='lvface_t.onnx', same=0.34, certain=0.385, probable=0.33, possible=0.30),
    'auraface': dict(file='auraface.onnx', same=0.40, certain=0.76, probable=0.545, possible=0.50),
}
DEFAULT = 'lvface_b'
DETECTOR = 'scrfd_10g.onnx'


def models_dir():
    env = os.environ.get('MANIAC_MODELS_DIR')
    if env:
        return os.path.join(env, 'faces')
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.abspath(os.path.join(here, os.pardir, os.pardir, 'models', 'ml', 'faces'))


def _have(path, size):
    try:
        return os.path.getsize(path) == size
    except OSError:
        return False


def runtime_dir():
    return os.path.join(models_dir(), RUNTIME[0])


def _runtime_ok():
    return os.path.exists(os.path.join(runtime_dir(), 'ok'))


def _runtime_wanted():
    return os.name == 'nt' and sys.version_info[:2] == (3, 11)


def missing(embedder=DEFAULT):
    """[(nome, byte)] ancora da scaricare."""
    out = []
    for f in (DETECTOR, EMBEDDERS[embedder]['file']):
        if not _have(os.path.join(models_dir(), f), FILES[f][1]):
            out.append((f, FILES[f][1]))
    if _runtime_wanted() and not _runtime_ok():
        out.append((RUNTIME[0], RUNTIME[2]))
    return out


def _download(url, dest, size, sha, on_progress, name):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + '.part'
    req = urllib.request.Request(url, headers={'User-Agent': 'Maniac/1.0'})
    h, done = hashlib.sha256(), 0
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, 'wb') as f:
        while True:
            b = r.read(1 << 18)
            if not b:
                break
            f.write(b)
            h.update(b)
            done += len(b)
            if on_progress:
                on_progress(name, done, size)
    if h.hexdigest() != sha:
        os.remove(tmp)
        raise RuntimeError('%s: il file scaricato non è quello atteso' % name)
    os.replace(tmp, dest)


def ensure(embedder=DEFAULT, on_progress=None):
    for f, _ in missing(embedder):
        if f == RUNTIME[0]:
            whl = os.path.join(models_dir(), RUNTIME[0] + '.whl')
            _download(RUNTIME[1], whl, RUNTIME[2], RUNTIME[3], on_progress, f)
            with zipfile.ZipFile(whl) as z:
                z.extractall(runtime_dir())
            os.remove(whl)
            open(os.path.join(runtime_dir(), 'ok'), 'w').close()
        else:
            url, size, sha = FILES[f]
            _download(url, os.path.join(models_dir(), f), size, sha, on_progress, f)


def use_runtime():
    """Da chiamare prima di importare onnxruntime."""
    if _runtime_wanted() and _runtime_ok() and runtime_dir() not in sys.path:
        sys.path.insert(0, runtime_dir())


def path(name):
    return os.path.join(models_dir(), name)
