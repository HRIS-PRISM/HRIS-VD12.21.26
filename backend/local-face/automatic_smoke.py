"""Opt-in public still-as-video fixture. It must never become a liveness approval."""
import urllib.request,base64,cv2,numpy as np,json,tempfile
from pathlib import Path
from automatic_liveness import verify,TMP
raw=urllib.request.urlopen('https://raw.githubusercontent.com/opencv/opencv/master/samples/data/lena.jpg',timeout=30).read()
image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
with tempfile.TemporaryDirectory() as directory:
 file=Path(directory)/'public-still-fixture.mp4'
 writer=cv2.VideoWriter(str(file),cv2.VideoWriter_fourcc(*'mp4v'),30,(512,512))
 assert writer.isOpened()
 for _ in range(240):writer.write(image)
 writer.release()
 before=set(TMP.glob('scan-*.mp4')) if TMP.exists() else set()
 result=verify({'includeReview':True,'reference':base64.b64encode(raw).decode(),'video':base64.b64encode(file.read_bytes()).decode()})
 assert result['faceMatched'] is True,result
 assert result['motionEvidenceObserved'] is False,result
 assert result['assessment']=='inconclusive',result
 assert result['pilotChecksPassed'] is False and result['livenessPassed'] is False and result['attendanceRecorded'] is False
 assert set(TMP.glob('scan-*.mp4'))==before
 print('PASS automatic video inference: still matches reference but cannot establish liveness; private temporary clip deleted')
 review=base64.b64decode(result.pop('reviewImageBase64'),validate=True)
 assert cv2.imdecode(np.frombuffer(review,np.uint8),cv2.IMREAD_COLOR).shape[:2]==(512,512)
 print('PASS captured review JPEG is valid and does not bypass inconclusive screening')

 import subprocess
 script="""const assert=require('node:assert/strict');const {runLocalWorker}=require('./services/localFaceMatching');const payload=JSON.parse(require('node:fs').readFileSync(0,'utf8'));runLocalWorker('automatic_liveness.py',payload).then(result=>{assert.equal(result.assessment,'inconclusive');assert.equal(result.motionEvidenceObserved,false);assert.equal(result.livenessPassed,false);assert.equal(result.attendanceRecorded,false);console.log('PASS full Node/Python automatic video pipeline');}).catch(error=>{console.error(error.message);process.exitCode=1;});"""
 pipeline=subprocess.run(['node','-e',script],input=json.dumps({'reference':base64.b64encode(raw).decode(),'video':base64.b64encode(file.read_bytes()).decode()}),capture_output=True,text=True,cwd=Path(__file__).resolve().parent.parent,timeout=30)
 assert pipeline.returncode==0,pipeline.stderr
 print(pipeline.stdout.strip())
