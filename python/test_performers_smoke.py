"""Prova l'abbinamento dei volti con impronte finte: nessun modello, nessun video.
   venv311/Scripts/python.exe python/test_performers_smoke.py"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import models, performers as P  # noqa: E402

rng = np.random.default_rng(3)
CFG = models.EMBEDDERS[models.DEFAULT]


def unit(v):
    return (v / np.linalg.norm(v)).astype(np.float32)


def person():
    return unit(rng.normal(size=512))


def near(p, sim):
    """Un volto con somiglianza `sim` alla persona p."""
    o = rng.normal(size=512)
    o = unit(o - (o @ p) * p)
    return unit(sim * p + np.sqrt(1 - sim * sim) * o)


anna, bea, carlo, x = person(), person(), person(), person()

# Gruppi nello stesso video
e = np.stack([near(anna, .8) for _ in range(6)] + [near(bea, .8) for _ in range(4)])
g = sorted(P.clusters(e, CFG['same']), key=len)
assert [sorted(k.tolist()) for k in g] == [[6, 7, 8, 9], [0, 1, 2, 3, 4, 5]], g
assert P.clusters(np.zeros((0, 512), np.float32), .3) == []

# Il volto ricorrente di una cartella è chi torna, non chi compare una volta sola
r = P.recurring({1: [(near(anna, .8), 5), (near(bea, .8), 9)], 2: [(near(anna, .8), 4)], 3: [(near(anna, .8), 3), (near(x, .8), 9)]}, CFG['same'])
assert float(r @ anna) > .8
assert P.recurring({1: [(anna, 5)]}, CFG['same']) is None

G = P.Gallery(CFG)
assert G.match(np.stack([anna]))[0]['performer'] is None  # galleria vuota
G.gender.update({1: 'FEMALE', 2: 'FEMALE', 3: 'MALE'})
G.add_photo(1, anna)
G.add_photo(2, bea)
G.add_photo(3, carlo)

# Livelli di certezza
m = G.match(np.stack([near(anna, .45), near(anna, .28), near(anna, .23), near(anna, .05)]))
assert [a['conf'] for a in m] == ['certain', 'probable', 'possible', None], m
assert m[0]['performer'] == 1 and m[3]['performer'] is None
# Chi è già nel cast basta poco per riconoscerlo; chi l'utente ha scartato non torna
assert G.match(np.stack([near(anna, .23)]), cast=[1])[0]['conf'] == 'certain'
assert G.match(np.stack([near(anna, .45)]), banned=[1])[0]['performer'] is None
# Due volti negli stessi fotogrammi non sono la stessa persona
m = G.match(np.stack([near(anna, .6), near(anna, .4)]), times=[[1, 2, 3], [2, 3, 4]])
assert [a['conf'] for a in m] == ['certain', 'possible']

# Stessa persona con due nomi: la cartella "9" ha il volto della foto di 1; vince chi è già nel video
G.files.update({1: 2, 9: 30})
G.add_folder(9, near(anna, .9))
assert [(a, b) for a, b, _ in G.aliases()] == [(9, 1)]
assert G.match(np.stack([near(anna, .6)]))[0]['performer'] == 9
assert G.match(np.stack([near(anna, .6)]), cast=[1])[0]['performer'] == 1
# ...ma non fra un uomo e una donna
G.gender[8] = 'FEMALE'
G.add_folder(8, near(carlo, .9))
assert (8, 3) not in [(a, b) for a, b, _ in G.aliases()]

# Volti senza nome di video diversi
e = np.stack([near(x, .85), near(bea, .85), near(x, .85), near(x, .85)])
lab = P.group_unknown(e, [5, 4, 3, 2], CFG['certain'])
assert lab[0] == lab[2] == lab[3] != lab[1], lab
assert len(P.group_unknown(np.zeros((0, 512), np.float32), [], .3)) == 0
print('OK')
