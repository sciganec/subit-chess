#!/usr/bin/env python3
"""B-04 methods Monte Carlo calibration. No chess engine.
A repo trinomial plug-in (game-level, BayesElo drawElo, check each pair=2 games);
B pentanomial convolution plug-in via W/L (game-level equivalent);
Bcat true pentanomial category-count plug-in (S=1 merges DD+WL);
C variance-aware GSPRT: M=(X1+X2)/2, mu0=.5, mu1=logistic(15)=.52157,
  LLR_n=n*(mu1-mu0)*(2*mu_hat-mu0-mu1)/(2*V_hat), V_hat=sample var(M), min 50 pairs;
D fixed-n=1644 paired z-test.
Bounds +-ln19, cap 2000 pairs primary, 50000 reps, documented seeds.
"""
import json, math, os
import numpy as np
from statistics import NormalDist
ND=NormalDist(); REPS=50000; CHUNK=2000; BOUND=math.log(19.0)
MU1=1/(1+10**(-15/400)); DELTA=MU1-0.5
CAT_M=np.array([0,.25,.5,.75,1.0]); CAT_W=np.array([0,0,1,1,2.0]); CAT_L=np.array([2,1,1,0,0.0])
# NOTE CAT_W/L for S=1 category ambiguous (DD vs WL): only used in iid category gen
# where we instead draw ordered pair outcomes; see gen_increments.

def mu(elo): return 1/(1+10**(-np.asarray(elo,dtype=float)/400))

def gen_increments(rng,n,cap,elo,d=0.22,rho=0.0,cluster_sd=0.0,fam=10,diff_sd=0.0):
    """Return dW,dL,M,S2 arrays (n,cap)."""
    if rho!=0.0:
        m=float(mu(elo)); pl=1-m-d/2; t1,t2=ND.inv_cdf(pl),ND.inv_cdf(pl+d)
        z1=rng.standard_normal((n,cap)); z2=rho*z1+math.sqrt(1-rho*rho)*rng.standard_normal((n,cap))
        f=lambda z: np.where(z<t1,0.0,np.where(z<t2,0.5,1.0))
        X1,X2=f(z1),f(z2)
    else:
        eff=np.full((n,cap),float(elo))
        if diff_sd: eff=eff+rng.normal(0,diff_sd,(n,cap))
        if cluster_sd:
            nf=(cap+fam-1)//fam
            eff=eff+np.repeat(rng.normal(0,cluster_sd,(n,nf)),fam,axis=1)[:,:cap]
        m=mu(eff); pl=1-m-d/2
        def game():
            u=rng.random((n,cap)); return np.where(u<pl,0.0,np.where(u<pl+d,0.5,1.0))
        X1,X2=game(),game()
    return (X1==1).astype(np.int8)+(X2==1),(X1==0).astype(np.int8)+(X2==0),(X1+X2)/2,np.rint(2*X1+2*X2).astype(np.int8)

def repo_llr(w,dr,l):
    w,l,dr=w+.5,l+.5,dr+.5; n=w+l+dr; pw,pl=w/n,l/n
    de=200*np.log10((1-pl)/pl*(1-pw)/pw); x=10**(-de/400); scale=4*x/(1+x)**2
    def rates(be):
        pwin=1/(1+10**((de-be)/400)); ploss=1/(1+10**((de+be)/400)); return pwin,1-pwin-ploss,ploss
    w0,d0,l0=rates(0.0); w1,d1,l1=rates(15.0/scale)
    return w*np.log(w1/w0)+l*np.log(l1/l0)+dr*np.log(d1/d0)

def decide(llr,cap,minp,bm=1.0):
    sub=llr[:,:cap].copy()
    if minp>1: sub[:,:minp-1]=0
    h1=sub>=BOUND*bm; h0=sub<=-BOUND*bm
    f1=np.where(h1.any(1),h1.argmax(1)+1,cap+1); f0=np.where(h0.any(1),h0.argmax(1)+1,cap+1)
    dec=np.where((f1<f0)&(f1<=cap),1,np.where((f0<f1)&(f0<=cap),-1,0))
    return dec,np.minimum(np.minimum(f1,f0),cap)

def eval_all(dW,dL,M,S2,cap):
    idx=np.arange(1,cap+1)
    W=np.cumsum(dW,axis=1).astype(float); L=np.cumsum(dL,axis=1).astype(float); D=2*idx-W-L
    dhat=np.clip((D+0.5)/(2*idx+1),0.01,0.9)
    llrB=W*np.log((MU1-dhat/2)/(0.5-dhat/2))+L*np.log((1-MU1-dhat/2)/(0.5-dhat/2))
    llrBcat=np.zeros_like(W)
    for k in range(5):
        ck=np.cumsum(S2==k,axis=1).astype(float)
        def q(mu_):
            pw,pl,pd=mu_-dhat/2,1-mu_-dhat/2,dhat
            return [pl*pl,2*pl*pd,2*pw*pl+pd*pd,2*pw*pd,pw*pw][k]
        llrBcat+=ck*np.log(np.maximum(q(MU1),1e-12)/np.maximum(q(0.5),1e-12))
    llrA=repo_llr(W,D,L)
    cs=np.cumsum(M,axis=1); cs2=np.cumsum(M*M,axis=1); mean=cs/idx
    var=np.maximum((cs2-idx*mean**2)/np.maximum(idx-1,1),1e-9)
    llrC=idx*DELTA*(2*mean-0.5-MU1)/(2*var)
    out={}
    primary=min(cap,2000)
    for name,llr,minp in [('A_trinomial_repo',llrA,1),('B_pentanomial_conv_WL',llrB,10),
                          ('Bcat_pentanomial_category',llrBcat,10),('C_variance_aware',llrC,50)]:
        out[name]=decide(llr,primary,minp)
    if cap>2000:
        for c in (1000,2500,3500): out[f'C_variance_aware_cap{c}']=decide(llrC,c,50)
    for bm in (1.05,1.10,1.20): out[f'C_variance_aware_boundx{bm}']=decide(llrC,primary,50,bm)
    nf=1644; mf=M[:,:nf].mean(1); sf=M[:,:nf].std(1,ddof=1); z=(mf-0.5)/(sf/math.sqrt(nf))
    out['D_fixedn_two_sided']=(np.where(z>1.959964,1,np.where(z<-1.959964,-1,0)),np.full(len(M),nf))
    out['D_fixedn_one_sided']=(np.where(z>1.644854,1,0),np.full(len(M),nf))
    out['_varM']=M[:,:primary].var(1,ddof=1); out['_meanM']=M[:,:primary].mean(1)
    return out

def summarize(dec,stop):
    n=len(dec)
    def ci(k):
        p=k/n; se=math.sqrt(p*(1-p)/n); return round(p,4),[round(max(0,p-1.96*se),4),round(min(1,p+1.96*se),4)]
    p1,c1=ci(int((dec==1).sum())); p0,c0=ci(int((dec==-1).sum())); pi,cii=ci(int((dec==0).sum()))
    return dict(reps=n,p_accept_H1=p1,ci_H1=c1,p_accept_H0=p0,ci_H0=c0,p_inconclusive=pi,ci_inc=cii,
        asn_mean=round(float(stop.mean()),1),asn_median=float(np.median(stop)),
        stop_q10=float(np.quantile(stop,.1)),stop_q90=float(np.quantile(stop,.9)))

def run(name,elo,seed,cap=2000,**kw):
    rng=np.random.default_rng(seed); agg={}; varM=[]; meanM=[]
    for _ in range(REPS//CHUNK):
        res=eval_all(*gen_increments(rng,CHUNK,cap,elo,**kw),cap)
        varM.append(res.pop('_varM')); meanM.append(res.pop('_meanM'))
        for k,v in res.items(): agg.setdefault(k,[]).append(v)
    out=dict(seed=seed,true_elo=elo,cap_generated=cap,params=kw,
        empirical_var_pair_mean_M=round(float(np.concatenate(varM).mean()),5),
        empirical_mean_M=round(float(np.concatenate(meanM).mean()),5),methods={})
    for k,v in agg.items():
        out['methods'][k]=summarize(np.concatenate([a for a,_ in v]),np.concatenate([b for _,b in v]))
    print(name,elo,{k:(v['p_accept_H1'],v['p_accept_H0'],v['asn_mean']) for k,v in out['methods'].items()
          if 'cap' not in k and 'bound' not in k},flush=True)
    return out

def main():
    R=dict(params=dict(reps=REPS,cap_pairs_primary=2000,bound=BOUND,mu1=MU1,delta=DELTA,
        numpy=np.__version__),scenarios={})
    seed=20261300
    def add(name,elo,cap=2000,**kw):
        nonlocal seed; seed+=1; R['scenarios'].setdefault(name,{})[f'elo{elo}']=run(name,elo,seed,cap,**kw)
    for elo in (0,7.5,15,20,25): add('main_d22_rho0',elo,cap=3500 if elo in (0,15) else 2000)
    for d in (0.10,0.40):
        for elo in (0,15): add(f'draw_d{int(d*100)}',elo,d=d)
    for rho in (-0.3,0.3):
        for elo in (0,15): add(f'rho_{rho:+.1f}',elo,cap=3500,rho=rho)
    for elo in (0,15):
        add('cluster_grouped_fam10_sd50',elo,cluster_sd=50)
        add('heterogeneity_diff_sd50',elo,diff_sd=50)
    here=os.path.dirname(os.path.abspath(__file__))
    json.dump(R,open(os.path.join(here,'methods_results.json'),'w'),indent=1)
    print('written')

if __name__=='__main__': main()
