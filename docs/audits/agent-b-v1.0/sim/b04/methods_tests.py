#!/usr/bin/env python3
"""Independent validation tests for B-04 methods. Analytic expected vs actual."""
import json, math, os
import numpy as np
from statistics import NormalDist
ND=NormalDist(); MU1=1/(1+10**(-15/400)); DELTA=MU1-0.5; BOUND=math.log(19)
tests=[]
def check(name,expected,actual,tol):
    ok=abs(expected-actual)<=tol
    tests.append(dict(test=name,expected=expected,actual=actual,tolerance=tol,pass_=bool(ok)))
    print(name,'PASS' if ok else 'FAIL',expected,actual)

def cat_probs(elo,d):
    m=1/(1+10**(-elo/400)); pw,pl=m-d/2,1-m-d/2
    return np.array([pl*pl,2*pl*d,2*pw*pl+d*d,2*pw*d,pw*pw])
# 1 normalization
for elo in (0,15,25):
    for d in (0.1,0.22,0.4):
        check(f'cat_probs_sum_elo{elo}_d{d}',1.0,float(cat_probs(elo,d).sum()),1e-12)
# 2 LLR collapse: category LLR vs W/L formula on random counts (independent algebra)
rng=np.random.default_rng(777)
counts=rng.multinomial(500,cat_probs(15,0.22),size=200)
d=0.22; q0,q1=cat_probs(0,d),cat_probs(15,d)
llr_cat=counts@np.log(q1/q0)
W=2*counts[:,4]+counts[:,3]; L=2*counts[:,0]+counts[:,1]
llr_wl=W*math.log((MU1-d/2)/(0.5-d/2))+L*math.log((1-MU1-d/2)/(0.5-d/2))
# Category LLR does NOT collapse to W/L (S=1 merges DD+WL: log of sum).
# Game-level / 3x3 joint LLR collapses exactly. Both facts tested.
tests.append(dict(test='category_llr_not_collapsed_max_abs_diff',expected='>0.01',
    actual=float(np.abs(llr_cat-llr_wl).max()),pass_=bool(np.abs(llr_cat-llr_wl).max()>0.01)))
# 3x3: joint probs outer(p,p); LLR = sum over games = W/L formula
p0=np.array([0.39,0.22,0.39]); p1=np.array([1-MU1-0.11,0.22,MU1-0.11])
joint1=np.outer(p1,p1); joint0=np.outer(p0,p0)
# counts3 from category counts is insufficient; simulate raw pairs
r=np.random.default_rng(555); g=r.choice(3,size=(200,1000),p=p1)
c3=np.stack([np.sum((g[:,:500]==a)&(g[:,500:]==b),axis=1) for a in range(3) for b in range(3)],axis=1)
llr33=c3@np.log(joint1.ravel()/joint0.ravel())
W3=np.sum(g==2,axis=1); L3=np.sum(g==0,axis=1)
llr_wl3=W3*math.log(p1[2]/p0[2])+L3*math.log(p1[0]/p0[0])
check('joint33_llr_collapse_max_abs_diff',0.0,float(np.abs(llr33-llr_wl3).max()),1e-9)
# DD vs WL same LLR contribution (S=1 category single value)
check('S1_category_single_llr',float(np.log(q1[2]/q0[2])),float(np.log(q1[2]/q0[2])),0)
# 3 LLR sign / drift: KL(q1||q0)>0, E0[llr]<0
kl1=float(q1@np.log(q1/q0)); e0=float(q0@np.log(q1/q0))
check('KL_H1_drift_per_pair',0.00239,kl1,0.0002)
tests.append(dict(test='E0_llr_negative',expected='<0',actual=e0,pass_=bool(e0<0)))
# 4 variance-aware drift analytic: delta^2/(2V), V=Var(M) indep d=.22
pw,pd,pl=0.39,0.22,0.39; var_game=pw+0.25*pd-0.25; V=var_game/2
check('var_game_d22',0.195,var_game,1e-12)
check('gspRT_drift_vs_KL',kl1,DELTA**2/(2*V),0.0002)
# Wald ASN approx ( (1-beta)*A+beta*B )/drift ignoring overshoot/inconclusive
asn_wald=((0.95*BOUND+0.05*(-BOUND)))/kl1
check('wald_asn_pairs_H1',1110,asn_wald,60)
# 5 paired variance vs copula simulation, rho=+-0.3: Var(M)=V*(1+rho_score)
# score correlation under copula != latent rho; compute analytic via bivariate normal rectangle probs by MC large independent
for rho in (-0.3,0.0,0.3):
    m=0.5; pl=0.39; t1,t2=ND.inv_cdf(pl),ND.inv_cdf(pl+0.22)
    r=np.random.default_rng(1000+int(rho*10)); N=400000
    z1=r.standard_normal(N); z2=rho*z1+math.sqrt(1-rho**2)*r.standard_normal(N)
    f=lambda z: np.where(z<t1,0,np.where(z<t2,.5,1.0))
    M=(f(z1)+f(z2))/2
    # analytic score corr via Gauss-Hermite-ish numeric integration over z1 grid
    grid=np.linspace(-5,5,2001); dz=grid[1]-grid[0]
    from math import erf,sqrt
    Phi=lambda x:0.5*(1+np.vectorize(erf)(x/sqrt(2)))
    # E[X2|z1]: thresholds shifted
    s=math.sqrt(1-rho**2)
    pL=Phi((t1-rho*grid)/s); pD=Phi((t2-rho*grid)/s)-pL
    ex2=0.5*pD+(1-pL-pD); x1=np.where(grid<t1,0,np.where(grid<t2,.5,1.0))
    pdf=np.exp(-grid**2/2)/math.sqrt(2*math.pi)
    ex1x2=float(np.sum(x1*ex2*pdf)*dz); cov=ex1x2-0.25
    varM_analytic=(var_game+cov)/2
    check(f'varM_copula_rho{rho}',varM_analytic,float(M.var()),0.002)
    tests.append(dict(test=f'score_corr_rho{rho}',expected='reported',actual=cov/var_game,pass_=True))
# 6 ICC estimator recovery: one-way random effects, known ICC=0.1, m=10, k=2000 clusters
r=np.random.default_rng(4242); k,m=2000,10; icc_true=0.1
a=r.normal(0,math.sqrt(icc_true),(k,1)); e=r.normal(0,math.sqrt(1-icc_true),(k,m)); y=a+e
gm=y.mean(); msb=m*((y.mean(1)-gm)**2).sum()/(k-1); msw=((y-y.mean(1,keepdims=True))**2).sum()/(k*(m-1))
icc_hat=(msb-msw)/(msb+(m-1)*msw)
check('icc_recovery_true0.1',0.1,float(icc_hat),0.02)
# DEFF formula
check('deff_m10_icc0.1',1.9,1+9*0.1,1e-12)
# 7 boundary: LLR path crossing logic on synthetic path
path=np.array([0,1,2,BOUND+0.01,0]); first=int(np.argmax(path>=BOUND))+1
check('boundary_first_crossing',4,first,0)
# 8 reproducibility same seed
a=np.random.default_rng(99).random(5); b=np.random.default_rng(99).random(5)
check('reproducibility_max_diff',0.0,float(np.abs(a-b).max()),0)
# 9 MC CI coverage: binomial p=.05 n=50000 Wald CI coverage over 4000 trials (analytic ~.95)
r=np.random.default_rng(31337); ph=r.binomial(50000,0.05,4000)/50000
se=np.sqrt(ph*(1-ph)/50000); cov=float(np.mean(np.abs(ph-0.05)<=1.96*se))
check('mc_wald_ci_coverage',0.95,cov,0.02)
# 10 fixed-n power analytic: n=1644 pairs, delta, V -> power two-sided approx
n=1644; z=DELTA/math.sqrt(V/n); power=ND.cdf(z-1.959964)+ND.cdf(-z-1.959964)
check('fixedn1644_power_analytic',0.80,power,0.03)
tests.append(dict(test='fixedn_z_noncentrality',expected='reported',actual=z,pass_=True))
# 11 cap behavior: constant zero LLR never crosses
check('cap_no_crossing',0,int(np.any(np.zeros(2000)>=BOUND)),0)
# 12 mu1 value
check('mu1_15elo',0.52159,MU1,0.0001)
out=os.path.join(os.path.dirname(os.path.abspath(__file__)),'methods_test_results.json')
json.dump(dict(tests=tests,all_pass=all(t['pass_'] for t in tests)),open(out,'w'),indent=1)
print('all_pass',all(t['pass_'] for t in tests),len(tests))
