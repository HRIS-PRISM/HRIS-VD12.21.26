"""Reproducible offline ONNX conversion of pinned upstream Minivision weights."""
import json,hashlib
from pathlib import Path
import torch
from vendor.minivision.MiniFASNet import MiniFASNetV2,MiniFASNetV1SE
ROOT=Path(__file__).resolve().parent;MODELS=ROOT.parent/'private'/'face-runtime'/'models'
manifest=json.loads((ROOT/'antispoof-weights.json').read_text());converted=[]
torch.set_num_threads(2)
for item,klass,scale in zip(manifest['weights'],[MiniFASNetV2,MiniFASNetV1SE],[2.7,4.0]):
    weights=MODELS/item['file']
    assert hashlib.sha256(weights.read_bytes()).hexdigest()==item['sha256']
    model=klass(conv6_kernel=(5,5)).eval()
    state=torch.load(str(weights),map_location='cpu',weights_only=True)
    state={k.removeprefix('module.'):v for k,v in state.items()};model.load_state_dict(state)
    target=weights.with_suffix('.onnx')
    torch.onnx.export(model,torch.zeros(1,3,80,80),str(target),input_names=['input'],output_names=['logits'],opset_version=11,dynamo=False)
    converted.append({'file':target.name,'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'scale':scale})
    print('Exported',target.name)
(ROOT/'antispoof-models.json').write_text(json.dumps({'sourceCommit':manifest['commit'],'exporter':'torch 2.6.0 CPU, ONNX opset 11','models':converted},indent=2))
