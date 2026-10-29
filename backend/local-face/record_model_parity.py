import json,hashlib,numpy as np,torch
from pathlib import Path
from vendor.minivision.MiniFASNet import MiniFASNetV2,MiniFASNetV1SE
root=Path(__file__).resolve().parent;models=root.parent/'private'/'face-runtime'/'models';manifest=json.loads((root/'antispoof-weights.json').read_text());expected=[]
torch.set_num_threads(2)
for item,klass in zip(manifest['weights'],[MiniFASNetV2,MiniFASNetV1SE]):
 data=(models/item['file']).read_bytes();assert hashlib.sha256(data).hexdigest()==item['sha256']
 model=klass(conv6_kernel=(5,5)).eval();state=torch.load(models/item['file'],map_location='cpu',weights_only=True);model.load_state_dict({k.removeprefix('module.'):v for k,v in state.items()})
 array=(np.arange(19200,dtype=np.float32)%256).reshape(1,3,80,80)
 with torch.no_grad(): logits=model(torch.from_numpy(array)).numpy().reshape(-1).tolist()
 expected.append({'file':Path(item['file']).with_suffix('.onnx').name,'logits':logits})
(root/'antispoof-parity.json').write_text(json.dumps({'input':'float32 arange(19200) mod 256 reshape(1,3,80,80)','expected':expected},indent=2))
print('Recorded source PyTorch logits on deterministic non-face input')
