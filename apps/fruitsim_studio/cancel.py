import signal,subprocess,sys,time,tempfile,json,shutil
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    shutil.copytree('runs/traced-05',root/'traced-05')
    p=subprocess.Popen([sys.executable,'-m','fruitsim_pipeline','ring-trial','--parent-id','traced-05','--run-id','interrupted','--radius-mm','6','--binary','../../build/apps/fruitsim_cli/fruitsim_cli','--output-root',tmp,'--execute'])
    path=root/'interrupted/status.json'
    for _ in range(500):
        if path.exists() and json.loads(path.read_text())['state']=='simulating':
            time.sleep(.3)
            p.send_signal(signal.SIGINT)
            break
        time.sleep(.02)
    if p.wait(timeout=15)!=130 or json.loads(path.read_text())['state']!='cancelled':
        raise RuntimeError('failed to cancel')
    print('PASS real SIGINT propagated and terminal status committed')
