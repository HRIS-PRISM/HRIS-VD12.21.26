import json,cv2,numpy as np
from pathlib import Path
root=Path(__file__).resolve().parent;models=root.parent/'private'/'face-runtime'/'models'
for item in json.loads((root/'antispoof-parity.json').read_text())['expected']:
 net=cv2.dnn.readNetFromONNX(str(models/item['file']));net.setInput((np.arange(19200,dtype=np.float32)%256).reshape(1,3,80,80));actual=net.forward().reshape(-1)
 np.testing.assert_allclose(actual,item['logits'],rtol=1e-4,atol=1e-4);print('PASS source PyTorch / OpenCV ONNX parity',item['file'])
