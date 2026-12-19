#!/usr/bin/env python3
"""PyTorch trainer for the small eval net (CUDA-capable, same format as train.py).

Usage:
  python bench/nn/train_torch.py data1.jsonl data2.jsonl --hidden 64 --epochs 30 --out net.json
  python bench/nn/train_torch.py data.jsonl --device cuda --mirror

Net: 768 one-hot (piece-type x colour-relative-to-side-to-move x square, board mirrored for Black)
  -> H clipped ReLU [0,1] -> 1.
Target: lam*sigmoid(score/400) + (1-lam)*result (side-to-move perspective).
Outputs net.json compatible with bench/nn/train.py (subit-nn-1).
"""
import argparse, json, math, random, time
import numpy as np

try:
    import torch
    import torch.nn as nn
except Exception as e:
    raise SystemExit(f"PyTorch is required for train_torch.py: {e}")

ap = argparse.ArgumentParser()
ap.add_argument('files', nargs='+')
ap.add_argument('--hidden', type=int, default=64)
ap.add_argument('--epochs', type=int, default=30)
ap.add_argument('--lr', type=float, default=2e-3)
ap.add_argument('--batch', type=int, default=512)
ap.add_argument('--out', default='net.json')
ap.add_argument('--mirror', action='store_true', help='a<->h mirror augmentation on positions without castling rights (training only)')
ap.add_argument('--lam', type=float, default=0.8)
ap.add_argument('--holdout', type=float, default=0.1)
ap.add_argument('--seed', type=int, default=1)
ap.add_argument('--device', default='auto', help='auto|cpu|cuda|cuda:0 ...')
a = ap.parse_args()

random.seed(a.seed)
np.random.seed(a.seed)
torch.manual_seed(a.seed)
if torch.cuda.is_available():
    torch.cuda.manual_seed_all(a.seed)

if a.device == 'auto':
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
else:
    device = torch.device(a.device)
print('device', device)
if device.type == 'cuda':
    print('cuda_device', torch.cuda.get_device_name(0))

PT = {'p': 0, 'n': 1, 'b': 2, 'r': 3, 'q': 4, 'k': 5}
K = 400.0

def features(fen):
    f = fen.split(' ')
    stm_white = f[1] == 'w'
    idx = []
    for r, row in enumerate(f[0].split('/')):  # r=0 rank 8
        c = 0
        for ch in row:
            if ch.isdigit():
                c += int(ch)
                continue
            white = ch.isupper()
            t = PT[ch.lower()]
            rank = 7 - r
            sq = rank * 8 + c
            if stm_white:
                own = white
                s = sq
            else:
                own = not white
                s = sq ^ 56
            idx.append((t + (0 if own else 6)) * 64 + s)
            c += 1
    return idx, stm_white

rows = []
for path in a.files:
    lines = [json.loads(l) for l in open(path)]
    cut = int(len(lines) * (1 - a.holdout))
    for i, d in enumerate(lines):
        d = dict(d)
        d['split'] = 'train' if i < cut else 'test'
        rows.append(d)

N = len(rows)
X = np.zeros((N, 768), dtype=np.float32)
T = np.zeros(N, dtype=np.float32)
H = np.zeros(N, dtype=np.float32)
has_h = len(rows) > 0 and 'h' in rows[0]
sp = np.array([r['split'] == 'train' for r in rows])
elig = np.array([r['fen'].split(' ')[2] == '-' for r in rows])
perm_m = np.array([(i // 64) * 64 + ((i % 64) ^ 7) for i in range(768)], dtype=np.int64)
print('mirror-eligible (no castling rights):', int(elig.sum()), flush=True)

for i, d in enumerate(rows):
    idx, w = features(d['fen'])
    X[i, idx] = 1.0
    res = d['r'] if w else 1 - d['r']
    T[i] = a.lam * (1 / (1 + math.exp(-d['s'] / 400.0))) + (1 - a.lam) * res
    if has_h:
        H[i] = d['h']

tr = np.where(sp)[0]
te = np.where(~sp)[0]
print('positions', N, 'train', len(tr), 'test', len(te), flush=True)

def sigmoid_np(x):
    return 1 / (1 + np.exp(-x))

if has_h and len(tr) and len(te):
    best = None
    for sc in (100, 150, 200, 250, 300, 400, 500, 600):
        m = float(np.mean((sigmoid_np(H[tr] / sc) - T[tr]) ** 2))
        if best is None or m < best[0]:
            best = (m, sc)
    base_te = float(np.mean((sigmoid_np(H[te] / best[1]) - T[te]) ** 2))
    print(f'baseline handcrafted eval: scale {best[1]} train mse {best[0]:.5f}  TEST mse {base_te:.5f}', flush=True)
else:
    base_te = None

if len(tr) and len(te):
    print(f'constant predictor TEST mse {float(np.mean((T[tr].mean() - T[te]) ** 2)):.5f}')

class Net(nn.Module):
    def __init__(self, hidden):
        super().__init__()
        self.fc1 = nn.Linear(768, hidden)
        self.fc2 = nn.Linear(hidden, 1)
        nn.init.normal_(self.fc1.weight, std=math.sqrt(2 / 32))
        nn.init.constant_(self.fc1.bias, 0.1)
        nn.init.normal_(self.fc2.weight, std=0.1)
        nn.init.constant_(self.fc2.bias, 0.0)
    def forward(self, x):
        z = self.fc1(x)
        h = torch.clamp(z, 0.0, 1.0)
        return (self.fc2(h).squeeze(-1)) * K

model = Net(a.hidden).to(device)
opt = torch.optim.AdamW(model.parameters(), lr=a.lr, betas=(0.9, 0.999), eps=1e-8, weight_decay=0.0)
loss_fn = nn.MSELoss()

Xtr = X[tr]
Ttr = T[tr]
Etr = elig[tr]
Xte = torch.from_numpy(X[te]).to(device)
Tte = torch.from_numpy(T[te]).to(device)

perm_m_t = torch.from_numpy(perm_m).to(device)

def eval_mse(split_X, split_T):
    model.eval()
    tot = 0.0
    n = len(split_T)
    bs = 4096
    with torch.no_grad():
        for s in range(0, n, bs):
            xb = split_X[s:s+bs]
            tb = split_T[s:s+bs]
            p = torch.sigmoid(model(xb) / K)
            tot += float(torch.sum((p - tb) ** 2).item())
    return tot / max(1, n)

best_te = (1e9, None)
steps = 0
rng = np.random.RandomState(a.seed)
t0 = time.time()
for ep in range(a.epochs):
    model.train()
    perm = rng.permutation(len(tr))
    lr = a.lr * (0.5 * (1 + math.cos(math.pi * ep / max(1, a.epochs))) * 0.95 + 0.05)
    for g in opt.param_groups:
        g['lr'] = lr
    for s in range(0, len(perm), a.batch):
        j = perm[s:s+a.batch]
        xb = Xtr[j].copy()
        if a.mirror:
            mm = Etr[j] & (rng.rand(len(j)) < 0.5)
            if mm.any():
                xb[mm] = xb[mm][:, perm_m]
        xb_t = torch.from_numpy(xb).to(device)
        tb_t = torch.from_numpy(Ttr[j]).to(device)
        pred = torch.sigmoid(model(xb_t) / K)
        loss = loss_fn(pred, tb_t)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        steps += 1
    if ep % 3 == 2 or ep == a.epochs - 1:
        tr_m = eval_mse(torch.from_numpy(Xtr[:min(20000, len(Xtr))]).to(device), torch.from_numpy(Ttr[:min(20000, len(Ttr))]).to(device))
        te_m = eval_mse(Xte, Tte)
        print(f'epoch {ep + 1:3d} lr {lr:.5f} train {tr_m:.5f} test {te_m:.5f}  ({time.time() - t0:.0f}s)', flush=True)
        if te_m < best_te[0]:
            sd = model.state_dict()
            best_te = (te_m, {k: v.detach().cpu().clone() for k, v in sd.items()})

best_mse, best_sd = best_te
if best_sd is None:
    best_sd = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    best_mse = eval_mse(Xte, Tte) if len(te) else float('nan')

W1 = best_sd['fc1.weight'].numpy().T.astype(np.float32)  # (768,H)
b1 = best_sd['fc1.bias'].numpy().astype(np.float32)
W2 = best_sd['fc2.weight'].numpy().reshape(-1).astype(np.float32)
b2 = float(best_sd['fc2.bias'].numpy().reshape(-1)[0])

out = {
    'format': 'subit-nn-1',
    'hidden': int(a.hidden),
    'scale': K,
    'w1': np.round(W1, 6).tolist(),
    'b1': np.round(b1, 6).tolist(),
    'w2': np.round(W2, 6).tolist(),
    'b2': round(b2, 6),
    'test_mse': float(best_mse),
    'baseline_test_mse': float(base_te) if base_te is not None else None,
    'train_positions': int(len(tr)),
    'trainer': 'torch',
    'device': str(device),
}
with open(a.out, 'w') as f:
    json.dump(out, f)
print('saved', a.out, 'best test mse', round(float(best_mse), 5), 'baseline', round(float(base_te), 5) if base_te is not None else None)
