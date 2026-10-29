# Local face matching: diagnostic stage

This stage compares the signed-in employee's capture to their own active enrollment. It is **not liveness verification** and never issues an attendance verification ID. The clock writer remains disconnected and fails closed. No employee photos have been used by automated tests.

## Runtime

OpenCV YuNet (2023mar) detects faces and landmarks; SFace (2021dec) aligns and compares embeddings using cosine similarity. Both weights are pinned to the OpenCV Zoo commit in opencv-source.json, checked against the upstream Git LFS SHA256, and listed in model-manifest.json. MIT/Apache license texts accompany this directory. Installed weights and the Python virtual environment are under backend/private/face-runtime, excluded from Git and public static routes.

On this Windows server the Python 3.12 environment is already installed. For another server, from backend:

```powershell
python -m venv private/face-runtime/venv
./private/face-runtime/venv/Scripts/python.exe -m pip install -r local-face/requirements.txt
./private/face-runtime/venv/Scripts/python.exe local-face/download_models.py
```

Linux uses venv/bin/python. HRIS_FACE_PYTHON can specify a local Python executable path if needed. No shell command or path comes from a request. Normal inference starts a short-lived Python process with image bytes through stdin, loads local models and returns a bounded JSON response. It does not contact a model vendor or write captures/embeddings to disk.

## API and mobile test

POST /api/me/clock/face-match-test requires the existing bearer/session authentication. Send exactly one JPEG multipart field named photo, at most 3 MB. No employee/date/campus/action/success override is accepted. Server identity and the active reference determine the comparison. Active-account checks and a second reference-version check bracket inference. Limits: 5 requests per minute per employee per backend process, at most two inference workers, 20-second worker timeout. Missing runtime/models, bad image, no/multiple faces or changed reference fails closed. Logs never include uploaded images or embeddings; successful diagnostic requests are excluded from mutation payload audit storage. Standard request/IP/error metadata may remain in existing logs.

Mobile: Clock In/Out > Test local face matching > Capture my face > Use this photo > Send for local matching. Upload is explicit. In-memory preview is cleared after the request, on leaving, or on backgrounding. A backgrounded/in-flight request may finish at the server; no image is stored by this endpoint. It is separate from administrator enrollment and from the future private dispute-review image workflow.

One clear, sufficiently large face is required in both reference and capture. Basic exposure/blur checks improve input quality but do not prove identity or liveness. A provisional cosine threshold of 0.45 is diagnostic only, not a calibrated school attendance threshold. A matching static photo can pass face matching, which is why livenessPassed and attendanceRecorded always remain false. The sample checks are smoke tests, not accuracy, fairness or presentation-attack certification.

## Automatic screening pilot

The current pilot captures a silent camera clip automatically, compares the employee's face against the enrolled reference throughout the scan, and evaluates passive models and natural activity. No requested gestures remain. See [AUTOMATIC_SCAN.md](AUTOMATIC_SCAN.md) for the current protocol, temporary clip handling, tests and limitations. Attendance remains disabled. LIVENESS.md describes the superseded three-step flow.

Sources:
- https://docs.opencv.org/4.13.0/d0/dd4/tutorial_dnn_face.html
- https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface
- https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet
- https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/blob/master/README_EN.md

## Verification

Run the backend localFaceMatching tests together with the existing clock/setup/geofence/outside-permission tests. Run local-face/smoke_test.py explicitly for the local inference smoke checks; it downloads public OpenCV fixture images into memory only (including a resized low-resolution fixture) and does not touch the employee database. It checks same/different sample comparisons, blank/multiple-face rejection, and that a photo match cannot grant liveness or recording. Flutter tests cover explicit capture/upload, no client identity, result labeling and errors.
