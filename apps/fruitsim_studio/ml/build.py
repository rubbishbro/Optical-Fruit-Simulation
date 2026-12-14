"""Read and validate a Fruitsim v3 experiment. No fitting in the UI."""
import hashlib,json,statistics,math,sys
from pathlib import Path
root=Path(__file__).resolve().parent
source=Path(sys.argv[1]) if len(sys.argv)>1 else root/'experiment.json'
exp=json.loads(source.read_bytes())
if not (exp['schema_version']==3):
    raise ValueError("Expected a v3 experiment")
original,preprocess,features,selection=exp['stage_runs'][:4]
spec=original['output']
def arr(obj,k): return obj[k]['__ndarray__']
data=preprocess['intermediate_states'][0]['arrays']
x=arr(data,'raw')
wave=arr(spec,'wavelengths')
ids=spec['sample_ids']
mu=arr(data,'sample_mean')
sd=arr(data,'sample_std')
z=arr(data,'normalized')
conf=exp['configuration_snapshot']
fit=conf['fit_indices']
val=conf['validation_indices']
if not (len(x)==len(ids)==120 and len(wave)==51 and wave==list(range(500,1001,10))):
    raise ValueError("This lesson needs 120 samples on the 500–1000 nm grid at 10 nm spacing")
if not (len(fit)==80 and len(val)==40 and not set(fit)&set(val)):
    raise ValueError("Invalid 80/40 split")
if not (x==arr(spec,'X') and z==arr(preprocess['output'],'X')):
    raise ValueError("Stored stage matrices disagree")
if not (spec['metadata']['target_name']=='synthetic_ssc_proxy'):
    raise ValueError("Expected a synthetic SSC proxy")
for i,row in enumerate(x):
    if not (len(row)==len(z[i])==51):
        raise ValueError("Inconsistent wavelength columns")
    if not (math.isclose(statistics.mean(row),mu[i],abs_tol=1e-13)):
        raise ValueError("SNV mean mismatch")
    if not (math.isclose(statistics.pstdev(row),sd[i],abs_tol=1e-13) and sd[i]>0):
        raise ValueError("Invalid SNV standard deviation")
    if not (all(abs((v-mu[i])/sd[i]-out)<1e-12 for v,out in zip(row,z[i]))):
        raise ValueError("SNV transform mismatch")
params=features['parameters'][0]['resolved_parameters']
if not (params['cv_scope']=='current' and params['decay']==0.72 and params['min_features']==8):
    raise ValueError("Unsupported CARS settings")
steps=[]
current=list(range(len(wave)))
for state in features['intermediate_states']:
    a=state['arrays']
    if not (current==arr(a,'current_indices')):
        raise ValueError("CARS round does not follow the prior subset")
    beta=arr(a,'coefficients')
    coef=dict(zip(current,beta))
    ranking=sorted(current,key=lambda k:-coef[k])
    keep=arr(a,'retained_indices')
    if not (sorted(ranking[:max(8,math.ceil(.72*len(current)))])==keep):
        raise ValueError("Kept variables disagree with coefficient rank")
    rows=state['values']['ranking_fit_indices']
    if not (len(rows)==64 and set(rows)<=set(fit)):
        raise ValueError("CARS sampling includes invalid rows")
    steps.append(dict(current=current,keep=keep,coeff=coef,rank=ranking,error=state['values']['rmsecv'],rows=rows))
    current=keep
best=min(range(len(steps)),key=lambda n:(steps[n]['error'],-n))
chosen=arr(selection['intermediate_states'][0]['arrays'],'selected_indices')
if not (chosen==steps[best]['current'] and best==4 and len(steps)==6):
    raise ValueError("Best CARS round or subset mismatch")
reference=json.loads((root/'cars_current.json').read_bytes())
if not (reference['selected_indices']==chosen and reference['validation_indices']==val):
    raise ValueError("Reference selected columns or holdout rows differ")
if not (all(math.isclose(r,s['error'],abs_tol=1e-12) for r,s in zip(reference['rmsecv_progression'],steps))):
    raise ValueError("CARS RMSECV history mismatch")
payload=dict(ids=ids,x=x,z=z,mu=mu,sd=sd,wave=wave,fit=fit,val=val,steps=steps,best=best,chosen=chosen,
    seed=exp['random_seed'],experiment=exp['experiment_id'],sha=hashlib.sha256(source.read_bytes()).hexdigest())
audit=json.loads((root/'folds.json').read_bytes())
if not (payload['sha']==audit['sha'] and len(audit['runs'])==len(steps)):
    raise ValueError("Fold record does not match this experiment")
for step,folds in zip(steps,audit['runs']):
    if not (len(folds)==4 and sum(f['count'] for f in folds)==len(fit)):
        raise ValueError("Incomplete fold coverage")
    if not (abs(math.sqrt(sum(f['sse'] for f in folds)/len(fit))-step['error'])<1e-12):
        raise ValueError("Aggregated out-of-fold error mismatch")
    step['folds']=folds
