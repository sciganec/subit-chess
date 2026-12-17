import json, numpy as np
d = json.load(open(__import__('sys').argv[1]))
g = np.array([r['g'] for r in d], float); chk = np.array([r['chk'] for r in d]); h = np.array([r['h'] for r in d], float)
s = np.array([r['s'] for r in d], float); r_ = np.array([r['r'] for r in d], float); w = np.array([r['w'] for r in d]); te = np.array([r['te'] for r in d]) == 1
res = np.where(w == 1, r_, 1 - r_)
sig = lambda x: 1 / (1 + np.exp(-x))
bits = np.concatenate([(g > 0).astype(int), chk[:, None]], 1); code = (bits * (1 << np.arange(6))).sum(1)
print('rows', len(d), 'test', te.sum(), 'distinct codes', len(set(code)), ' nonzero-lines frac', (g != 0).mean(0).round(2))
tr = ~te
def run(name, T):
    best = min(((np.mean((sig(h[tr] / sc) - T[tr]) ** 2), sc) for sc in (100, 150, 200, 250, 300, 400, 500, 600)))
    sc = best[1]; base = sig(h / sc)
    e_base = (base - T) ** 2
    # code only: per-class mean
    mu = np.array([T[tr & (code == c)].mean() if (tr & (code == c)).any() else T[tr].mean() for c in range(64)])
    e_code = (mu[code] - T) ** 2
    # eval + code: per-class mean residual on train
    rs = np.array([(T - base)[tr & (code == c)].mean() if (tr & (code == c)).any() else 0 for c in range(64)])
    e_comb = (np.clip(base + rs[code], 0, 1) - T) ** 2
    # eval + code interacted with eval sign
    cs = code * 2 + (h > 0)
    rs2 = np.array([(T - base)[tr & (cs == c)].mean() if (tr & (cs == c)).any() else 0 for c in range(128)])
    e_comb2 = (np.clip(base + rs2[cs], 0, 1) - T) ** 2
    const = (T[tr].mean() - T) ** 2
    dd = (e_comb - e_base)[te]
    print(f'\n{name}: handcrafted scale {sc}')
    for k, e in (('constant', const), ('hexagram code only (64 classes)', e_code), ('handcrafted eval', e_base), ('eval + code correction', e_comb), ('eval + code x sign(eval)', e_comb2)):
        print(f'  {k:34s} test MSE {e[te].mean():.5f}')
    print(f'  paired diff (eval+code) - eval: {dd.mean():+.6f} ± {1.96 * dd.std() / np.sqrt(len(dd)):.6f} (95%)')
    dd2 = (e_comb2 - e_base)[te]; print(f'  paired diff (eval+code x sign) - eval: {dd2.mean():+.6f} ± {1.96 * dd2.std() / np.sqrt(len(dd2)):.6f}')
run('target 0.5*sigmoid(search)+0.5*result', 0.5 * sig(s / 400) + 0.5 * res)
run('target = game result (stm POV)', res)
# information lost by binarising: linear head on group values vs on h alone
X = np.column_stack([g, chk, np.ones(len(g))]); T = res
for name, F in (('h only', np.column_stack([h / 300, np.ones(len(h))])), ('6 raw groups + chk', X / np.array([300, 300, 300, 300, 300, 1, 1]))):
    W = np.linalg.lstsq(F[tr], T[tr] - 0.5, rcond=None)[0]; p = np.clip(0.5 + F @ W, 0, 1)
    print(f'linear on {name}: test MSE vs result {np.mean((p - T)[te] ** 2):.5f}')
