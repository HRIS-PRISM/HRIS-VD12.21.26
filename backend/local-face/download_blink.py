"""Download the pinned public blink landmark model; never upload photos."""
import json,hashlib,urllib.request
from pathlib import Path
root=Path(__file__).resolve().parent;manifest=json.loads((root/'blink-model.json').read_text());target=root.parent/'private'/'face-runtime'/'models'/manifest['file']
data=urllib.request.urlopen(manifest['source'],timeout=60).read()
if len(data)!=manifest['bytes'] or hashlib.sha256(data).hexdigest()!=manifest['sha256']:raise RuntimeError('Blink model integrity check failed')
target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data);print('Verified blink landmark model')
