"""Audit the six saved RMSECVs using actual out-of-fold predictions before export."""
import hashlib,json,sys
from pathlib import Path
import numpy as np
from sklearn.cross_decomposition import PLSRegression
from sklearn.model_selection import GroupKFold

root=Path(__file__).resolve().parent
source=Path(sys.argv[1]) if len(sys.argv)>1 else root/'experiment.json'
exp=json.loads(source.read_bytes())
def read(v):return np.asarray(v["__ndarray__"])
spec=exp["stage_runs"][0]["output"]
idx=exp["configuration_snapshot"]["fit_indices"]
groups=read(spec["metadata"]["groups"])[idx]
X=read(exp["stage_runs"][1]["output"]["X"])[idx]
y=read(spec["y"])[idx].ravel()
runs=[]
for s in exp["stage_runs"][2]["intermediate_states"]:
    A=X[:,read(s["arrays"]["current_indices"])]
    errors=[]
    for train,test in GroupKFold(min(len(np.unique(groups)),5)).split(A,y,groups):
        model=PLSRegression(n_components=5,scale=True,max_iter=1000).fit(A[train],y[train])
        residual=y[test]-model.predict(A[test]).ravel()
        errors.append(dict(group=str(groups[test[0]]),count=len(test),sse=float(residual@residual)))
    if not (sum(f['count'] for f in errors)==len(idx)):
        raise ValueError("Incomplete validation fold coverage")
    score=(sum(f['sse'] for f in errors)/len(idx))**.5
    if not (abs(score-s['values']['rmsecv'])<1e-12):
        raise ValueError("Stored RMSECV disagrees with refitted models")
    print(len(errors),A.shape[1],score)
    runs.append(errors)
(root/'folds.json').write_text(json.dumps(dict(sha=hashlib.sha256(source.read_bytes()).hexdigest(),runs=runs),indent=2))
