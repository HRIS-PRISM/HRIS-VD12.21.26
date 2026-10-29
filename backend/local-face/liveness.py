"""Experimental local presentation-attack + movement check; never an attendance proof."""
import sys,json,base64,hashlib
import cv2,numpy as np
from match import ROOT,MODELS,models,extract
from vendor.minivision.generate_patches import CropImage

def load_pad():
    manifest=json.loads((ROOT/'antispoof-models.json').read_text());nets=[]
    for item in manifest['models']:
        file=MODELS/item['file']
        if hashlib.sha256(file.read_bytes()).hexdigest()!=item['sha256']:raise RuntimeError('Model integrity check failed')
        nets.append((cv2.dnn.readNetFromONNX(str(file)),item['scale']))
    if len(nets)!=2:raise RuntimeError('Two anti-spoof models required')
    return nets

def pad_scores(image,face,nets):
    bbox=[int(v) for v in face[:4]];cropper=CropImage();scores=[]
    for net,scale in nets:
        patch=cropper.crop(image,bbox,scale,80,80)
        # Upstream numpy ToTensor uses BGR float values 0..255, not /255.
        net.setInput(cv2.dnn.blobFromImage(patch,scalefactor=1.0,size=(80,80),swapRB=False))
        logits=net.forward().reshape(-1).astype(np.float64)
        if logits.shape!=(3,) or not np.all(np.isfinite(logits)):raise RuntimeError('Invalid anti-spoof output')
        probabilities=np.exp(logits-logits.max());probabilities/=probabilities.sum()
        scores.append(float(probabilities[1])) # Upstream class 1 is live.
    return scores

def frame_plan(steps):
    if len(steps)!=3 or sorted(steps)!=['blink','turn_left','turn_right']:
        raise ValueError('Use the three prompts issued by the server.')
    plan=['neutral']
    for step in steps:
        plan.extend(['blink_closed','blink_open'] if step=='blink' else [step])
    return plan

def movement(plan,offsets,areas):
    if len(plan)!=5 or len(offsets)!=5 or len(areas)!=5:raise ValueError('Complete all three prompts.')
    baseline=offsets[0]
    for step,offset in zip(plan,offsets):
        delta=offset-baseline
        if step=='turn_left' and delta<0.12:return False
        if step=='turn_right' and delta> -0.12:return False
        if step in ['blink_closed','blink_open'] and abs(delta)>0.20:return False
        if step not in ['neutral','turn_left','turn_right','blink_closed','blink_open']:raise ValueError('Invalid server challenge.')
    return True

def blink_transition(plan,eye_scores):
    # Verify both eyes close and then reopen; an arbitrary frame is not a blink.
    if len(plan)!=5 or len(eye_scores)!=5:return False
    baseline=eye_scores[0]
    if baseline is None or max(baseline)>0.45:return False
    closed=[eye_scores[i] for i,step in enumerate(plan) if step=='blink_closed']
    opened=[eye_scores[i] for i,step in enumerate(plan) if step=='blink_open']
    if len(closed)!=1 or len(opened)!=1 or any(s is None for s in closed+opened):return False
    return all(all(score>=max(0.55,baseline[eye]+0.30) for eye,score in enumerate(pair)) for pair in closed) and all(score<=min(0.45,baseline[eye]+0.20) for eye,score in enumerate(opened[0]))

def blink_landmarker(video=False):
    import mediapipe as mp
    manifest=json.loads((ROOT/'blink-model.json').read_text());file=MODELS/manifest['file']
    if hashlib.sha256(file.read_bytes()).hexdigest()!=manifest['sha256']:raise RuntimeError('Blink model integrity check failed')
    return mp.tasks.vision.FaceLandmarker.create_from_options(mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(file)),
        running_mode=mp.tasks.vision.RunningMode.VIDEO if video else mp.tasks.vision.RunningMode.IMAGE,num_faces=1,output_face_blendshapes=True))

def eye_scores_for(image,landmarker):
    import mediapipe as mp
    result=landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(image,cv2.COLOR_BGR2RGB)))
    if len(result.face_blendshapes)!=1:raise ValueError('Keep your face clear so both eyes can be checked.')
    values={c.category_name:float(c.score) for c in result.face_blendshapes[0]}
    pair=[values.get('eyeBlinkLeft'),values.get('eyeBlinkRight')]
    if any(v is None or not np.isfinite(v) or v<0 or v>1 for v in pair):raise RuntimeError('Invalid eye landmark result')
    return pair

def verify(payload):
    frames=payload['frames'];plan=frame_plan(payload['steps'])
    if len(frames)!=5:raise ValueError('A complete three-step camera sequence is required.')
    hashes=[hashlib.sha256(base64.b64decode(f,validate=True)).hexdigest() for f in frames]
    if len(set(hashes))!=5:raise ValueError('Repeated identical frames are not accepted. Capture a new sequence.')
    detector,recognizer=models();nets=load_pad();ref=extract(payload['reference'],detector,recognizer,'Reference')
    offsets=[];areas=[];scores=[];matches=[];images=[]
    for number,encoded in enumerate(frames):
        feature=extract(encoded,detector,recognizer,f'Frame {number+1}')
        score=float(recognizer.match(ref,feature,cv2.FaceRecognizerSF_FR_COSINE))
        if not np.isfinite(score):raise RuntimeError('Invalid face result')
        matches.append(score>=0.45)
        image=cv2.imdecode(np.frombuffer(base64.b64decode(encoded,validate=True),np.uint8),cv2.IMREAD_COLOR)
        h,w=image.shape[:2];scale=min(1,960/max(h,w))
        if scale<1:image=cv2.resize(image,None,fx=scale,fy=scale)
        h,w=image.shape[:2];detector.setInputSize((w,h));_,faces=detector.detect(image)
        if faces is None or len(faces)!=1:raise ValueError('Keep exactly one face visible throughout the capture.')
        face=faces[0];eyes=(face[4]+face[6])/2;eye_distance=abs(face[6]-face[4])
        if eye_distance<25:raise ValueError('Move closer and look toward the camera.')
        offsets.append(float((face[8]-eyes)/eye_distance));areas.append(float(face[2]*face[3]/(w*h)))
        scores.append(pad_scores(image,face,nets));images.append(image)
    with blink_landmarker() as landmarker:
        eyes=[eye_scores_for(image,landmarker) if step in ['neutral','blink_closed','blink_open'] else None for step,image in zip(plan,images)]
    blink_pass=blink_transition(plan,eyes)
    face_pass=all(matches);motion_pass=movement(plan,offsets,areas) and blink_pass
    # Conservative provisional gates, not locally calibrated or certified.
    pad_pass=all(min(s)>=0.70 and sum(s)/2>=0.90 for s in scores)
    return {'faceMatched':face_pass,'challengePassed':motion_pass,'blinkPassed':blink_pass,'antiSpoofPassed':pad_pass,
            'pilotChecksPassed':face_pass and motion_pass and pad_pass,'diagnosticOnly':True,
            'livenessPassed':False,'attendanceRecorded':False,'minimumLiveScore':round(min(sum(s)/2 for s in scores),4),
            'message':'Experimental checks only. This result does not authorize attendance.'}

if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(25*1024*1024+1)
        if len(raw)>25*1024*1024:raise ValueError('Sequence is too large.')
        print(json.dumps(verify(json.loads(raw))))
    except ValueError as e:print(json.dumps({'error':str(e),'code':'CAPTURE_QUALITY'}))
    except Exception:print(json.dumps({'error':'Local liveness testing is unavailable. Contact the administrator.','code':'UNAVAILABLE'}))
