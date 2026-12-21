> Policy update, 26 October 2026: attendance is now campus-only for every employee. Outside-campus settings/endpoints have been retired and stored exceptions cannot bypass the boundary. The previous outside-capable state is preserved in checkpoints/before-campus-only-20261026. The earlier trial description below is historical where it mentions exceptions.

# Mobile attendance trial - 26 October 2026

The live attendance path is connected for the requested school trial. The separate diagnostic face/automatic scan screens still never write attendance. This is provisional local screening, not certified presentation-attack detection. Passing a genuine-user test does not establish resistance to recorded videos or deepfakes; any attack pass requires suspending the trial and investigation.

## Phone flow

Open Attendance, then choose Time In, Break Start, Break Return or Time Out. Faculty see Time In and Time Out only. The app checks current GPS and enrollment, opens automatic front-camera capture, records about eight seconds silently, then obtains a fresh GPS reading and sends the clip automatically. There are no requested left/right movements. The server compares the enrolled reference and requires passive anti-spoof and natural-activity screening. An inconclusive or failed result never saves a punch. Keep the verification screen open until a saved confirmation appears.

Attendance records use the server Philippine date/time in attendancerecord. First Time In and both break fields cannot be replaced; Time Out can update strictly later. All punches for an employee/day share one row. Break Start maps to breaktimeIN and Break Return to breaktimeOUT. An HR manually locked row is rejected. Employee classification uses the latest employment_category FK to employment_type_config, never the old users category field.

If a request times out or the app is left while uploading, refresh Attendance before retrying: the server may already have committed. Never assume that a missing phone confirmation means no attendance was saved.

## Server controls

Protocol 4 attendance challenges are held server-side, bound to the authenticated employee/session, action, current Philippine date and active reference. They expire after three minutes and are consumed once before inference. Requests accept no employee/date/time/verified overrides. No still-match-only or client-success flag can authorize attendance. Video is capped at 12 MB; the existing bounded local worker/model pipeline runs entirely on the HRIS PC.

After all screening gates pass, a server-only verification receipt lives for 60 seconds. The writer locks the employee/day, rechecks active account, latest classification, punch ordering, receipt/session/freshness, current reference, campus configuration and current outside permission within one transaction. The daily row, one-use attendance event, consumed receipt and private photo linkage commit together. Raw GPS is cleared from the consumed receipt. Rejected writes remove unconsumed receipt/photo material; expired leftovers from a crash are removed at preparation and subsequent challenges. Consumed successful review records are retained for the institutional approved retention process; no arbitrary retention period has been invented.

Manila's existing enabled 50 m area and 25 m maximum GPS uncertainty are unchanged. Cavite is disabled/unconfigured and must be set by an authorized administrator before Cavite staff can clock. Campus comes from users.branch. Existing dated global and employee outside-campus permissions waive the boundary only; they do not waive precise, fresh, non-mock GPS, configured campus, face or liveness gates. No outside permission was enabled by this implementation.

## Private review photos

The worker returns one clear frame only for the attendance path. It is decoded/re-encoded as JPEG before private database storage in mobile_attendance_verification. Successful events link the photo, reference ID, selected action and attendance record. Administrators with the existing facial-attendance page grant can open Attendance administration > employee > Attendance verification photos (latest 30 successful scans). Image reads require authentication plus admin/page authorization, are no-store and are audited. No image is placed under public uploads. General attendance request audit entries keep outcome metadata without GPS or biometric request content.

Temporary videos retain the existing best-effort private deletion behavior documented in AUTOMATIC_SCAN.md. HTTPS/production signing, approved retention enforcement, wider genuine-user and attack evaluation remain production rollout tasks. The current APK uses the existing school LAN HTTP connection and development signing key for update compatibility.

## Preservation and validation

Checkpoint: C:/Users/MIS/Desktop/HRIS/checkpoints/before-attendance-trial-20261026 contains pre-trial Flutter lib/tests, targeted backend sources and previous APK. A private complete logical attendance backup is in backend/private/backups/before-mobile-attendance-20261026, with its SHA256 manifest.

The live database had 31,267 attendance rows and 137 duplicate historical employee-day groups (latest 16 September 2026). Those records were preserved. A persistent guard cutoff of 26 October 2026 and a generated date column enforce a unique employee/day from that date onward. Historical duplicates are exempt; they were not merged or deleted. Existing sync/admin inserts also obey the new unique constraint. Schema changes are additive: mobile ownership flag, event/receipt tables, guard and generated unique index. Application rollback should keep these protections and all trial evidence; do not drop new tables/columns to undo an app update.

Validation: 39 Flutter tests; clean analyzer; 35 targeted Node tests including two isolated MariaDB suites; 4 Python automatic rules. The real local Node/Python inference pipeline also rejected an unchanged public still encoded as MP4, even with a valid extracted review JPEG. Synthetic screening outcomes were injected only inside isolated integration tests to verify successful/failed persistence; no employee attendance was recorded by automated tests. Live row/duplicate counts were unchanged, with zero new mobile events at activation. Genuine phone punch verification is the user's next test.
