"""One-shot, local-only diagnostic matching. No images/templates are persisted."""
import sys,json,base64,hashlib
from pathlib import Path
import cv2
import numpy as np
ROOT=Path(__file__).resolve().parent
MODELS=ROOT.parent/'private'/'face-runtime'/'models'

def models():
    manifest=json.loads((ROOT/'model-manifest.json').read_text())
    for item in manifest['models']:
        if hashlib.sha256((MODELS/item['file']).read_bytes()).hexdigest()!=item['sha256']:
            raise RuntimeError('Model integrity check failed')
    cv2.setNumThreads(2)
    detector=cv2.FaceDetectorYN.create(str(MODELS/'face_detection_yunet_2023mar.onnx'),'',(320,320),0.9,0.3,5000)
    recognizer=cv2.FaceRecognizerSF.create(str(MODELS/'face_recognition_sface_2021dec.onnx'),'')
    return detector,recognizer

def extract(encoded,detector,recognizer,label):
    data=base64.b64decode(encoded,validate=True)
    if len(data)>3*1024*1024: raise ValueError(f'{label}: image is too large.')
    image=cv2.imdecode(np.frombuffer(data,dtype=np.uint8),cv2.IMREAD_COLOR)
    if image is None: raise ValueError(f'{label}: a valid camera image is required.')
    h,w=image.shape[:2]
    if min(h,w)<320 or max(h,w)>1920 or h*w>4000000: raise ValueError(f'{label}: unsupported image dimensions.')
    scale=min(1,960/max(h,w))
    if scale<1: image=cv2.resize(image,None,fx=scale,fy=scale)
    h,w=image.shape[:2];detector.setInputSize((w,h));_,faces=detector.detect(image)
    if faces is None or len(faces)!=1: raise ValueError(f'{label}: exactly one clearly visible face is required.')
    face=faces[0];x,y,fw,fh=face[:4]
    if min(fw,fh)<80 or x<0 or y<0 or x+fw>w or y+fh>h:
        raise ValueError(f'{label}: move closer and keep your whole face inside the frame.')
    crop=image[int(y):int(y+fh),int(x):int(x+fw)]
    gray=cv2.cvtColor(crop,cv2.COLOR_BGR2GRAY)
    if float(gray.mean())<35 or float(gray.mean())>225 or cv2.Laplacian(gray,cv2.CV_64F).var()<35:
        raise ValueError(f'{label}: use even lighting and hold the camera steady.')
    return recognizer.feature(recognizer.alignCrop(image,face))

def compare(payload):
    detector,recognizer=models()
    reference=extract(payload['reference'],detector,recognizer,'Reference')
    probe=extract(payload['probe'],detector,recognizer,'Capture')
    score=float(recognizer.match(reference,probe,cv2.FaceRecognizerSF_FR_COSINE))
    if not np.isfinite(score): raise RuntimeError('Invalid model result')
    # Provisional diagnostic threshold, pending a local genuine/impostor evaluation.
    return {'faceMatched':score>=0.45,'cosineSimilarity':round(score,5),'threshold':0.45,'model':'OpenCV SFace / YuNet','diagnosticOnly':True,'livenessPassed':False,'attendanceRecorded':False}

if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(9*1024*1024+1)
        if len(raw)>9*1024*1024: raise ValueError('Image request is too large.')
        print(json.dumps(compare(json.loads(raw))))
    except ValueError as e: print(json.dumps({'error':str(e),'code':'CAPTURE_QUALITY'}))
    except Exception: print(json.dumps({'error':'Local matching is unavailable. Contact the administrator.','code':'UNAVAILABLE'}))
