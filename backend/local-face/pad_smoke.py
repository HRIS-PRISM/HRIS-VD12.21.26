"""Public upstream fixtures only. Not a phone attack benchmark."""
import json,urllib.request,base64
import cv2,numpy as np
from match import models
from liveness import load_pad,pad_scores,verify
ROOT=__import__('pathlib').Path(__file__).resolve().parent
commit=json.loads((ROOT/'antispoof-source.json').read_text())['commit']
nets=load_pad();detector,_=models()
for name,expected in [('image_F1.jpg',False),('image_F2.jpg',False),('image_T1.jpg',True)]:
 raw=urllib.request.urlopen(f'https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/{commit}/images/sample/{name}',timeout=30).read()
 image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR);h,w=image.shape[:2];detector.setInputSize((w,h));_,faces=detector.detect(image)
 assert faces is not None and len(faces)==1
 scores=pad_scores(image,faces[0],nets);passed=min(scores)>=.7 and sum(scores)/2>=.9
 assert passed==expected,(name,scores)
 print('PASS upstream fixture',name,'expected',expected)
raw=urllib.request.urlopen('https://raw.githubusercontent.com/opencv/opencv/master/samples/data/lena.jpg',timeout=30).read()
image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR);frames=[]
for i in range(5):
 frame=image.copy();frame[:16,:16]=i*30
 frames.append(base64.b64encode(cv2.imencode('.jpg',frame)[1]).decode())
result=verify({'reference':base64.b64encode(raw).decode(),'frames':frames,'steps':['turn_left','turn_right','blink']})
assert result['faceMatched'] is True and result['challengePassed'] is False and result['pilotChecksPassed'] is False
assert result['blinkPassed'] is False and result['livenessPassed'] is False and result['attendanceRecorded'] is False
print('PASS varied copies of a still photo do not satisfy the movement challenge or authorize attendance')
