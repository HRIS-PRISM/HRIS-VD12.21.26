# QA: Void confirmation, audit trail precision and payroll lock

**Date:** 2026-10-15 · **Branch:** `HRIS-H` (uncommitted at time of writing)
**Module:** Leave › Assignment Management (Leave Assignment, Service Credits, CTO)

---

## 1. Summary of changes

| # | Area | Change | Files |
|---|------|--------|-------|
| A | SC / CTO Void (UI) | The browser `window.confirm` is replaced by a confirmation modal with a required checkbox, matching Leave's Void dialog. | `frontend/src/components/LEAVE/VoidPeriodModal.jsx` (new), `ServiceCredits.jsx`, `CompensatoryTimeOff.jsx` |
| B | SC / CTO Void (server) | Ledger and earnings are now voided in **one transaction** (all or nothing). | `backend/routes/serviceCredit.js`, `backend/routes/ctoRoutes.js` |
| C | SC / CTO Void (audit) | The audit entry now records **how many ledger rows and earnings were voided**. A failed balance read is **left out** instead of being logged as "0 hrs". Double-clicking returns *"Period was already voided"* and writes no second entry. If the void succeeds but logging fails, the screen still says success. | same as B |
| D | SC / CTO Void (server) | **Refused when the month is in Payroll Processing.** Before, only the browser checked this. | same as B |
| E | Leave Edit / Delete (server) | **Refused when any month of the assignment's year is in Payroll Processing.** This also covers "add credits to an existing period". | `backend/routes/leave.js` |
| F | Leave Assignment row (UI) | When locked, Edit / Delete / Void are replaced by one **🔒 In payroll · Feb 2026** badge. The duplicate "In payroll" labels on Void and Commutation are gone. | `LeaveAssignment.jsx` |
| G | Edit Leave Assignment dialog (UI) | The dialog follows the payroll lock (notice shown, no Save/Delete). **Save Changes** now opens a **Review changes** dialog showing before → after. | `LeaveAssignment.jsx` |

### Rules to keep in mind while testing

| Action | Locked when… |
|---|---|
| Leave **Edit / Delete / Void** | **any month** of that year is in Payroll Processing |
| Leave **Commutation** | **that period's own month** is in Payroll Processing (not year-wide, on purpose) |
| SC / CTO **Void** | **that period's month** is in Payroll Processing |
| Attendance / deductions / earnings / leave approvals | **per month**, unchanged by this work |

### Not changed
- The audit action text for SC/CTO void is still `voided current period`. The undo-click counter depends on that exact text.
- Leave's own Void logic and its audit entry. It was already transactional and detailed.

---

## 2. Test setup

You need:
- An **admin** account (admin / administrator / superadmin). Admin Action Trail only lists these roles.
- A **superadmin or technical** account to open the **Admin Action Trail** page.
- Test employee **A**, with:
  - a current **Leave** assignment (e.g. VL, 2026) that has some deductions or earnings,
  - a current **Service Credit** period with at least one entry and one earning,
  - a current **CTO** period with at least one entry and one earning.
- Test employee **B**, same as A but with **no** months in Payroll Processing.
- Access to **Payroll Processing**, to add or remove a month for employee A.
- Optional: database access for the SQL checks in section 5.

> Use test data only. Voids cannot be undone.

---

## 3. Test cases

Mark each **Pass / Fail** and note anything unexpected.

### A. SC / CTO Void confirmation modal

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| A1 | Employee B → Service Credits → current period → **Void** | A modal opens showing the employee name, period, *Will be voided* and *Stays* lists. No browser popup. | |
| A2 | In the A1 modal, try **Void period** without ticking the checkbox | The button is disabled. | |
| A3 | Click **Cancel**, or **X** | The modal closes and nothing is voided. The period is unchanged. | |
| A4 | Open again, tick the checkbox, click **Void period** | The button shows "Voiding…", then success *"Voided service credit period …"*. The period moves to Previous records as voided. The balance is recalculated. | |
| A5 | Repeat A1–A4 on the **CTO** tab | Same behaviour, with CTO wording. | |
| A6 | Re-open the modal on a period, close it, open it on another | The checkbox is **unticked** every time it opens. | |

### B. Atomic void and duplicate-click protection

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| B1 | After A4, check the voided SC period (SQL 5.2) | **All** `service_credit` rows and **all** `sc_earnings` rows for that employee + type + month have `voided_at` set. None are left half-voided. | |
| B2 | Same check for CTO after A5 (SQL 5.3) | Same, for `cto_credit` and `cto_earnings`. | |
| B3 | Two tabs on the same employee and current SC period. Void in tab 1, then void the same period in tab 2 without refreshing. | Tab 2 shows an error ("already voided" / "Only the latest … period can be voided"). **No** second audit entry is created (check 4.1). | |

### C. Audit trail precision (SC / CTO Void)

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| C1 | After A4, open **Audit Logs** and find the newest Service Credit entry for employee B | Action: `voided current period`. Actor: **the admin who clicked**. Target: employee B. | |
| C2 | Open that entry's details | Changes show **Service Credit remaining (hrs)** old → new, **SC ledger rows voided: N** and **SC earnings voided: N**. N matches what was in the period. | |
| C3 | Check the entry's period and source | Period is shown as `YYYY-MM`. IP / device of the admin are recorded. | |
| C4 | Open **Admin Action Trail** (superadmin) | The same void appears there under the admin. | |
| C5 | Check the employee's transaction log (SQL 5.4) | One message such as *"<Admin> voided current period Service Credit for <Employee> … Balance updated: X hrs → Y hrs … SC ledger rows voided: N; SC earnings voided: N."* | |
| C6 | Repeat C1–C5 for the **CTO** void from A5 | Same, with CTO labels. | |
| C7 | Confirm there is **only one** entry per void | No extra generic entry like "Deleted Service Credits › Service Credit › Void Period" for the same click. | |
| C8 | Undo limit still works: on a fresh SC period, use **Undo entry** up to the limit, then void the period, then add entries and undo again | After the void, the undo counter is reset (undo is allowed again). This confirms the `voided current period` text still matches. | |

### D. SC / CTO Void refused when in payroll

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| D1 | Put employee A's **current SC month** into Payroll Processing. Open Service Credits for A. | Void is not offered / is blocked for that period (payroll-lock message). | |
| D2 | Server check: open the Void modal **before** adding the month to payroll, then add the month in another tab, then confirm the void | Error: *"Cannot void: <Month Year> is already in Payroll Processing. Remove it there first."* **Nothing** is voided (SQL 5.2). | |
| D3 | Repeat D1–D2 for **CTO** | Same. | |
| D4 | Audit Logs after D2 | A **failed** attempt is logged under the admin (outcome *failed*, with the error message). No `voided current period` entry. | |

### E. Leave Edit / Delete refused when in payroll (server)

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| E1 | Employee A, no payroll months yet. Open **Edit** on the current VL period and leave the dialog open. In another tab, add **February 2026** for A to Payroll Processing. Back in the dialog, change the credits → **Save Changes** → **Confirm & save**. | Error: *"Cannot edit this assignment: February 2026 is already in Payroll Processing. Remove it there first to change this assignment."* Assigned credits are **unchanged**. | |
| E2 | Right after E1 | The page refreshes the lock status. The row now shows the **In payroll** badge without a manual reload. | |
| E3 | With February in payroll, try **adding credits** to the existing VL period (bulk "add credit" in Leave Assignment) | Refused with the same payroll message. Nothing is added. | |
| E4 | (technical/superadmin) Period with **no** deductions or earnings, in a year with a payroll month, try **Delete** through the API or a stale page | Refused: *"Cannot delete this assignment: … is already in Payroll Processing …"* | |
| E5 | Audit Logs after E1 / E3 | A **failed** update attempt is logged under the admin, with the error message. | |

### F. "In payroll" badge on the Leave Assignment row

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| F1 | Employee A with **Feb 2026** in payroll → open the VL leave type | The current period shows **one** blue badge: **🔒 In payroll · Feb 2026**. **No** Edit, Delete or Void buttons. **No** duplicate "In payroll" labels. | |
| F2 | Hover the badge | Tooltip: locked because payroll used the balance; later months can still be processed in Earnings Management; how to unlock. | |
| F3 | Put **Jan and Feb** in payroll | Badge reads **Jan–Feb 2026**. | |
| F4 | Put **Jan and Mar** in payroll (not Feb) | Badge reads **Jan, Mar 2026**. | |
| F5 | Commutation: with Feb in payroll and the VL period having remaining balance, and the period's own month **not** in payroll | The **Commutation** button is still shown and usable. | |
| F6 | Remove all of A's months from Payroll Processing, then come back to the tab | The badge disappears. Edit / Void (and Delete for technical/superadmin) return. | |
| F7 | Previous (non-current) periods | Still show **Read-only** as before. Delete is hidden if the year is in payroll. | |
| F8 | Employee B (no payroll months) | Row looks as before: Edit, Void, Commutation, Delete (role-dependent). | |

### G. Edit Leave Assignment dialog and review step

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| G1 | Employee A with Feb in payroll → open the Edit dialog (any way it can be opened) | A blue notice **In payroll · Feb 2026** with the explanation. Fields are disabled. **No** Save Changes, **no** Delete. Only **Close**. | |
| G2 | Employee B → Edit → change nothing → **Save Changes** | Review dialog says *"Nothing was changed."* **Confirm & save** is disabled. | |
| G3 | Change assigned credits, e.g. 15.000 d → 16.250 d → **Save Changes** | Review shows **Assigned credits** 15.000 d → 16.250 d and **Remaining (expected)** old → old + 1.250 d. | |
| G4 | Click **Back** | Returns to the Edit dialog with the typed values kept. Nothing is saved. | |
| G5 | Click **Confirm & save** | Shows "Saving…", then success. The new balance matches the review's expected value (small rounding allowed). | |
| G6 | Toggle **hrs / days** in the Edit header, then Save Changes | The review shows amounts in the selected unit. | |
| G7 | Lower the credits below what was already used | Remaining (expected) is shown in **red**, and a warning says the balance would go below zero. | |
| G8 | Change the **Employee Number** or **Leave Type** | Those rows appear in the review, highlighted in **red**. | |
| G9 | Audit Logs after G5 | One `Update Leave Assignment - …` entry under the admin, with allocated / remaining before → after. | |

### H. Regression: per-month attendance processing still works

| ID | Steps | Expected | Result |
|----|-------|----------|--------|
| H1 | Employee A with **Feb 2026** in payroll → Earnings Management → process **March 2026** attendance (deduct absences / tardiness) | Works normally. Not blocked. | |
| H2 | Approve a **March 2026** leave request for A | Works normally. | |
| H3 | Try to apply a deduction or approve leave dated in **February 2026** | Refused with the existing per-month payroll message (unchanged behaviour). | |
| H4 | Leave **Void** on Employee A (Feb in payroll), via Earnings › Abstract › Void | Still refused, as before. | |

---

## 4. Where to look in the app

- **Audit Logs**: every entry, including failed / refused attempts.
- **Admin Action Trail** (superadmin / technical): entries by admin-role users only.
- **Employee transaction log**: plain-language balance messages per employee.

### 4.1 Quick duplicate check
Filter Audit Logs by the employee and the time of the click. A single void click should produce **one** detailed entry, not one detailed plus one generic.

---

## 5. Optional SQL checks

Replace `:emp`, `:year`, `:month`, `:sc_type` with the test values.

**5.1 Audit entries for the employee (newest first)**
```sql
SELECT logID, timestamp, employeeNumber AS actor, action, table_name, record_id, details_json
FROM audit_log
WHERE targetEmployeeNumber = :emp
ORDER BY timestamp DESC
LIMIT 20;
```

**5.2 SC period fully voided (expect 0 rows not voided)**
```sql
SELECT 'ledger' AS src, COUNT(*) AS not_voided FROM service_credit
 WHERE employeeNumber = :emp AND sc_type = :sc_type AND period_year = :year AND period_month = :month AND voided_at IS NULL
UNION ALL
SELECT 'earnings', COUNT(*) FROM sc_earnings
 WHERE employee_number = :emp AND sc_type = :sc_type AND period_year = :year AND period_month = :month AND voided_at IS NULL;
```

**5.3 CTO period fully voided (expect 0 rows not voided)**
```sql
SELECT 'ledger' AS src, COUNT(*) AS not_voided FROM cto_credit
 WHERE employeeNumber = :emp AND period_year = :year AND period_month = :month AND voided_at IS NULL
UNION ALL
SELECT 'earnings', COUNT(*) FROM cto_earnings
 WHERE employee_number = :emp AND period_year = :year AND period_month = :month AND voided_at IS NULL;
```

**5.4 Employee transaction log**
```sql
SELECT * FROM transaction_table
WHERE employee_id = :emp
ORDER BY 1 DESC
LIMIT 10;
```

**5.5 Admin Action Trail entries for the employee**
```sql
SELECT timestamp, employeeNumber AS actor, actor_role, action, table_name, details_json
FROM admin_action_trail
WHERE targetEmployeeNumber = :emp
ORDER BY timestamp DESC
LIMIT 20;
```

---

## 6. Sign-off

| Section | Pass / Fail | Tester | Date | Notes |
|---|---|---|---|---|
| A. SC/CTO void modal | | | | |
| B. Atomic void | | | | |
| C. Audit precision | | | | |
| D. SC/CTO payroll refusal | | | | |
| E. Leave Edit/Delete payroll refusal | | | | |
| F. In payroll badge | | | | |
| G. Edit review step | | | | |
| H. Regression | | | | |
