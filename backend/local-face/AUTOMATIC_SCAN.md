> Diagnostic-screen guide. For the newly connected attendance trial and private successful-scan photos, see [ATTENDANCE_TRIAL.md](ATTENDANCE_TRIAL.md). Diagnostic endpoints below remain non-recording.

# Automatic face scan pilot — 26 October 2026

Current implementation replaces requested left/right/blink sequences. The employee taps **Clock In/Out > Automatic face scan (pilot) > Start automatic scan**, keeps their face in the camera guide and behaves naturally. There are no movement steps, timed blinks, per-step buttons or secondary upload confirmation. The start screen explicitly explains that an approximately eight-second silent clip is captured and sent automatically for local analysis. Cancel/back or backgrounding before capture completes prevents its automatic upload.

## Processing

The front camera records eight seconds at medium resolution, without audio, with portrait orientation. Preview sizing uses the previously corrected orientation-aware CameraPreview. The phone reads a maximum 12 MB clip and deletes its own returned camera cache file in a finally block. Camera cleanup/stop operations are shared to avoid duplicate stop/dispose calls. A generation guard rejects results after cancellation/backgrounding; a request already sent may still finish on the backend.

The server issues a protocol-v3, automatic-mode, one-use scan ID bound to the employee's bearer session and current active reference. No client identity, movement, time, success flag or reference override is accepted. The scan expires after three minutes, requires seven seconds of total elapsed challenge time, and is consumed before asynchronous inference. Active account/current reference are checked before and after inference. Existing rate/concurrency limits and the guarded, disconnected attendance writer are retained. Old movement-sequence uploads now return an update-required error.

POST /api/me/clock/liveness-test/video accepts one MP4 multipart field clip (max 12 MB) and challengeId only. A local Python process runs automatic_liveness.py with local OpenCV, MediaPipe and original model weights in the existing private liveness runtime. No employee image/video is sent to a cloud service. Models and thresholds remain provisional.

OpenCV decodes the clip with orientation handling enabled. Metadata/decoded limits: 5..60 FPS, 20..650 frames, minimum dimension 320 pixels, maximum dimension 1280, maximum area 1.5 million pixels, four to twelve seconds; decoded duration/frame count must agree with metadata. At most 100 samples, approximately eight samples/second, are analyzed. Worker timeout remains 25 seconds and only two local workers run concurrently.

On usable frames, YuNet requires one clear, sufficiently large face, SFace compares it against the employee's own reference, and both Minivision passive classifiers run. At least 80% of samples, at least sixteen samples, across at least four distinct seconds must have usable faces. Multiple faces are rejected; mismatching valid faces cannot be hidden by selecting only the best photo. Provisional thresholds remain SFace cosine >=0.45, each passive live score >=0.70 and their mean >=0.90 for every usable frame.

MediaPipe tracks natural eye activity through the video. An open (>both below 0.35) -> closed (both above 0.55) -> open transition is an observed blink. A nose-to-eye normalized position spread >=0.045 is an additional natural-motion observation. The person is not asked to perform either action, and no requested-movement result is displayed. Head-motion observations are supporting signals only, not a strong liveness test; moving a printed photo can also create motion.

## Results remain diagnostic

- not_matched: usable faces did not consistently match the reference.
- screening_not_confirmed: passive screening could not confirm its provisional gate.
- inconclusive: reference and passive checks may match, but there was not enough natural activity to draw a liveness conclusion.
- screening_observed: reference/passive checks and supporting natural activity were observed; still a pilot result, not attendance approval.

A matching face or passive classifier score alone does not produce a positive liveness conclusion. Every response has diagnosticOnly=true, livenessPassed=false and attendanceRecorded=false, and no attendance-proof ID is issued. Attendance recording remains disabled pending actual school-phone photo/replay tests, threshold evaluation and the remaining protected review-image/location/single-use-proof integration. This is not a claim of certified passive liveness or rejection of virtual cameras, video replays, masks or deepfakes.

## Temporary data

Unlike the previous still-frame-only test, video decoding requires a temporary clip on the HRIS server. It is written under backend/private/liveness-temp with a generated scan filename, never served publicly, and removed in a finally block after analysis. A crash/forced timeout or filesystem failure can leave a private temporary clip; subsequent scans attempt to remove owned scan-*.mp4 files older than ten minutes. Cleanup is best-effort, not a permanent review archive or guaranteed ten-minute retention schedule. The phone likewise deletes its returned video cache file best-effort. Neither clips, extracted frames nor embeddings are retained as normal test records. Standard request/audit metadata may remain; successful diagnostic payloads are excluded from mutation audit storage.

The separately enrolled reference stays in the existing private reference store. No reference, attendance, campus boundary or outside-campus permission was changed by automated tests. Production retention/access/transport controls from the existing privacy plan remain rollout work.

## Validation and preservation

35 Flutter tests pass, including automatic capture/upload after a single explicit start, cancellation, expiry, backgrounding before upload, camera recording/return and stopping on exit using a fake camera. Analyzer is clean. Thirty targeted backend tests pass, including session/reference binding, expiry/reuse/concurrency, upload restrictions, retirement of movement uploads and audit payload exclusion. Four Python rule tests cover natural blink observation, unchanged-still inconclusive status, other gates remaining required and bounded clip metadata.

A public still image encoded as an eight-second MP4 was analyzed directly and through the full Node/Python pipeline. It matched its reference and the passive gate, but remained inconclusive with no motion evidence and never authorized attendance. Normal private temporary-file cleanup was checked. This is a smoke test, not genuine-user acceptance or attack certification. A real employee video capture/upload was not performed automatically. Phone install and app startup are verified separately in INSTALL.txt.

Prior source/backend files and previous APK are preserved in C:\Users\MIS\Desktop\HRIS\checkpoints\before-automatic-liveness-20261026. The earlier three-step LIVENESS.md guide is historical; use this guide for the current protocol. Existing face/anti-spoof/blink model hashes, packages and licenses are unchanged, and the same HRIS_LIVENESS_PYTHON override/runtime setup applies.

Next phone trial: run a genuine automatic scan in good indoor lighting, then evaluate printed photos and still/video screens at different angles/devices, including natural blinking recordings. Any attack pass blocks activation. Include older employees/glasses and compare genuine acceptance versus inconclusive outcomes; do not lower thresholds based only on a few favorable examples.
