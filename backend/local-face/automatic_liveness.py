"""Automatic local screening of a short camera clip. Never an attendance proof."""
import sys,json,base64,hashlib,tempfile,os,time
from pathlib import Path
import cv2,numpy as np
from match import ROOT,models,extract
from liveness import load_pad,pad_scores,blink_landmarker

TMP=ROOT.parent/'private'/'liveness-temp'

def temporal_signals(eyes,offsets):
    # Supporting observations only, not proof of sensor authenticity or liveness.
    opened=False;closed=False;blink=False
    for pair in eyes:
        if pair is None:opened=False;closed=False;continue
        if max(pair)<=0.35:
            if opened and closed:blink=True
            opened=True;closed=False
        elif opened and min(pair)>=0.55:closed=True
    pose_motion=len(offsets)>=12 and float(np.percentile(offsets,90)-np.percentile(offsets,10))>=0.045
    return {'blinkObserved':blink,'naturalMotionObserved':bool(pose_motion),'motionEvidenceObserved':blink or bool(pose_motion)}

def assessment(face_matched,pad_passed,motion):
    if not face_matched:return 'not_matched'
    if not pad_passed:return 'screening_not_confirmed'
    return 'screening_observed' if motion else 'inconclusive'

def clip_metadata(fps,count,width,height):
    if not all(np.isfinite(v) for v in [fps,count,width,height]) or not 5<=fps<=60 or not 20<=count<=650 or not 320<=min(width,height) or max(width,height)>1280 or width*height>1500000 or not 4<=count/fps<=12:
        raise ValueError('Use a fresh short camera scan, with your whole face visible.')

def frame_feature(image,detector,recognizer):
    h,w=image.shape[:2];detector.setInputSize((w,h));_,faces=detector.detect(image)
    if faces is not None and len(faces)>1:raise ValueError('Keep only your own face in the camera frame.')
    if faces is None:return None
    face=faces[0];x,y,fw,fh=face[:4]
    if min(fw,fh)<80 or x<0 or y<0 or x+fw>w or y+fh>h:return None
    gray=cv2.cvtColor(image[int(y):int(y+fh),int(x):int(x+fw)],cv2.COLOR_BGR2GRAY)
    if not 35<=float(gray.mean())<=225 or cv2.Laplacian(gray,cv2.CV_64F).var()<35:return None
    feature=recognizer.feature(recognizer.alignCrop(image,face))
    return face,feature

def eye_measurements(image,landmarker,timestamp):
    import mediapipe as mp
    result=landmarker.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB,data=cv2.cvtColor(image,cv2.COLOR_BGR2RGB)),timestamp)
    if len(result.face_blendshapes)!=1:return None
    values={c.category_name:float(c.score) for c in result.face_blendshapes[0]}
    pair=[values.get('eyeBlinkLeft'),values.get('eyeBlinkRight')]
    if any(v is None or not np.isfinite(v) or not 0<=v<=1 for v in pair):return None
    return pair

def analyze_file(filename,reference,include_review=False):
    detector,recognizer=models();nets=load_pad();ref=extract(reference,detector,recognizer,'Reference')
    cap=cv2.VideoCapture(str(filename))
    try:
        if not cap.isOpened():raise ValueError('The camera scan could not be read. Try a new scan.')
        cap.set(cv2.CAP_PROP_ORIENTATION_AUTO,1)
        fps=float(cap.get(cv2.CAP_PROP_FPS));count=float(cap.get(cv2.CAP_PROP_FRAME_COUNT));width=float(cap.get(cv2.CAP_PROP_FRAME_WIDTH));height=float(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        clip_metadata(fps,count,width,height)
        stride=max(1,round(fps/8));sampled=0;good=0;decoded=0;matches=[];scores=[];eyes=[];offsets=[];buckets=set();best_image=None;best_quality=-1
        with blink_landmarker(video=True) as landmarker:
            while True:
                ok,image=cap.read()
                if not ok:break
                decoded+=1
                if decoded>650:raise ValueError('The camera clip is longer than the scan window.')
                h,w=image.shape[:2]
                if min(h,w)<320 or max(h,w)>1280 or h*w>1500000:raise ValueError('Unsupported camera scan dimensions.')
                if (decoded-1)%stride:continue
                sampled+=1
                if sampled>100:raise ValueError('Unsupported camera scan length.')
                scale=min(1,960/max(h,w))
                if scale<1:image=cv2.resize(image,None,fx=scale,fy=scale)
                timestamp=round((decoded-1)*1000/fps)
                eyes.append(eye_measurements(image,landmarker,timestamp))
                features=frame_feature(image,detector,recognizer)
                if features is None:continue
                face,feature=features;good+=1;buckets.add(timestamp//1000)
                score=float(recognizer.match(ref,feature,cv2.FaceRecognizerSF_FR_COSINE))
                if not np.isfinite(score):raise RuntimeError('Invalid face result')
                matches.append(score>=0.45);scores.append(pad_scores(image,face,nets))
                if include_review and (eyes[-1] is None or max(eyes[-1])<0.5):
                    x,y,fw,fh=[int(v) for v in face[:4]]
                    quality=float(cv2.Laplacian(cv2.cvtColor(image[y:y+fh,x:x+fw],cv2.COLOR_BGR2GRAY),cv2.CV_64F).var())
                    if quality>best_quality:best_quality=quality;best_image=image.copy()
                eye_distance=abs(face[6]-face[4])
                if eye_distance>=25:offsets.append(float((face[8]-(face[4]+face[6])/2)/eye_distance))
        if not 4<=decoded/fps<=12 or abs(decoded-count)>max(3,count*0.05):raise ValueError('The camera clip was interrupted. Please scan again.')
        if sampled<20 or good<max(16,int(np.ceil(sampled*0.8))) or len(buckets)<4:
            raise ValueError('A clear face was not visible long enough. Use even lighting and try again.')
        face_pass=all(matches);pad_pass=all(min(s)>=0.70 and sum(s)/2>=0.90 for s in scores)
        signals=temporal_signals(eyes,offsets);status=assessment(face_pass,pad_pass,signals['motionEvidenceObserved'])
        messages={
          'not_matched':'The scan did not consistently match your enrolled reference. Ask HR to review enrollment if this continues.',
          'screening_not_confirmed':'The local anti-spoof screening was not conclusive. Try even lighting and keep your whole face visible.',
          'inconclusive':'Your reference matched, but this scan did not provide enough natural activity to draw a liveness conclusion. No requested movements are required.',
          'screening_observed':'Your reference matched and supporting screening signals were observed. This is a pilot result, not attendance authorization.',
        }
        result={'faceMatched':face_pass,'antiSpoofPassed':pad_pass,'passiveChecksPassed':face_pass and pad_pass,
                **signals,'assessment':status,'pilotChecksPassed':status=='screening_observed',
                'sampledFrames':sampled,'usableFrames':good,'durationSeconds':round(decoded/fps,2),
                'diagnosticOnly':True,'livenessPassed':False,'attendanceRecorded':False,'message':messages[status]}
        if include_review:
            if best_image is None:raise ValueError('A clear review image could not be captured. Scan again.')
            ok,jpeg=cv2.imencode('.jpg',best_image,[cv2.IMWRITE_JPEG_QUALITY,85])
            if not ok or len(jpeg)>1024*1024:raise ValueError('A clear review image could not be captured. Scan again.')
            result['reviewImageBase64']=base64.b64encode(jpeg).decode()
        return result
    finally:cap.release()

def verify(payload):
    data=base64.b64decode(payload['video'],validate=True)
    if not 1024<=len(data)<=12*1024*1024:raise ValueError('Use a short camera scan under 12 MB.')
    TMP.mkdir(parents=True,exist_ok=True)
    # Crash leftovers are private and removed on later scans. Never traverse other dirs.
    for item in TMP.glob('scan-*.mp4'):
        try:
            if not item.is_symlink() and item.resolve().parent==TMP.resolve() and time.time()-item.stat().st_mtime>600:item.unlink()
        except OSError:pass
    filename=None
    try:
        with tempfile.NamedTemporaryFile(prefix='scan-',suffix='.mp4',dir=TMP,delete=False) as file:
            filename=Path(file.name);file.write(data)
        return analyze_file(filename,payload['reference'],payload.get('includeReview') is True)
    finally:
        if filename is not None:
            try:filename.unlink(missing_ok=True)
            except OSError:sys.stderr.write('Private scan cleanup deferred.\n')

if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(25*1024*1024+1)
        if len(raw)>25*1024*1024:raise ValueError('Camera scan is too large.')
        print(json.dumps(verify(json.loads(raw))))
    except ValueError as e:print(json.dumps({'error':str(e),'code':'CAPTURE_QUALITY'}))
    except Exception:print(json.dumps({'error':'Automatic local screening is unavailable. Try again later.','code':'UNAVAILABLE'}))
