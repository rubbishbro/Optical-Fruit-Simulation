"""Recompute teaching traces off-line. The player consumes plain data only."""
import json, sys
from pathlib import Path
import numpy as np
from scipy.signal import savgol_coeffs

from sklearn.svm import SVR
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import r2_score
from sklearn.preprocessing import StandardScaler
from sklearn.cross_decomposition import PLSRegression
from sklearn.model_selection import GroupKFold
sys.path.insert(0,sys.argv[2] if len(sys.argv)>2 else str(Path(__file__).resolve().parents[3]/'python'))
from fruitsim_ml.chemometrics import project_pca, cars_steps
from fruitsim_ml.preprocessing import savgol_smooth,savgol_derivative

class SpectralOLS:
    """SNV creates a null direction along the all-ones vector. Drop that direction."""
    def fit(self,x,y):
        center=x.mean(axis=0)
        self.coef_,_,rank,_=np.linalg.lstsq(x-center,y-y.mean(),rcond=1e-10)
        if not (rank==x.shape[1]-1):
            raise ValueError("Unexpected rank after SNV")
        self.intercept_=y.mean()-center@self.coef_
        return self

    def predict(self,x):
        return x@self.coef_+self.intercept_

def numerical(v):
    if isinstance(v,np.ndarray): return v.tolist()
    return v.item()

def algorithms(d,exp):
    stages=exp['stage_runs']
    src=stages[0]['output']
    read=lambda a:np.asarray(a['__ndarray__'])
    X,Z,fit,valid,chosen=map(np.asarray,[d[k] for k in ('x','z','fit','val','chosen')])
    groups=read(src['metadata']['groups'])
    y=read(src['y']).ravel()
    if set(groups[fit]) & set(groups[valid]):
        raise ValueError("Calibration and holdout groups overlap")
    if not (np.array_equal(fit,np.arange(80)) and np.array_equal(valid,np.arange(80,120))):
        raise ValueError("This lesson expects the first 80 samples to be calibration rows")
    sg=savgol_smooth(X)
    diff=savgol_derivative(X)
    weights=np.array([[savgol_coeffs(9,2,deriv=m,pos=i,use='dot') for i in range(9)] for m in (0,1)])
    for j in range(51):
        start=max(0,min(j-4,42))
        for m,target in enumerate((sg,diff)):
            np.testing.assert_allclose(X[:,start:start+9]@weights[m,j-start],target[:,j],atol=1e-13)
    scaler=StandardScaler().fit(X[fit])
    pcs=project_pca(Z,fit,3,d['seed'])
    # PCA internally centers the fitted rows again, removing floating point roundoff.
    np.testing.assert_allclose(pcs.centered@pcs.loadings,pcs.scores,atol=1e-12)
    d.update(groups=groups,y=y,sg=sg,diff=diff,weights=weights,colMean=scaler.mean_,colSd=scaler.scale_,
        zMean=Z[fit].mean(0),load=pcs.loadings.T,pc=pcs.scores,var=pcs.variance)
    def model(key,a):
        if key=='mlr': return SpectralOLS()
        if key=='svr': return SVR(kernel='rbf',C=1,epsilon=.05,gamma='scale')
        if key=='rf': return RandomForestRegressor(n_estimators=150,max_depth=8,random_state=d['seed'],n_jobs=1)
        return PLSRegression(n_components=3 if key=='pca' else 5,scale=True,max_iter=1000)
    refits=[]
    def matrix(key,a):
        if key=='raw':return X
        if key=='sg':return sg
        if key=='pca':return project_pca(Z,a,3,d['seed']).scores
        if key=='pls':
            if len(a)==80:return Z[:,chosen]
            seq=list(cars_steps(Z[a],y[a],groups[a],iterations=6,min_features=8,decay=.72,pls_components=5,seed=d['seed']))
            best=min(seq,key=lambda e:e.rmsecv)
            refits.append(dict(train=a, columns=best.current, rmsecv=best.rmsecv))
            return Z[:,best.current]
        return Z
    flows={}
    for key,title in [('raw','原始 · PLS'),('sg','SG · PLS'),('snv','SNV · PLS'),('pca','SNV · PCA · PLS'),
                      ('pls','SNV · CARS · PLS'),('mlr','SNV · MLR'),('svr','SNV · SVR'),('rf','SNV · RF')]:
        scores=[]
        for train,test in GroupKFold(4).split(X[fit],y[fit],groups[fit]):
            a,b=fit[train],fit[test]
            if not set(a).isdisjoint(b) or not set(groups[a]).isdisjoint(groups[b]) or set(a)|set(b)!=set(fit):
                raise ValueError("Outer fold leakage")
            M=matrix(key,a)
            if key=='pls':
                refits[-1].update(test=b, batch=str(groups[b[0]]))
            pred=model(key,a).fit(M[a],y[a]).predict(M[b]).ravel()
            scores.append(float(np.mean((pred-y[b])**2)**.5))
        M=matrix(key,fit)
        reg=model(key,fit).fit(M[fit],y[fit])
        pred=reg.predict(M).ravel()
        e=pred[valid]-y[valid]
        metrics=dict(rmse=np.mean(e**2)**.5,mae=np.mean(abs(e)),bias=e.mean(),r2=r2_score(y[valid],pred[valid]))
        flows[key]=dict(title=title,pred=pred,scores=scores,cv=np.mean(scores),**metrics)
        print(key,np.mean(scores),metrics)
        if key=='pls':
            saved=stages[4]['intermediate_states'][0]['arrays']
            for k,v in metrics.items():
                if not (abs(stages[4]['output']['evaluation'][k]-v)<1e-10):
                    raise ValueError("PLS metrics do not reproduce the saved evaluation")
            scoresX=reg.transform(M)
            np.testing.assert_allclose(read(saved['predictions']).ravel(),pred,atol=1e-11)
            np.testing.assert_allclose(read(saved['scores']),scoresX,atol=1e-11)
            mean=M[fit].mean(0)
            sd=M[fit].std(0,ddof=1)
            A=(M-mean)/sd
            q=reg.y_loadings_.ravel()*y[fit].std(ddof=1)
            np.testing.assert_allclose(A@reg.x_rotations_,scoresX,atol=1e-12)
            np.testing.assert_allclose(scoresX@q+y[fit].mean(),pred,atol=1e-12)
            d['pls']=dict(mean=mean,sd=sd,rot=reg.x_rotations_.T,t=scoresX,q=q,base=y[fit].mean(),
                          originalCV=stages[4]['output']['evaluation']['cv_rmse'])
        elif key=='mlr':
            d[key]=dict(b=reg.intercept_,coef=reg.coef_)
            np.testing.assert_allclose(Z@reg.coef_+reg.intercept_,pred)
        elif key=='svr':
            d[key]=dict(b=reg.intercept_[0],coef=reg.dual_coef_[0],support=fit[reg.support_],gamma=reg._gamma)
            K=np.exp(-reg._gamma*((Z[:,None,:]-reg.support_vectors_[None,:,:])**2).sum(2))
            np.testing.assert_allclose(K@reg.dual_coef_[0]+reg.intercept_[0],pred)
        elif key=='rf':
            votes=np.stack([t.predict(M) for t in reg.estimators_],axis=1)
            np.testing.assert_allclose(votes.mean(1),pred)
            trees=[]
            for estimator in reg.estimators_:
                t=estimator.tree_
                trees.append(list(zip(t.feature,t.threshold,t.children_left,t.children_right,t.value.ravel())))
            d[key]=dict(trees=trees,votes=votes)
    d['flows']=flows
    d['refits']=refits

if __name__=='__main__':
    import build
    d=build.payload
    algorithms(d,build.exp)
    root=Path(__file__).resolve().parent
    baseline=json.loads((root.parent/'inputs/ml.json').read_text())
    if d['sha']!=baseline['sha'] or len(d['refits'])!=4:
        raise ValueError("v3 experiment or fold count mismatch")
    for key,flow in d['flows'].items():
        for name in ('scores','cv','pred','rmse','r2','bias','mae'):
            np.testing.assert_allclose(flow[name], baseline['flows'][key][name],atol=1e-11,rtol=1e-10)
    for k in ('x','z','chosen','wave','fit','val','y'):
        np.testing.assert_array_equal(d[k],baseline[k])
    print("PASS v3 replay: 8 pipelines, 32 outer-fold scores, 960 predictions, 4 independent CARS fits")
    print("CARS widths", [len(item['columns']) for item in d['refits']])
    (root/'refits.json').write_text(json.dumps(d['refits'],default=numerical,allow_nan=False))
