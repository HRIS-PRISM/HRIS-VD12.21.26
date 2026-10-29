"""Download pinned public anti-spoof weights; never upload any image."""
import json,urllib.request,hashlib
from pathlib import Path
root=Path(__file__).resolve().parent;manifest=json.loads((root/'antispoof-weights.json').read_text());target=root.parent/'private'/'face-runtime'/'models';target.mkdir(parents=True,exist_ok=True)
for item in manifest['weights']:
 url=f"https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/{manifest['commit']}/resources/anti_spoof_models/{item['file']}"
 data=urllib.request.urlopen(url,timeout=60).read()
 if len(data)!=item['bytes'] or hashlib.sha256(data).hexdigest()!=item['sha256']:raise RuntimeError('Anti-spoof source integrity check failed')
 (target/item['file']).write_bytes(data);print('Verified',item['file'])
