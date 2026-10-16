# Phase A audit pass: Leave / SC / CTO (2026-10-16)

Scope: read-only code inspection on branch HRIS-H. No database queries, no tests run, no code changed.
Status labels: CONFIRMED (seen in code), SUSPECTED (needs a test), NEEDS-HR (policy question).

## A1. Authorization

| # | Finding | Status |
|---|---|---|
| 1 | `PUT /leave_request/:id` has no route-level `requireAdmin`, but `transitionLeaveRequest` (`routes/leave.js:3062`) rejects non-admins unless they cancel their own request in status 0 or 1. Employee, leave type and date come from the stored row, not the body. The employee cannot approve their own leave. | CONFIRMED safe |
| 2 | `POST /leave_request` blocks filing for another employee unless the caller is admin (`leave.js:4153`). | CONFIRMED safe |
| 3 | Earnings routes (`/leave`, `/sc`, `/cto` create, approve, reject, delete) all use `authenticateToken` plus `requireAdmin`. Reads use `requireSelfOrAdmin`. | CONFIRMED |
| 4 | No separation of duties: the same HR user can create and approve an earning (no check on creator vs approver). | CONFIRMED, decide policy |
| 5 | `getActorEmployeeNumber` (`leave.js:415`) falls back to `jwt.decode` (unverified) and then to a client-supplied value. `req.user` is set first by `authenticateToken`, so the fallback is normally not reached. Remove the fallback so the audit actor can only come from `req.user`. | CONFIRMED, low |
| 6 | JWT: HS256 pinned, secret of at least 32 characters required, no fallback (`config/jwt.js`). | CONFIRMED good |

## A2. Hours per day

- `resolveHoursPerDay(employeeNumber)` takes no date and always returns 8 (override map is empty). Callers: `leave.js` 453, 1211, 2865, 3113, 3512, 3771; `deductionPolicyService.js:253`; `leaveAccrualService.js:120`.
- Hard-coded conversions that bypass the resolver (CONFIRMED):
  - `routes/earningsRoutes.js`: 71, 188, 351, 663, 876, 2500, 2778, 3574, 4470
  - `routes/leave.js`: 630, 636, 2270, 3957, 3978
  - `routes/commutation.js`: 422, 617, 809
  - `routes/leaveSalaryShortfallRoutes.js`: 264 (salary hours = days * 8)
  - `routes/serviceCredit.js`: 204
  - `services/overtimeCreditService.js`: 262, 300, 301 (SC: 8 hours rendered = 1 day)
  - `utils/ctoBalanceUtils.js:204`, `utils/serviceCreditBalanceUtils.js:212` (days * 8)
  - Frontend: `EarningsManagement.jsx` 144, 152, 238 and `SalaryShortfallRegistry.jsx`
- The schema supports a per-date day length: `officialtime` has weekday rows with time in/out, break in/out, versioned by `startDate` and `endDate`. Times are AM/PM strings and `00:00` means unset.
- `fetchWorkingWeekdays` (`leaveRequestRules.js:78`) falls back to any schedule row when no version covers the date. The resolver must not do that silently.
- NEEDS-HR: whether the SC rule "8 hours rendered = 1 day" holds for 6-hour faculty days.

## A3. Transactions, locking and payroll lock

| # | Finding | Status |
|---|---|---|
| 1 | VL/SL deduction (`commitLeaveDeductionLedger`, `earningsRoutes.js:325`) locks the `leave_assignment` row with `FOR UPDATE` and writes the ledger line and cache in one transaction. | CONFIRMED good |
| 2 | SC and CTO ledgers are written through separate pool connections, outside the leave transaction. `transitionLeaveRequest` compensates with an `undoExternal` write. A crash or a failed undo between the two leaves SC/CTO and the request out of step. | CONFIRMED, medium |
| 3 | `guardEarningVoid` (`earningsRoutes.js:2501`) reads the earning, payroll lock and remaining balance on the pool, before the delete handler runs in its own transaction. The balance check can be stale (check-then-act). | CONFIRMED, medium |
| 4 | Payroll lock (`findPayrollLockedMonths`) is checked in leave-request approve/reverse/fill/void, earning void, the SC/CTO routes at `ctoRoutes.js:759` and `serviceCredit.js:845`, and `earningsRoutes.js:4410`. I found no payroll-lock check in the leave earning approve path (`PATCH /leave/:id/approve`, `earningsRoutes.js:2275`) or in the Earnings deduction commit. | SUSPECTED, high; needs a test |
| 5 | `utils/ctoBalanceUtils.js` runs each statement twice, and a CTO deduction does not reduce the balance shown. Noted in memory on 2026-10-08. | CONFIRMED earlier, re-test |

## A4. Other

- The ledger refresh clamp is already fixed (`leaveCreditUsageService.js:110`: `remaining = alloc - used + earned`). Add a regression test.
- Leave earning amount is an HR-provided `earned_hours` with an `override_reason` (`earningsRoutes.js:1895`). Check the server-side range validation in Phase B/C tests.
- Borrowed leave credits: no code exists (searched `routes`, `services`, `utils`, `index.js`).

## A5. Not done in this pass

- No database queries, so the officialtime data quality (missing or malformed schedules, break times) is unchecked.
- No CSC research yet; the compliance matrix is still to do.
- No automated or manual tests run.
- SQL injection scan covered the four main route files for template-literal queries and found none; other routes unchecked.

## Gate

Review these findings before Phase B (hours-per-day resolver and HR override).

---

## Phase B/C progress (2026-10-16)

### Done
- **Day length** (`services/hoursPerDayService.js`): from the employee's officialtime schedule (time out − time in − break) for the schedule version covering the date; 8 h with a warning when no schedule is found. No override table (user decision). Applied to the shortfall recorder, the VL/SL ledger commit, SC and CTO negative-balance days, void messages, leave-fill audit text, half-day shortfall, manual shortfall and payroll `abs` (`payrollRoutes/Payroll.js`). 10 unit tests.
- **Borrowed leave credits** (VL, SL, SC, CTO): `migrations/create_leave_borrow.sql` (+ rollback), `services/leaveBorrowService.js`, `routes/leaveBorrowRoutes.js` mounted at `/api/leave-borrow`.
  - Borrow is its own endpoint (`POST /api/leave-borrow`) that replaces the "charge to salary" call for the part HR chooses to borrow; the covered part is posted first by the existing Deduct step. This differs from the plan's `borrow: true` flag inside each pipeline because the screen already splits covered/salary parts and posts them separately.
  - Rules enforced on the server: HR only; per-type cap (0 or inactive disables); one OPEN borrow per employee and type (DB unique key + row lock); balance of that type must be used up; category must hold the credit; payroll-locked month refused; JO/COS refused.
  - Repayment: after an EARNED credit is approved (leave, SC, CTO) and by `POST /api/leave-borrow/reconcile`; idempotent per earning; VL/SL write a `BORROW_REPAYMENT` ledger line, SC/CTO use the same ledger writers as the Deduct step.
  - Convert to LWP (`POST /:id/convert-lwp`): reason required, creates the salary line (`attendance_result` UNPAID) and a `leave_salary_shortfall` row so the Abstract/payroll pick it up.
  - Voids: repayment, conversion, whole borrow, earning that paid a repayment (void guard), and both year rollbacks (Leave Assignment, SC/CTO).
- **Tests** (throwaway clone `earist_hris_borrow_test`, since dropped): 64 service scenarios, 31 HTTP checks, 10 unit tests, all passing. To rerun: clone the dev database into a name ending `_test`, then `TEST_DB_NAME=<name> node backend/tests/leaveBorrow.scenarios.js` and `leaveBorrow.http.js`.

### New findings
| # | Finding | Status |
|---|---|---|
| N1 | `applyHoursDeltaAcrossServiceCredit` (`routes/leave.js`) and `appendCtoDeductionSnapshotRow` (`services/ctoLedgerSnapshots.js`), used when a leave request is charged to SC / CTO, write the snapshot with `earned_hours = running total (already includes the earnings list)`. On test data modelled on real rows (zero period row + approved earnings list) a deduction of 8 h left the balance at 12 instead of 2 (CTO) and 5 instead of 0 (SC). | CONFIRMED on synthetic data; verify on a real leave request before fixing |
| N2 | `transitionLeaveRequest` undo for CTO (`undoExternal`) calls the same deduct helper with a negative amount; the helper takes `Math.abs`, so the "restore" deducts again. | CONFIRMED by reading the code |
| N3 | `leave_salary_shortfall` in the dev database has no `reference_date` column, although `Payroll.js` fallback and older notes assume it. | CONFIRMED |
| N4 | Collation mismatch (`utf8mb4_unicode_ci` vs `utf8mb4_general_ci`) between tables breaks cross-table employee-number joins unless collation is forced. | CONFIRMED (handled in the borrow list) |

### Not done
- Frontend: Deduct dialog "Borrow" option, Undeducted tab, Salary Shortfall "Borrowed" section, Abstract chip, borrowed-outstanding in Leave Assignment, HR cap dialog, and the ~90 `/ 8` in the LEAVE screens.
- Half-day: NOT borrowable by decision (2026-10-16); the API rejects `kind: HALF_DAY`. Only absence and tardiness can be borrowed.
- Payroll-lock gap on leave earning approve / Earnings deduction commit (A3 #4) and separation of duties (A1 #4): not yet tested or changed.
- Commutation (`commutation.js`) and the SC "8 h rendered = 1 day" rule still use 8 pending HR policy.
- Switching borrowing on needs written agency approval (CSC treats an absence without credits as LWOP).

### Frontend progress for borrowed credits (2026-10-16, later)
Compiles (production build OK, scratch output); NOT yet clicked through in a browser.
- `LEAVE/EARNINGS/borrowApi.js` (client), `BorrowChoice.jsx` (Salary / Borrow credits choice), wired into the "Confirm salary deduction" dialog of `CTODeductionReceipt.jsx` (the only deduction receipt in use; the VL/SC receipts are not rendered anywhere). Borrowed hours cover the absence first, then tardiness; the rest is still posted to Salary Shortfall.
- New **Undeducted** tab (`UndeductedBorrowed.jsx`, in `EarningsManagement.jsx`): cards, search/filters, details, Convert to LWP, Void borrow, void conversion, Borrow limits dialog.
- Salary Shortfall: "Borrowed · undeducted" strip (`BorrowedUndeductedSection.jsx`).
- Abstract: "Borrowed X h" chip (`aggregateAttendanceResultsForAbstract.js` adds `borrowedHours`).
- Leave Assignment: "Borrowed credits outstanding" banner (`EmployeeBorrowBanner.jsx`).
- Pre-existing bug seen while linting: `EarningsManagement.jsx` uses `setPayrollSubmitting` / `setPayrollSubmitDialogOpen` that are never declared (also in the committed file).
- Still open: half-day screen, SC/VL receipts (unused), ~90 `/ 8` in the LEAVE screens, Abstract `toSalaryDays` still `/ 8`.

### Browser walk-through (2026-10-16, headless Chrome, throwaway database copy)
Employee with 0 VL balance, 5 absent days + 1.708 tardy days (Feb 2026), VL/CTO borrow limit 24 h:
- Deduct dialog: "Pay for this with: Salary | Borrow credits" shows; borrowing 24 h VL covered 3 absent days, the other 2 absent days + 1.708 tardy days went to salary. Recorded: 1 OPEN borrow (24 h), attendance_result BORROW:1 FULLY_COVERED / unpaid 0, 2 shortfall rows (16 h + 13.664 h).
- Verified on screen: Deduct step shows "All done", Salary Shortfall "Borrowed · undeducted" strip and "Covered by VL 24.000 h", Abstract "Borrowed 24.000 h" chip with 3.708 d (29.66 h) unpaid, Undeducted tab row with Details / Convert to LWP / Void, Borrow limits dialog, Convert dialog, Leave Assignment "Borrowed credits outstanding" banner.
- Bugs found and fixed during the walk-through:
  1. Borrow dialog sent 24.003 h (hours rebuilt from rounded days) and the server correctly refused it (limit 24 h). Now sends the typed hours.
  2. After borrowing, the Deduct step still showed the borrowed days as pending (risk of charging them to salary a second time). It now counts borrowed days as handled, absence first.
  3. Dialog titles were maroon-on-maroon (invisible).
  4. The officialtime resolver treated 8:00-5:00 rows with blank break fields as a 9-hour day (employee 20132164 and any row recorded that way). With no break recorded and a span over 8 h it now assumes a 1-hour lunch (warning returned); HR should confirm that rule and fix the break fields in official time.
- Not exercised in the browser: repaying through the Earnings tab (covered by the HTTP tests), the borrow-repaid message in the earnings approval dialog (not built).
