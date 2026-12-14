"""Run two additional paired seeds and include the original pair."""
import csv,json,sys
from pathlib import Path
from fruitsim_pipeline.physical_run import PhysicalRunConfig,generate_physical_run
from fruitsim_pipeline.ring_trial import ring_trial
from fruitsim_pipeline.contracts import validate_run_directory
binary=Path(sys.argv[1] if len(sys.argv)>1 else '../../build/apps/fruitsim_cli/fruitsim_cli')
root=Path('runs')
pairs=[('traced-05','trial-08')]
for seed in (20260820,20260821):
    a,b=f'control-{seed}',f'child-{seed}'
    if not (root/a).exists():
        generate_physical_run(root,a,PhysicalRunConfig(binary,Path('cap4.json'),photons=20000,seed=seed,threads=2))
    if not (root/b).exists():
        ring_trial(root,a,b,8,binary,execute=True)
    pairs.append((a,b))
def read(run):
    base=root/run
    validate_run_directory(base)
    cfg=json.loads((base/'simulation/cpp/effective_config.json').read_text())
    with (base/'simulation/cpp/instrument.csv').open() as stream:
        return cfg,{float(q['wavelength_nm']):q for q in csv.DictReader(stream)}
with open('seed-pairs.csv','w') as stream:
    out=csv.writer(stream)
    out.writerow(['seed','nm','R_5','R_8','mean_depth_mm_5','mean_depth_mm_8','count_5','count_8'])
    for a,b in pairs:
        cfg,x=read(a)
        changed,y=read(b)
        if changed['source']['ring_radius_mm']!=8 or cfg['source']['ring_radius_mm']!=5:raise ValueError('radius')
        changed['source']['ring_radius_mm']=5
        if cfg!=changed or set(x)!=set(y):raise ValueError('configuration drift')
        for nm in x:
            row=[cfg['session']['seed'],nm]+[q[nm][f] for f in ['detected_reflectance','detected_penetration_mean_mm','detected_photon_count'] for q in [x,y]]
            out.writerow(row)
            if nm==900:print(row)
