"""Opt-in inference smoke checks using public OpenCV sample images, never employee records."""
import base64,json,urllib.request
import cv2,numpy as np
import match

def get(name):
    data=urllib.request.urlopen('https://raw.githubusercontent.com/opencv/opencv/master/samples/data/'+name,timeout=30).read()
    return cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR)
def encoded(image): return base64.b64encode(cv2.imencode('.jpg',image)[1]).decode()
a=get('lena.jpg');b=get('messi5.jpg')
detector,recognizer=match.models();h,w=b.shape[:2];detector.setInputSize((w,h));_,faces=detector.detect(b)
assert faces is not None
x,y,fw,fh=max(faces,key=lambda f:f[2]*f[3])[:4]
x0=max(0,int(x-fw));y0=max(0,int(y-fh));x1=min(w,int(x+2*fw));y1=min(h,int(y+2*fh))
b=cv2.resize(b[y0:y1,x0:x1],(512,512),interpolation=cv2.INTER_NEAREST)
assert match.compare({'reference':encoded(a),'probe':encoded(a)})['faceMatched'] is True
print('PASS same public sample matches')
assert match.compare({'reference':encoded(a),'probe':encoded(b)})['faceMatched'] is False
print('PASS different public samples do not match')
for name,img in [('blank',np.full((512,512,3),128,dtype=np.uint8)),('multiple faces',np.concatenate((a,a),axis=1))]:
    try: match.compare({'reference':encoded(a),'probe':encoded(img)})
    except ValueError: print('PASS rejects',name)
    else: raise AssertionError('Unexpected match result for '+name)
result=match.compare({'reference':encoded(a),'probe':encoded(a)})
assert result['livenessPassed'] is False and result['attendanceRecorded'] is False
print('PASS photo replay never grants liveness or attendance')

