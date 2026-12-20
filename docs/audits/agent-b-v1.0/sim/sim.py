#!/usr/bin/env python3
"""B-03 pentanomial SPRT Monte Carlo calibration. No chess engine involved.
Model: per-game trinomial, mu(elo)=1/(1+10^(-elo/400)), pD=d, pW=mu-d/2, pL=1-mu-d/2.
LLR (primary): plug-in. After each pair, d_hat=(draws+0.5)/(2n+1) (Jeffreys);
pair-category probs under H0/H1 from trinomial convolution assuming within-pair
independence; LLR=sum_k count_k*log(p1_k/p0_k). Bounds +-ln(19), alpha=beta=.05,
elo0=0, elo1=15, cap 2000 pairs, decisions allowed from pair 10.
Scenario E replicates repo trinomial SPRT (match.mjs sprtStatus) on old design.
"""
import json, math, os
import numpy as np
from statistics import NormalDist

ND = NormalDist()
REPS = 20000
CAP = 2000
BOUND = math.log(19.0)
D0 = 0.22
CAT_SCORE = np.array([0.0, 0.5, 1.0, 1.5, 2.0])  # index by pair score*2

def mu(elo): return 1.0 / (1.0 + 10.0 ** (-np.asarray(elo, dtype=float) / 400.0))

def cat_probs(elo, d):
    """Pair category probs (scores 0,.5,1,1.5,2), within-pair independence.
    elo, d scalars or arrays -> (...,5)."""
    m = mu(elo); pw = m - d / 2; pl = 1 - m - d / 2; pd = np.asarray(d, dtype=float)
    return np.stack([pl*pl, 2*pl*pd, 2*pw*pl + pd*pd, 2*pw*pd, pw*pw], axis=-1)

def llr_from_wld(wins, losses, draws, n, fixed_d=None):
    # Pair-category LLR under trinomial convolution: pD identical under H0/H1
    # given d_hat, so LLR collapses to wins*log(pw1/pw0)+losses*log(pl1/pl0).
    d = np.full(len(wins), D0) if fixed_d else (draws + 0.5) / (2 * n + 1)
    d = np.clip(d, 0.01, 0.9)
    m1 = float(mu(15.0))
    pw0, pl0 = 0.5 - d / 2, 0.5 - d / 2
    pw1, pl1 = m1 - d / 2, 1 - m1 - d / 2
    return wins * np.log(pw1 / pw0) + losses * np.log(pl1 / pl0)

def run_pairs(gen, cap=CAP, reps=REPS, fixed_d=False):
    """gen(rng, step, reps) -> (score1, score2) arrays in {0,.5,1} for A."""
    rng = gen['rng']
    wins = np.zeros(reps); losses = np.zeros(reps); draws = np.zeros(reps)
    stop = np.full(reps, cap); decision = np.zeros(reps, dtype=int)  # +1 H1 -1 H0 0 cap
    alive = np.ones(reps, dtype=bool)
    state = {}
    for step in range(1, cap + 1):
        s1, s2 = gen['fn'](rng, step, reps, state)
        rows = np.arange(reps)
        wins[alive] += (s1[alive] == 1).astype(float) + (s2[alive] == 1)
        losses[alive] += (s1[alive] == 0).astype(float) + (s2[alive] == 0)
        draws[alive] += (s1[alive] == 0.5).astype(float) + (s2[alive] == 0.5)
        if step >= 10 and alive.any():
            llr = llr_from_wld(wins[alive], losses[alive], draws[alive], step, fixed_d)
            sub = rows[alive]
            hit1 = sub[llr >= BOUND]; hit0 = sub[llr <= -BOUND]
            decision[hit1] = 1; decision[hit0] = -1
            stop[hit1] = step; stop[hit0] = step
            alive[hit1] = False; alive[hit0] = False
            if not alive.any(): break
    return decision, stop

def games_from_probs(rng, elo_eff, d):
    """elo_eff, d: arrays (reps,) for one game -> score array."""
    m = mu(elo_eff); pl = 1 - m - d / 2
    u = rng.random(len(pl))
    return np.where(u < pl, 0.0, np.where(u < pl + d, 0.5, 1.0))

def summarize(decision, stop, elo):
    n = len(decision)
    def ci(k):
        p = k / n; se = math.sqrt(p * (1 - p) / n)
        return round(p, 4), [round(max(0, p - 1.96 * se), 4), round(min(1, p + 1.96 * se), 4)]
    p1, ci1 = ci(int((decision == 1).sum())); p0, ci0 = ci(int((decision == -1).sum()))
    pinc, ciinc = ci(int((decision == 0).sum()))
    return dict(true_elo=elo, reps=n, p_accept_H1=p1, ci_H1=ci1, p_accept_H0=p0, ci_H0=ci0,
                p_inconclusive_cap=pinc, ci_inc=ciinc,
                asn_mean=round(float(stop.mean()), 1), asn_median=float(np.median(stop)),
                stop_q10=float(np.quantile(stop, .1)), stop_q90=float(np.quantile(stop, .9)))

# --- scenario generators: factory(elo, seed) -> gen dict ---
def scen_A(elo, seed, fixed_d=False):
    rng = np.random.default_rng(seed)
    def fn(rng, step, reps, state):
        e = np.full(reps, float(elo)); d = np.full(reps, D0)
        return games_from_probs(rng, e, d), games_from_probs(rng, e, d)
    return dict(rng=rng, fn=fn)

def scen_B_draw(elo, seed):
    rng = np.random.default_rng(seed); a, b = 3.555, 12.605  # mean .22 sd .10
    def fn(rng, step, reps, state):
        d = rng.beta(a, b, reps); e = np.full(reps, float(elo))
        return games_from_probs(rng, e, d), games_from_probs(rng, e, d)
    return dict(rng=rng, fn=fn)

def scen_B_diff(elo, seed):
    rng = np.random.default_rng(seed)
    def fn(rng, step, reps, state):
        e = elo + rng.normal(0, 50, reps); d = np.full(reps, D0)  # shared difficulty
        return games_from_probs(rng, e, d), games_from_probs(rng, e, d)
    return dict(rng=rng, fn=fn)

def scen_C(rho):
    def make(elo, seed):
        rng = np.random.default_rng(seed)
        m = float(mu(elo)); pl = 1 - m - D0 / 2
        t1, t2 = ND.inv_cdf(pl), ND.inv_cdf(pl + D0)
        def fn(rng, step, reps, state):
            z1 = rng.standard_normal(reps)
            z2 = rho * z1 + math.sqrt(1 - rho * rho) * rng.standard_normal(reps)
            f = lambda z: np.where(z < t1, 0.0, np.where(z < t2, 0.5, 1.0))
            return f(z1), f(z2)
        return dict(rng=rng, fn=fn)
    return make

def scen_D(grouped):
    def make(elo, seed):
        rng = np.random.default_rng(seed)
        def fn(rng, step, reps, state):
            if (not grouped) or (step - 1) % 10 == 0:
                state['g'] = rng.normal(0, 75, reps)  # family effect, Elo units
            e = elo + state['g']; d = np.full(reps, D0)
            return games_from_probs(rng, e, d), games_from_probs(rng, e, d)
        return dict(rng=rng, fn=fn)
    return make

def scen_F(elo, seed):
    rng = np.random.default_rng(seed)
    def fn(rng, step, reps, state):
        delta = rng.normal(30, 40, reps)  # per-position white advantage, Elo-equiv
        d = np.full(reps, D0)
        return (games_from_probs(rng, elo + delta, d),
                games_from_probs(rng, elo - delta, d))
    return dict(rng=rng, fn=fn)

def scen_F2(elo, seed):
    """Config x color interaction: A gains extra +25 Elo as White only."""
    rng = np.random.default_rng(seed)
    def fn(rng, step, reps, state):
        delta = rng.normal(30, 40, reps); d = np.full(reps, D0)
        return (games_from_probs(rng, elo + delta + 25, d),
                games_from_probs(rng, elo - delta, d))
    return dict(rng=rng, fn=fn)

# --- scenario E: old design + repo trinomial SPRT ---
def repo_sprt_llr(wins, draws, losses):
    w, l, d = wins + .5, losses + .5, draws + .5; n = w + l + d
    pw, pl = w / n, l / n
    draw_elo = 200 * np.log10((1 - pl) / pl * (1 - pw) / pw)
    x = 10 ** (-draw_elo / 400); scale = 4 * x / (1 + x) ** 2
    def rates(be):
        pwin = 1 / (1 + 10 ** ((draw_elo - be) / 400))
        ploss = 1 / (1 + 10 ** ((draw_elo + be) / 400))
        return pwin, 1 - pwin - ploss, ploss
    w0, d0, l0 = rates(0.0); w1, d1, l1 = rates(15.0 / scale)
    return w * np.log(w1 / w0) + l * np.log(l1 / l0) + d * np.log(d1 / d0)

def scen_E(elo, seed, cap_games=2000, suite=48):
    rng = np.random.default_rng(seed)
    # 48 unique games: half A-white (+30), half A-black (-30), fixed per position
    eff = elo + np.where(np.arange(suite) % 2 == 0, 30.0, -30.0)
    m = mu(eff); pl = 1 - m - D0 / 2
    u = rng.random((REPS, suite))
    uniq = np.where(u < pl, 0.0, np.where(u < pl + D0, 0.5, 1.0))  # deterministic repeats
    wins = np.zeros(REPS); draws = np.zeros(REPS); losses = np.zeros(REPS)
    stop = np.full(REPS, cap_games); decision = np.zeros(REPS, dtype=int)
    alive = np.ones(REPS, dtype=bool)
    for i in range(cap_games):
        s = uniq[:, i % suite]
        wins[alive] += (s[alive] == 1); draws[alive] += (s[alive] == .5); losses[alive] += (s[alive] == 0)
        if i % 2 == 1 and alive.any():  # check every 2 games
            llr = repo_sprt_llr(wins[alive], draws[alive], losses[alive])
            sub = np.arange(REPS)[alive]
            h1, h0 = sub[llr >= BOUND], sub[llr <= -BOUND]
            decision[h1] = 1; decision[h0] = -1; stop[h1] = i + 1; stop[h0] = i + 1
            alive[h1] = False; alive[h0] = False
            if not alive.any(): break
    out = summarize(decision, stop, elo); out['unit'] = 'games'; return out

SCENARIOS = [
    ('A_ideal_iid_plugin', scen_A, {}),
    ('A_ideal_iid_fixed_d', scen_A, {'fixed_d': True}),
    ('B_draw_heterogeneity', scen_B_draw, {}),
    ('B_difficulty_heterogeneity_sd50', scen_B_diff, {}),
    ('C_within_pair_rho_-0.3', scen_C(-0.3), {}),
    ('C_within_pair_rho_+0.3', scen_C(0.3), {}),
    ('D_clustered_grouped_fam10_sd75', scen_D(True), {}),
    ('D_clustered_shuffled', scen_D(False), {}),
    ('F_color_advantage_N30_40', scen_F, {}),
    ('F2_config_color_interaction', scen_F2, {}),
]

def main():
    results = {'params': dict(reps=REPS, cap_pairs=CAP, alpha=0.05, beta=0.05, bounds=BOUND,
                              elo0=0, elo1=15, draw_rate=D0, min_pairs_before_decision=10,
                              llr='plug-in d_hat Jeffreys, trinomial-convolution pair probs',
                              numpy=np.__version__), 'scenarios': {}}
    seed = 20261220
    for name, factory, kw in SCENARIOS:
        results['scenarios'][name] = {}
        for elo in (0, 15):
            seed += 1
            dec, stop = run_pairs(factory(elo, seed), fixed_d=kw.get('fixed_d', False))
            r = summarize(dec, stop, elo); r['seed'] = seed; r['unit'] = 'pairs'
            results['scenarios'][name][f'elo{elo}'] = r
            print(name, elo, r['p_accept_H1'], r['p_accept_H0'], r['p_inconclusive_cap'], r['asn_mean'])
    # A with large cap
    for elo in (0, 15):
        seed += 1
        dec, stop = run_pairs(scen_A(elo, seed), cap=10000)
        r = summarize(dec, stop, elo); r['seed'] = seed; r['cap_pairs'] = 10000
        results['scenarios'].setdefault('A_ideal_iid_cap10000', {})[f'elo{elo}'] = r
        print('A_cap10000', elo, r['p_accept_H1'], r['p_accept_H0'], r['p_inconclusive_cap'], r['asn_mean'])
    # E old design
    results['scenarios']['E_old_design_48cycle_trinomial'] = {}
    for elo in (0, 15):
        seed += 1
        r = scen_E(elo, seed); r['seed'] = seed
        results['scenarios']['E_old_design_48cycle_trinomial'][f'elo{elo}'] = r
        print('E_old', elo, r['p_accept_H1'], r['p_accept_H0'], r['p_inconclusive_cap'], r['asn_mean'])
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results.json')
    json.dump(results, open(out, 'w'), indent=1)
    print('written', out)

if __name__ == '__main__':
    main()
