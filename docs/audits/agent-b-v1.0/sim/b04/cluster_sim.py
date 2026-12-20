#!/usr/bin/env python3
"""B-04 clustering validation Monte Carlo. No chess engine; statistical model only.

Pair model (same as B-03 sim.py): per game mu(elo)=1/(1+10^(-elo/400)), pD=d,
pW=mu-d/2, pL=1-mu-d/2. Family effect g~N(0,sd) Elo added to BOTH games of a
pair (gamma-type) and shared by fam_size consecutive pairs in grouped order.
SPRT: B-03 trinomial-convolution plug-in LLR, bounds +-ln19, cap 2000 pairs,
decisions from pair 10. Also fixed-n pair-mean z-test (var0 = 0.0975 at d=.22).
C1 vs C2 use IDENTICAL generated pair outcomes; C2 only permutes order.
"""
import json, math, os
import numpy as np

REPS = int(os.environ.get("B04_REPS", "50000"))
CAP = 2000
BOUND = math.log(19.0)
D0 = 0.22
CHUNK = 2500
# pair outcome code = c1*3+c2, c in {0=L,1=D,2=W}
WC = np.array([ (i//3==2)+(i%3==2) for i in range(9)], dtype=np.int8)
LC = np.array([ (i//3==0)+(i%3==0) for i in range(9)], dtype=np.int8)
DC = np.array([ (i//3==1)+(i%3==1) for i in range(9)], dtype=np.int8)

def mu(elo): return 1.0/(1.0+10.0**(-elo/400.0))

def gen_codes(rng, reps, elo, fam_sd=0.0, fam_size=10, regen_each_pair=False,
              color_sd=0.0, draw_het=False, repeat=1):
    """Return (reps,CAP) int8 pair codes in grouped order."""
    cap_u = CAP//repeat
    if regen_each_pair:
        g = rng.normal(0, fam_sd, (reps, cap_u))
    elif fam_sd > 0:
        nf = math.ceil(cap_u/fam_size)
        g = np.repeat(rng.normal(0, fam_sd, (reps, nf)), fam_size, axis=1)[:, :cap_u]
    else:
        g = np.zeros((reps, cap_u))
    delta = rng.normal(0, color_sd, (reps, cap_u)) if color_sd else 0.0
    d = rng.beta(3.555, 12.605, (reps, cap_u)) if draw_het else D0
    codes = []
    for sgn in (+1, -1):
        m = mu(elo + g + sgn*delta)
        pl = 1 - m - d/2
        u = rng.random((reps, cap_u), dtype=np.float32)
        codes.append(np.where(u < pl, 0, np.where(u < pl + d, 1, 2)).astype(np.int8))
    code = codes[0]*3 + codes[1]
    if repeat > 1:
        code = np.tile(code, (1, repeat))
    return code

def eval_sprt(code):
    """code (reps,CAP) -> decision (+1/-1/0), stop pair, fixed-n z rejections."""
    W = np.cumsum(WC[code], axis=1, dtype=np.int32)
    L = np.cumsum(LC[code], axis=1, dtype=np.int32)
    D = np.cumsum(DC[code], axis=1, dtype=np.int32)
    n = np.arange(1, CAP+1)
    dhat = np.clip((D + 0.5)/(2*n + 1), 0.01, 0.9)
    m1 = mu(15.0)
    llr = W*np.log((m1-dhat/2)/(0.5-dhat/2)) + L*np.log((1-m1-dhat/2)/(0.5-dhat/2))
    llr[:, :9] = 0.0
    hit1 = llr >= BOUND; hit0 = llr <= -BOUND
    first1 = np.where(hit1.any(1), hit1.argmax(1), CAP+1)
    first0 = np.where(hit0.any(1), hit0.argmax(1), CAP+1)
    dec = np.zeros(len(code), dtype=int); stop = np.full(len(code), CAP)
    a = first1 < first0; b = first0 < first1
    dec[a] = 1; stop[a] = first1[a]+1
    dec[b] = -1; stop[b] = first0[b]+1
    fixed = {}
    for nn in (150, 500, 1000, 2000):
        meanM = (W[:, nn-1] + 0.5*D[:, nn-1])/(2*nn)
        z = (meanM - 0.5)/math.sqrt(0.0975/nn)
        fixed[nn] = (np.abs(z) > 1.959964, z > 1.959964, float(meanM.var()))
    return dec, stop, fixed

def summarize(dec, stop, fixed_acc, elo, seed):
    n = len(dec)
    def ci(k):
        p = k/n; se = math.sqrt(p*(1-p)/n)
        return round(p,4), [round(max(0,p-1.96*se),4), round(min(1,p+1.96*se),4)]
    p1,c1 = ci(int((dec==1).sum())); p0,c0 = ci(int((dec==-1).sum()))
    pi,cii = ci(int((dec==0).sum()))
    fx = {}
    for nn,(rej2,rej1,varsum) in fixed_acc.items():
        pr,cr = ci(int(rej2)); pu,cu = ci(int(rej1))
        fx[str(nn)] = dict(p_reject_2sided=pr, ci=cr, p_reject_upper=pu,
                           var_meanM=round(varsum/n,6),
                           var_ratio_vs_iid=round((varsum/n)/(0.0975/nn),3))
    return dict(true_elo=elo, reps=n, seed=seed, p_accept_H1=p1, ci_H1=c1,
                p_accept_H0=p0, ci_H0=c0, p_inconclusive_cap=pi, ci_inc=cii,
                asn_mean=round(float(stop.mean()),1), asn_median=float(np.median(stop)),
                stop_q10=float(np.quantile(stop,.1)), stop_q90=float(np.quantile(stop,.9)),
                fixed_n_z=fx)

def run_scenario(name, elo, seed, paired_shuffle=False, **kw):
    """Returns dict; if paired_shuffle, also evaluates permuted identical data."""
    rng = np.random.default_rng(seed)
    decs, stops = [], []
    decs_s, stops_s = [], []
    fixed_acc = {nn:[0,0,0.0] for nn in (150,500,1000,2000)}
    fixed_acc_s = {nn:[0,0,0.0] for nn in (150,500,1000,2000)}
    done = 0
    while done < REPS:
        r = min(CHUNK, REPS-done)
        code = gen_codes(rng, r, elo, **kw)
        dec, stop, fx = eval_sprt(code)
        decs.append(dec); stops.append(stop)
        for nn,(a,b,v) in fx.items():
            fixed_acc[nn][0]+=int(a.sum()); fixed_acc[nn][1]+=int(b.sum()); fixed_acc[nn][2]+=v*r
        if paired_shuffle:
            code_s = rng.permuted(code, axis=1)
            dec2, stop2, fx2 = eval_sprt(code_s)
            decs_s.append(dec2); stops_s.append(stop2)
            for nn,(a,b,v) in fx2.items():
                fixed_acc_s[nn][0]+=int(a.sum()); fixed_acc_s[nn][1]+=int(b.sum()); fixed_acc_s[nn][2]+=v*r
        done += r
    out = summarize(np.concatenate(decs), np.concatenate(stops), fixed_acc, elo, seed)
    print(name, elo, out['p_accept_H1'], out['p_accept_H0'], out['p_inconclusive_cap'], out['asn_mean'], flush=True)
    if paired_shuffle:
        out_s = summarize(np.concatenate(decs_s), np.concatenate(stops_s), fixed_acc_s, elo, seed)
        print(name+'_SHUFFLED_IDENTICAL', elo, out_s['p_accept_H1'], out_s['p_accept_H0'],
              out_s['p_inconclusive_cap'], out_s['asn_mean'], flush=True)
        return out, out_s
    return out

def icc_nominal(fam_sd):
    """Analytic ICC of pair mean M under family effect sd (Elo), elo=0, d=.22.
    Numeric integration over g~N(0,sd)."""
    gs = np.linspace(-4*fam_sd, 4*fam_sd, 20001)
    w = np.exp(-gs**2/(2*fam_sd**2)); w /= w.sum()
    m = mu(gs); pw = m-D0/2; pl = 1-m-D0/2
    ex2 = pw + 0.25*D0
    var_game = ex2 - m**2
    var_between = float((w*m**2).sum() - (w*m).sum()**2)
    var_within_M = float((w*var_game).sum())/2.0
    return dict(fam_sd=fam_sd, var_between=var_between, var_within_pairmean=var_within_M,
                icc_pairmean=var_between/(var_between+var_within_M))

def icc_empirical(seed=20261301, families=4000, fam_size=10, fam_sd=75.0):
    rng = np.random.default_rng(seed)
    g = rng.normal(0, fam_sd, families)
    m = mu(g); pl = 1-m-D0/2
    # pair means: families x fam_size, two games each
    u = rng.random((families, fam_size, 2))
    x = np.where(u < pl[:,None,None], 0.0, np.where(u < pl[:,None,None]+D0, 0.5, 1.0))
    M = x.mean(axis=2)
    grand = M.mean(); fam_means = M.mean(axis=1)
    ssb = fam_size*((fam_means-grand)**2).sum()
    ssw = ((M-fam_means[:,None])**2).sum()
    msb = ssb/(families-1); msw = ssw/(families*(fam_size-1))
    icc = (msb-msw)/(msb+(fam_size-1)*msw)
    return dict(seed=seed, families=families, fam_size=fam_size, fam_sd=fam_sd,
                icc_anova=float(icc), msb=float(msb), msw=float(msw))

def between_run(seed=20261302, reps=50000, hooks=6, screen_pairs=150, conf_pairs=1000,
                pos_sd=50.0, overlap=1.0):
    """Screen+confirmatory, true elo 0 all hooks; chunked to bound memory.
    Selection: hook with max screen estimate; report confirmatory estimate."""
    rng = np.random.default_rng(seed)
    res = {}
    for mode in ('same_positions','independent_suite','partial_overlap_0.5'):
        nsh = 0 if mode=='independent_suite' else (screen_pairs//2 if mode=='partial_overlap_0.5' else screen_pairs)  # same suite: screen positions are subset of confirmatory
        acc = dict(sx=0.0, sy=0.0, sxx=0.0, syy=0.0, sxy=0.0, scr_sel=0.0,
                   conf_sel=0.0, conf_all=0.0, rej=0, done=0)
        while acc['done'] < reps:
            r = min(2500, reps-acc['done'])
            eff_screen = rng.normal(0,pos_sd,(r,hooks,screen_pairs))
            eff_conf = rng.normal(0,pos_sd,(r,hooks,conf_pairs))
            if nsh>0:
                idx = np.arange(nsh)
                eff_conf[:,:,:nsh] = eff_screen[:,:,idx]
            def est(eff):
                m = mu(eff); pl = 1-m-D0/2
                u = rng.random(eff.shape+(2,), dtype=np.float32)
                x = np.where(u<pl[...,None],0.0,np.where(u<pl[...,None]+D0,0.5,1.0))
                return x.mean(axis=(2,3))
            scr = est(eff_screen); conf = est(eff_conf)
            sel = scr.argmax(axis=1); rows = np.arange(r)
            x0, y0 = scr[:,0], conf[:,0]
            acc['sx']+=x0.sum(); acc['sy']+=y0.sum(); acc['sxx']+=(x0*x0).sum()
            acc['syy']+=(y0*y0).sum(); acc['sxy']+=(x0*y0).sum()
            acc['scr_sel']+=scr[rows,sel].sum(); acc['conf_sel']+=conf[rows,sel].sum()
            acc['conf_all']+=conf.sum()
            acc['rej']+=int((np.abs(conf[rows,sel]-0.5)>1.959964*math.sqrt(0.0975/conf_pairs)).sum())
            acc['done']+=r
        n=reps
        cov=acc['sxy']/n-(acc['sx']/n)*(acc['sy']/n)
        corr=cov/math.sqrt((acc['sxx']/n-(acc['sx']/n)**2)*(acc['syy']/n-(acc['sy']/n)**2))
        res[mode]=dict(seed=seed,reps=reps,hooks=hooks,screen_pairs=screen_pairs,
            conf_pairs=conf_pairs,pos_sd=pos_sd,shared_positions=nsh,
            corr_screen_conf_hook0=round(float(corr),4),
            mean_screen_selected=round(acc['scr_sel']/n,4),
            mean_conf_selected=round(acc['conf_sel']/n,4),
            mean_conf_unselected=round(acc['conf_all']/(n*hooks),4),
            p_conf_z_reject_selected=round(acc['rej']/n,4))
        print('between_run',mode,res[mode],flush=True)
    return res

CHECKPOINT=None
def main():
    results = {'params': dict(reps=REPS, cap_pairs=CAP, bounds=BOUND, elo0=0, elo1=15,
                              draw_rate=D0, min_pairs=10, numpy=np.__version__,
                              llr='B-03 trinomial-convolution plug-in (comparability)'),
               'icc_nominal': {str(sd): icc_nominal(sd) for sd in (25,50,75)},
               'icc_empirical': icc_empirical(),
               'scenarios': {}}
    print(results['icc_nominal']); print(results['icc_empirical'])
    S = results['scenarios']; seed = 20261250
    def nxt():
        nonlocal seed; seed += 1; return seed
    for elo in (0,15):
        S.setdefault('C0_iid',{})[f'elo{elo}'] = run_scenario('C0_iid', elo, nxt())
    for elo in (0,15):
        g,s = run_scenario('C1_grouped_fam10_sd75', elo, nxt(), paired_shuffle=True,
                           fam_sd=75, fam_size=10)
        S.setdefault('C1_grouped_fam10_sd75',{})[f'elo{elo}'] = g
        S.setdefault('C2_shuffled_identical_fam10_sd75',{})[f'elo{elo}'] = s
    for elo in (0,15):
        S.setdefault('B03_shuffled_regenerated_iid_het_sd75',{})[f'elo{elo}'] = \
            run_scenario('B03_shuffled_regen', elo, nxt(), fam_sd=75, regen_each_pair=True)
    for sd in (25,50):
        for elo in (0,15):
            g,s = run_scenario(f'C1_grouped_fam10_sd{sd}', elo, nxt(), paired_shuffle=True,
                               fam_sd=sd, fam_size=10)
            S.setdefault(f'C1_grouped_fam10_sd{sd}',{})[f'elo{elo}'] = g
            S.setdefault(f'C2_shuffled_identical_fam10_sd{sd}',{})[f'elo{elo}'] = s
    for fs in (5,20):
        g,s = run_scenario(f'C1_grouped_fam{fs}_sd75', 0, nxt(), paired_shuffle=True,
                           fam_sd=75, fam_size=fs)
        S.setdefault(f'C1_grouped_fam{fs}_sd75',{})['elo0'] = g
        S.setdefault(f'C2_shuffled_identical_fam{fs}_sd75',{})['elo0'] = s
    for rep in (2,4):
        for elo in (0,15):
            S.setdefault(f'C4_repeated_positions_x{rep}',{})[f'elo{elo}'] = \
                run_scenario(f'C4_repeat{rep}', elo, nxt(), repeat=rep)
    for elo in (0,15):
        g,s = run_scenario('C6_combined_fam10_sd50_color40_drawhet', elo, nxt(),
                           paired_shuffle=True, fam_sd=50, fam_size=10,
                           color_sd=40, draw_het=True)
        S.setdefault('C6_combined_grouped',{})[f'elo{elo}'] = g
        S.setdefault('C6_combined_shuffled_identical',{})[f'elo{elo}'] = s
    results['between_run'] = between_run()
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cluster_results.json')
    json.dump(results, open(out,'w'), indent=1)
    print('written', out)

if __name__ == '__main__':
    main()
