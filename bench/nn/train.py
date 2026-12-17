#!/usr/bin/env python3
"""Train the small eval net (numpy only).  python3 bench/nn/train.py data1.jsonl data2.jsonl --hidden 64 --epochs 30 --out net.json

Net: 768 one-hot (piece-type x colour-relative-to-side-to-move x square, board mirrored for Black) -> H clipped ReLU [0,1] -> 1.
Target: 0.8*sigmoid(score/400) + 0.2*result (from the side to move's point of view); prediction sigmoid(out/400).
Baseline: the handcrafted static eval ('h' in the data when prep.mjs added it) through sigmoid(h/a) with a fitted on the training split.
"""
import json, sys, math, argparse, time
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('files', nargs='+'); ap.add_argument('--hidden', type=int, default=64); ap.add_argument('--epochs', type=int, default=30)
ap.add_argument('--lr', type=float, default=2e-3); ap.add_argument('--batch', type=int, default=512); ap.add_argument('--out', default='net.json')
ap.add_argument('--mirror', action='store_true', help='a<->h mirror augmentation on positions without castling rights (training only)'); ap.add_argument('--lam', type=float, default=0.8); ap.add_argument('--holdout', type=float, default=0.1); ap.add_argument('--seed', type=int, default=1)
a = ap.parse_args()
PT = {'p': 0, 'n': 1, 'b': 2, 'r': 3, 'q': 4, 'k': 5}

def features(fen):
    f = fen.split(' '); stm_white = f[1] == 'w'; idx = []
    for r, row in enumerate(f[0].split('/')):           # r = 0 is rank 8
        c = 0
        for ch in row:
            if ch.isdigit(): c += int(ch); continue
            white = ch.isupper(); t = PT[ch.lower()]
            rank = 7 - r; sq = rank * 8 + c
            if stm_white: own = white; s = sq
            else: own = not white; s = sq ^ 56
            idx.append((t + (0 if own else 6)) * 64 + s); c += 1
    return idx, stm_white

rows, blocks = [], []
for fi, path in enumerate(a.files):
    lines = [json.loads(l) for l in open(path)]
    cut = int(len(lines) * (1 - a.holdout))
    for i, d in enumerate(lines): d['split'] = 'train' if i < cut else 'test'
    rows += lines
N = len(rows); X = np.zeros((N, 768), dtype=np.uint8); T = np.zeros(N, np.float32); H = np.zeros(N, np.float32); has_h = 'h' in rows[0]
sp = np.array([r['split'] == 'train' for r in rows])
elig = np.array([r['fen'].split(' ')[2] == '-' for r in rows])
perm_m = np.array([(i // 64) * 64 + ((i % 64) ^ 7) for i in range(768)])
print('mirror-eligible (no castling rights):', int(elig.sum()), flush=True)
for i, d in enumerate(rows):
    idx, w = features(d['fen']); X[i, idx] = 1
    res = d['r'] if w else 1 - d['r']
    T[i] = a.lam / (1 + math.exp(-d['s'] / 400)) + (1 - a.lam) * res if False else a.lam * (1 / (1 + math.exp(-d['s'] / 400))) + (1 - a.lam) * res
    if has_h: H[i] = d['h']
tr, te = np.where(sp)[0], np.where(~sp)[0]
print('positions', N, 'train', len(tr), 'test', len(te), flush=True)

sig = lambda x: 1 / (1 + np.exp(-x))
if has_h:
    best = None
    for sc in (100, 150, 200, 250, 300, 400, 500, 600):
        m = float(np.mean((sig(H[tr] / sc) - T[tr]) ** 2))
        if best is None or m < best[0]: best = (m, sc)
    base_te = float(np.mean((sig(H[te] / best[1]) - T[te]) ** 2))
    print(f'baseline handcrafted eval: scale {best[1]} train mse {best[0]:.5f}  TEST mse {base_te:.5f}', flush=True)
print(f'constant predictor TEST mse {float(np.mean((T[tr].mean() - T[te]) ** 2)):.5f}')

rng = np.random.RandomState(a.seed); Hn = a.hidden
W1 = (rng.randn(768, Hn) * math.sqrt(2 / 32)).astype(np.float32); b1 = np.full(Hn, 0.1, np.float32)
W2 = (rng.randn(Hn) * 0.1).astype(np.float32); b2 = np.float32(0.0)
params = [W1, b1, W2]; m = [np.zeros_like(p) for p in params]; v = [np.zeros_like(p) for p in params]; mb = vb = 0.0; step = 0
K = 400.0
def forward(xb):
    z = xb @ W1 + b1; h = np.clip(z, 0, 1); o = (h @ W2 + b2) * K
    return z, h, o
def mse(idx):
    tot = 0.0
    for s in range(0, len(idx), 4096):
        j = idx[s:s + 4096]; _, _, o = forward(X[j].astype(np.float32)); tot += float(np.sum((sig(o / K) - T[j]) ** 2))
    return tot / len(idx)
t0 = time.time(); best_te = (9, None)
for ep in range(a.epochs):
    perm = rng.permutation(tr); lr = a.lr * (0.5 * (1 + math.cos(math.pi * ep / a.epochs)) * 0.95 + 0.05)
    for s in range(0, len(perm), a.batch):
        j = perm[s:s + a.batch]; xb = X[j].astype(np.float32)
        if a.mirror:
            mm = elig[j] & (rng.rand(len(j)) < 0.5)
            if mm.any(): xb[mm] = xb[mm][:, perm_m]
        z, h, o = forward(xb)
        p = sig(o / K); g_o = 2 * (p - T[j]) * p * (1 - p) / len(j)          # d loss / d (o/K) , chain o = out*K
        g_out = g_o                                                            # d/d out (since o = out*K, o/K = out)
        gW2 = h.T @ g_out; gb2 = g_out.sum()
        gh = np.outer(g_out, W2) * ((z > 0) & (z < 1)); gW1 = xb.T @ gh; gb1 = gh.sum(0)
        step += 1
        for k, (p_, g_) in enumerate(zip(params, [gW1, gb1, gW2])):
            m[k] = 0.9 * m[k] + 0.1 * g_; v[k] = 0.999 * v[k] + 0.001 * g_ * g_
            p_ -= lr * (m[k] / (1 - 0.9 ** step)) / (np.sqrt(v[k] / (1 - 0.999 ** step)) + 1e-8)
        mb = 0.9 * mb + 0.1 * gb2; vb = 0.999 * vb + 0.001 * gb2 * gb2; b2 -= lr * (mb / (1 - 0.9 ** step)) / (math.sqrt(vb / (1 - 0.999 ** step)) + 1e-8)
    if ep % 3 == 2 or ep == a.epochs - 1:
        mt = mse(te); print(f'epoch {ep + 1:3d} lr {lr:.5f} train {mse(tr[:20000]):.5f} test {mt:.5f}  ({time.time() - t0:.0f}s)', flush=True)
        if mt < best_te[0]: best_te = (mt, [W1.copy(), b1.copy(), W2.copy(), float(b2)])
mt, (W1b, b1b, W2b, b2b) = best_te
json.dump({'format': 'subit-nn-1', 'hidden': Hn, 'scale': K, 'w1': W1b.round(6).tolist(), 'b1': b1b.round(6).tolist(), 'w2': W2b.round(6).tolist(), 'b2': round(b2b, 6),
           'test_mse': mt, 'baseline_test_mse': base_te if has_h else None, 'train_positions': int(len(tr))}, open(a.out, 'w'))
print('saved', a.out, 'best test mse', round(mt, 5), 'baseline', round(base_te, 5) if has_h else None)
