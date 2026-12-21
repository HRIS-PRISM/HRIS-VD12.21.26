import urllib.request,cv2,numpy as np
from liveness import blink_landmarker,eye_scores_for
raw=urllib.request.urlopen('https://raw.githubusercontent.com/opencv/opencv/master/samples/data/lena.jpg',timeout=30).read();image=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR)
with blink_landmarker() as detector:print('Public still-eye scores:',eye_scores_for(image,detector))
