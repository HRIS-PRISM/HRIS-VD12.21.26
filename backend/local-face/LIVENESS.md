> Historical three-step flow: superseded by [AUTOMATIC_SCAN.md](AUTOMATIC_SCAN.md). The current app uses automatic capture with no requested movements.

# Three-step local liveness pilot — 26 October 2026

This revision replaces the seven timed prompts with exactly three actions, each once, in a server-randomized order: **look slightly left, look slightly right, slow blink**. There is no move-closer step or return-to-center prompt between turns.

The person controls the pace for head turns by tapping the large **I'm ready** button. On the blink step, the screen explains the close/open sequence before capture: close gently for about two seconds, then open; a vibration also signals reopening. Prompts and direction icons are large, and the action button is above the camera so it stays beside the instructions. The challenge expires after three minutes rather than 90 seconds. Setup asks the employee to face the camera and tap Begin; the initial alignment picture is automatic, not a fourth movement task.

## Capture and local checks

The app sends five frames only after review: one initial alignment, one left, one right, and the blink's closed/open pair, placed in the server's requested order. The server derives this frame plan from the issued challenge; the client cannot supply its own prompts or success flags. Seven-frame clients are not accepted by the revised endpoint and should update the APK.

- YuNet/SFace still require exactly one clear face and a reference match in every frame. Face threshold remains a provisional cosine 0.45.
- Gentle turns require nose movement of 0.12 eye-distance units from the alignment image. No closer-distance/area-ratio requirement remains.
- MediaPipe Face Landmarker runs on the HRIS server to measure both eyeBlinkLeft and eyeBlinkRight. Initial eyes must be open; both must become closed and then reopen. Closed scores must each reach max(0.55, baseline+0.30); reopened scores must each be <=min(0.45, baseline+0.20). A wink, unchanged eyes, already-closed baseline, or eyes remaining closed does not pass. Blink views must face the camera within a 0.20 nose-offset tolerance. These are pilot thresholds requiring evaluation with elderly users, glasses and different eyelid shapes.
- Both original Minivision passive anti-spoof models run for every frame, retaining the existing gates: each score >=0.70 and ensemble mean >=0.90. No passive or face threshold was lowered for accessibility.
- The challenge remains bound to the employee, bearer session and active reference; it expires after 180 seconds, is consumed before asynchronous work, and cannot be reused concurrently. Three issues/uploads per minute per employee, bounded shared workers/uploads, a 25-second worker timeout, minimum three-second total challenge interval and identical-frame rejection remain. Total elapsed time is checked by the server, not trusted per-frame capture timestamps.
- Upload contract: five named JPEG parts frame0..frame4, max 2 MB each, plus challengeId only. The original reference is checked before and after inference; blocked accounts, expired challenges and changed enrollment fail closed.

All processing is on this HRIS server. Normal inference makes no cloud calls. Test captures/embeddings are not saved by the endpoint; camera cache deletion is best-effort. In-memory previews are dropped on exit/backgrounding. The separately enrolled reference remains private. Successful diagnostic requests are excluded from mutation-payload audit storage; existing request/IP/error metadata may remain. Protected dispute-review image retention remains future work.

Every result keeps diagnosticOnly=true, livenessPassed=false and attendanceRecorded=false. pilotChecksPassed requires face matching, requested motion including the blink transition, and both passive models. No attendance-proof ID is issued; actual recording remains disconnected. Passing the pilot is not a guarantee against photo/video injection or a production liveness approval.

## Installed runtimes and model provenance

Existing face matching continues using backend/private/face-runtime/venv with OpenCV headless 4.12.0.88 and NumPy 2.2.6. Liveness now uses a separate backend/private/liveness-runtime/venv with mediapipe==0.10.32, opencv-contrib-python==4.12.0.88 and numpy==2.2.6, avoiding two conflicting OpenCV packages in one environment. HRIS_LIVENESS_PYTHON optionally overrides only the liveness executable; HRIS_FACE_PYTHON continues to apply to face matching.

All weights stay under backend/private/face-runtime/models, excluded from Git and public static serving. Existing OpenCV and Minivision pinned commits/hashes/licenses are unchanged; see their JSON manifests and vendor/minivision/LICENSE. Blink model version 1 is downloaded from Google's official MediaPipe model bucket, pinned in blink-model.json to SHA256 64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff. It runs locally, not through a Google service. MediaPipe package licenses are retained with its local installation and copied under vendor/mediapipe.

On another Windows backend server, install the existing OpenCV face/anti-spoof weights first as described in README.md and the preserved previous guide. Then from backend:

```powershell
python -m venv private/liveness-runtime/venv
./private/liveness-runtime/venv/Scripts/python.exe -m pip install -r local-face/liveness-requirements.txt
./private/liveness-runtime/venv/Scripts/python.exe local-face/download_blink.py
./private/liveness-runtime/venv/Scripts/python.exe local-face/test_liveness.py
./private/liveness-runtime/venv/Scripts/python.exe local-face/test_model_parity.py
```

Existing anti-spoof installation uses download_antispoof.py, followed by export_antispoof.py in the private PyTorch build environment; original weights are loaded with weights_only=True. Normal server requests use only OpenCV/MediaPipe, not PyTorch. Downloads fetch public weights/packages only and never send employee images externally.

## Validation and required phone trial

32 Flutter tests and 29 targeted backend tests pass; the analyzer is clean. Four Python rule tests cover the exact three-action plan, gentle turns without neutral resets, both-eye close/reopen requirements, and identical-frame rejection. The local blink model was exercised on a public still face and reported open eyes. Public Minivision fixtures F1/F2 still fail the passive gate; T1 passes. Varied copies of a public still photo fail both the motion/blink challenge and attendance authorization through the full Node/Python path. OpenCV and the original PyTorch passive models retain their prior parity checks. No employee reference or attendance was changed by automated testing.

Still pending: an actual slow-blink/three-step capture test on this phone, usability evaluation with older employees, head-direction verification, genuine-user acceptance and printed-photo/screen/video-replay rejection across school phones/lighting. The automated eye-score rule tests are not a measured eyelid detection accuracy result. A passive classifier alone can label an ordinary digital portrait as live; do not use it as sufficient proof.

The five-frame sequence is not continuous video or depth sensing. A modified/rooted client can inject imagery; a challenge ID and prompted gesture alone do not establish sensor provenance or strong liveness. Any successful printed-photo/video attack blocks attendance activation. Continue the existing evaluation plan, private review-image workflow, fresh location checks, production HTTPS/privacy controls, and transactional single-use proof integration before enabling recording.

Sources:
- https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/python
- https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
- https://github.com/minivision-ai/Silent-Face-Anti-Spoofing/tree/b6d5f04ad78778917853b25c778acef6d5626d15
