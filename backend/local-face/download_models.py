"""Download public OpenCV weights only. Never sends employee images externally."""
import hashlib,json,urllib.request
from pathlib import Path
root=Path(__file__).resolve().parent
commit=json.loads((root/'opencv-source.json').read_text())['commit']
model_root=root.parent/'private'/'face-runtime'/'models';model_root.mkdir(parents=True,exist_ok=True)
models=[('face_detection_yunet','face_detection_yunet_2023mar.onnx'),('face_recognition_sface','face_recognition_sface_2021dec.onnx')]
manifest={'commit':commit,'models':[]}
for folder,name in models:
    rel=f'models/{folder}/{name}'
    pointer=urllib.request.urlopen(f'https://raw.githubusercontent.com/opencv/opencv_zoo/{commit}/{rel}',timeout=30).read().decode()
    digest=next(l.split('sha256:')[1] for l in pointer.splitlines() if l.startswith('oid sha256:'))
    size=int(next(l.split()[1] for l in pointer.splitlines() if l.startswith('size ')))
    target=model_root/name
    if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest()!=digest:
        data=urllib.request.urlopen(f'https://media.githubusercontent.com/media/opencv/opencv_zoo/{commit}/{rel}',timeout=120).read()
        if len(data)!=size or hashlib.sha256(data).hexdigest()!=digest: raise RuntimeError('Model integrity check failed')
        target.write_bytes(data)
    license_data=urllib.request.urlopen(f'https://raw.githubusercontent.com/opencv/opencv_zoo/{commit}/models/{folder}/LICENSE',timeout=30).read()
    (root/f'{folder}.LICENSE').write_bytes(license_data)
    manifest['models'].append({'file':name,'sha256':digest,'bytes':size,'source':f'https://github.com/opencv/opencv_zoo/blob/{commit}/{rel}'})
    print(name,'verified',size)
(root/'model-manifest.json').write_text(json.dumps(manifest,indent=2))
