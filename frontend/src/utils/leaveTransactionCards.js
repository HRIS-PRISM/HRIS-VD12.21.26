/**
 * Turns one transaction_table row (free text) into a simple card:
 *   title · period · amount · status · who · when · tags
 * The original sentence is always kept in `details`, so nothing is lost when a
 * message has a shape that is not recognised (those become a plain "Activity" card).
 *
 * Message shape: "<Actor name> (<employee no.>) <what was done> … Balance updated: A hrs → B hrs (+C hrs)"
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));
export const HOURS_PER_DAY = 8;

const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** "2026-02" → "February 2026" */
const monthLabel = (ym) => {
  const m = /^(\d{4})-(\d{1,2})$/.exec(String(ym || ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
};
/** "2026-02-10" → "Feb 10, 2026" */
const dayLabel = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${MONTHS_SHORT[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
};
/** "2026 / 2" (year / period) → "February 2026" */
const yearPeriodLabel = (y, p) => (Number(p) >= 1 && Number(p) <= 12 ? `${MONTHS[Number(p) - 1]} ${y}` : `${y} · period ${p}`);

const trimNum = (n) => String(Number(n.toFixed(3)));
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`;
/** "4 hours (0.5 day)" */
const hoursText = (h) => {
  const d = h / HOURS_PER_DAY;
  return `${plural(trimNum(h), 'hour')} (${plural(trimNum(d), 'day')})`;
};

/** Ledger entry types, in plain words */
const ENTRY_LABELS = {
  HALF_DAY_POLICY: 'Half-day deduction',
  TARDINESS_DEDUCTION: 'Tardiness deduction',
  LEAVE_EARNING: 'Earned leave credit',
  LEAVE_REQUEST: 'Approved leave request deduction',
  BORROW_REPAYMENT: 'Borrowed credit repayment',
  LEGACY_OPENING: 'Opening balance',
  ABSENT: 'Absence deduction',
};
const entryLabel = (code) => ENTRY_LABELS[code] || String(code).toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Which credit a sentence is about: SC, CTO, or a leave type (by [CODE], code, or name). */
export const detectCreditType = (text, leaveTypes = []) => {
  const t = String(text || '');
  const tag = /\[([A-Za-z0-9_]+)\]/.exec(t);
  if (tag && !/^(TARDINESS|HALF)/i.test(tag[1])) {
    const hit = leaveTypes.find((lt) => String(lt.leave_code || '').toLowerCase() === tag[1].toLowerCase());
    if (hit) return { code: hit.leave_code, name: hit.leave_description || hit.leave_code };
  }
  if (/service credit/i.test(t) || /\bSC\b/.test(t)) return { code: 'SC', name: 'Service Credit' };
  if (/compensatory time off|\bCTO\b/i.test(t)) return { code: 'CTO', name: 'Compensatory Time Off' };
  const byName = [...leaveTypes]
    .sort((a, b) => String(b.leave_description || '').length - String(a.leave_description || '').length)
    .find((lt) => lt.leave_description && t.toLowerCase().includes(String(lt.leave_description).toLowerCase()));
  if (byName) return { code: byName.leave_code, name: byName.leave_description };
  if (/vacation leave|\bVL\b/i.test(t)) return { code: 'VL', name: 'Vacation Leave' };
  if (/sick leave|\bSL\b/i.test(t)) return { code: 'SL', name: 'Sick Leave' };
  if (tag) return { code: tag[1], name: tag[1] };
  return { code: null, name: 'Leave credits' };
};

/**
 * Status chips. `kind` is what the filter pills use:
 * created · updated · voided · deleted · approved · deduction · denied · cancelled · submitted · reversal · activity
 */
const STATUS = {
  approved:  { kind: 'approved',  label: 'Approved',  color: '#2E7D32', bg: '#E8F5E9', by: 'Approved by' },
  created:   { kind: 'created',   label: 'Created',   color: '#3949AB', bg: '#E8EAF6', by: 'Entered by' },
  assigned:  { kind: 'created',   label: 'Assigned',  color: '#3949AB', bg: '#E8EAF6', by: 'Assigned by' },
  updated:   { kind: 'updated',   label: 'Updated',   color: '#00838F', bg: '#E0F7FA', by: 'Updated by' },
  voided:    { kind: 'voided',    label: 'Voided',    color: '#8E24AA', bg: '#F3E5F5', by: 'Voided by' },
  deleted:   { kind: 'deleted',   label: 'Deleted',   color: '#C62828', bg: '#FFEBEE', by: 'Deleted by' },
  deducted:  { kind: 'deduction', label: 'Deducted',  color: '#E65100', bg: '#FFF3E0', by: 'Applied by' },
  restored:  { kind: 'deduction', label: 'Restored',  color: '#2E7D32', bg: '#E8F5E9', by: 'Restored by' },
  denied:    { kind: 'denied',    label: 'Denied',    color: '#C62828', bg: '#FFEBEE', by: 'Denied by' },
  cancelled: { kind: 'cancelled', label: 'Cancelled', color: '#757575', bg: '#F5F5F5', by: 'Cancelled by' },
  submitted: { kind: 'submitted', label: 'Requested', color: '#6d2323', bg: 'rgba(109,35,35,0.06)', by: 'Filed by' },
  reversed:  { kind: 'reversal',  label: 'Reversed',  color: '#B71C1C', bg: '#FFEBEE', by: 'Reversed by' },
  commuted:  { kind: 'deduction', label: 'Transferred', color: '#E65100', bg: '#FFF3E0', by: 'Transferred by' },
  filled:    { kind: 'deduction', label: 'Filled',    color: '#E65100', bg: '#FFF3E0', by: 'Filled by' },
  activity:  { kind: 'activity',  label: 'Activity',  color: '#546E7A', bg: '#ECEFF1', by: 'By' },
};
export const STATUS_FILTERS = [
  { kind: 'created', label: 'Created / Assigned' },
  { kind: 'approved', label: 'Approved' },
  { kind: 'deduction', label: 'Deductions' },
  { kind: 'updated', label: 'Updated' },
  { kind: 'voided', label: 'Voided' },
  { kind: 'deleted', label: 'Deleted' },
  { kind: 'reversal', label: 'Reversed' },
  { kind: 'cancelled', label: 'Cancelled' },
  { kind: 'denied', label: 'Denied' },
  { kind: 'submitted', label: 'Requested' },
  { kind: 'activity', label: 'Other' },
];

const splitActor = (message) => {
  const m = /^(.+?) \(([0-9A-Za-z-]+)\) (?=[a-z])/.exec(message);
  return m ? { actorName: m[1].replace(/\s+/g, ' ').trim(), actorNumber: m[2], rest: message.slice(m[0].length) } : { actorName: null, actorNumber: null, rest: message };
};

const parseBalance = (text) => {
  const m = /Balance updated:\s*(.+?)\s*→\s*(.+?)(?:\s*\(([+\-−]\s*[\d.,]+)\s*hrs?\))?\.?\s*$/.exec(text);
  if (!m) return null;
  const hrs = (s) => { const x = /(-?[\d.,]+)\s*hrs?/.exec(s) || /^\s*(-?[\d.,]+)\s*$/.exec(s); return x ? num(x[1]) : null; };
  const from = hrs(m[1]);
  const to = hrs(m[2]);
  const delta = m[3] ? num(m[3].replace('−', '-').replace(/\s/g, '')) : from != null && to != null ? to - from : null;
  return { from, to, delta };
};

/** @returns card object for one log row */
export const buildTransactionCard = (log, leaveTypes = []) => {
  const message = String(log.message || '').trim();
  const { actorName, actorNumber, rest } = splitActor(message);
  const balance = parseBalance(message);
  const tags = [];
  let st = STATUS.activity;
  let title = null;
  let period = null;
  let hours = null;       // signed; + adds to the balance, − takes from it
  let days = null;        // when the message itself says days
  let neutralAmount = false; // show the amount without a +/− colour (voids, deletes)
  let creditText = rest;
  // Plain-language list shown under "Details" (what was voided / removed / reversed)
  let listHeading = null;
  const list = [];
  let m;

  const verbMatch = /^(created|approved|rejected|voided) (leave|service credit|cto) earnings \((-?[\d.,]+) hrs\)(?: \[(\w+)\])?(?: for (\d{4}-\d{1,2}))?/i.exec(rest);

  if (verbMatch) {
    const v = verbMatch[1].toLowerCase();
    const h = num(verbMatch[3]);
    creditText = `${verbMatch[2]} ${verbMatch[4] ? `[${verbMatch[4]}]` : ''}`;
    period = monthLabel(verbMatch[5]);
    hours = h;
    const T = detectCreditType(creditText, leaveTypes).name;
    if (v === 'voided') { st = STATUS.voided; title = `${T} earnings voided`; neutralAmount = true; hours = Math.abs(h); }
    else if (v === 'rejected') { st = STATUS.denied; title = `${T} earnings rejected`; neutralAmount = true; }
    else { st = v === 'approved' ? STATUS.approved : STATUS.created; title = h < 0 ? `${T} adjustment` : `${T} earned`; }
  } else if ((m = /^Recorded attendance salary charge: ([\d.,]+)d \(([\d.,]+) hrs\) for employee \S+ — (\w+) \[(\w+)\] period (\d{4}-\d{1,2})/.exec(rest))) {
    // Not enough credits: the absence / tardiness was charged to salary instead
    const what = /ABSENCE/.test(m[4]) ? 'Absence' : 'Tardiness';
    const isLeaveCode = /^(VL|SL)$/.test(m[3]);
    creditText = isLeaveCode ? `[${m[3]}]` : '';
    st = STATUS.deducted; days = -num(m[1]); period = monthLabel(m[5]); tags.push('Charged to salary');
    title = `${what} charged to salary${isLeaveCode ? ` (${m[3]})` : ''}`;
  } else if ((m = /^voided salary deduction \(([\d.,]+) days, ([\d.,]+) hrs\)(?: \[(.+?)\])? for ([A-Z][a-z]+ \d{4})/.exec(rest))) {
    // A salary deduction taken back (Abstract → Void): kept on record as voided
    creditText = ''; st = STATUS.voided; days = num(m[1]); neutralAmount = true; period = m[4]; tags.push('Charged to salary');
    title = `Salary deduction voided${m[3] ? ` (${m[3]})` : ''}`;
  } else if ((m = /^applied half-day deduction of ([\d.,]+) hrs to (\w+) for .*?\((\d{4}-\d{2}-\d{2})\)/.exec(rest))) {
    creditText = `[${m[2]}]`; st = STATUS.deducted; hours = -num(m[1]); period = dayLabel(m[3]); tags.push('Half-day policy');
    title = `Half-day deduction (${m[2]})`;
  } else if ((m = /^applied tardiness leave deduction \((-?[\d.,]+) hrs\) \[(\w+)\] for (\d{4}-\d{1,2})/.exec(rest))) {
    creditText = `[${m[2]}]`; st = STATUS.deducted; hours = -Math.abs(num(m[1])); period = monthLabel(m[3]); tags.push('Tardiness');
    title = `Tardiness deducted (${m[2]})`;
  } else if ((m = /^applied (service credit|cto) balance deduction \((-?[\d.,]+) hrs\) for (\d{4}-\d{1,2})/i.exec(rest))) {
    creditText = m[1]; st = STATUS.deducted; hours = -Math.abs(num(m[2])); period = monthLabel(m[3]);
    title = `${detectCreditType(m[1]).name} deducted`;
  } else if ((m = /^for employee \S+ — (\w+) \[(\w+)\] period (\d{4}-\d{1,2})\. (Tardiness|Half-day) deduction: ([\d.,]+)d/i.exec(rest))) {
    creditText = `[${m[1]}]`; st = STATUS.deducted; days = -num(m[5]); period = monthLabel(m[3]); tags.push(m[4]);
    title = `${m[4] === 'Tardiness' ? 'Tardiness' : 'Half-day'} deducted (${m[1]})`;
  } else if ((m = /^assigned (.+?) \(([\d.,]+) hrs\) to /.exec(rest))) {
    creditText = m[1]; st = STATUS.assigned; hours = num(m[2]); title = `${detectCreditType(m[1], leaveTypes).name} assigned`;
  } else if ((m = /^applied a deduction to .*?: Deducted ([\d.,]+) hrs \([\d.,]+ days\) from (.+?)(?: for (tardiness|absence|half-day))?, (\w+ \d{4})\./i.exec(rest))) {
    creditText = m[2]; st = STATUS.deducted; hours = -num(m[1]); period = m[4];
    title = `${detectCreditType(m[2], leaveTypes).name} deducted`;
    if (m[3]) tags.push(m[3].charAt(0).toUpperCase() + m[3].slice(1));
  } else if ((m = /^(assigned|updated|voided current period|undo entry) ((?:Non-commutative )?(?:Service Credit|Compensatory Time Off)) for .*?\(record #\d+\)(?: for period (\d{4}-\d{1,2}|[A-Z][a-z]+ \d{4}))?/.exec(rest))) {
    // The period is written "2026-10" by CTO and "October 2026" by Service Credit
    creditText = m[2]; period = /^\d{4}-/.test(m[3] || '') ? monthLabel(m[3]) : (m[3] || null); hours = balance?.delta ?? null;
    const T = m[2];
    if (m[1] === 'assigned') { st = STATUS.assigned; title = `${T} assigned`; }
    else if (m[1] === 'updated') { st = STATUS.updated; title = `${T} updated`; }
    else if (m[1] === 'undo entry') { st = STATUS.voided; title = `${T} entry undone`; }
    else { st = STATUS.voided; title = `${T} period voided`; neutralAmount = true; hours = hours == null ? null : Math.abs(hours); }
  } else if ((m = /^updated (.+?) assignment for .*?\((?:allocated: ([\d.,]+) hrs → ([\d.,]+) hrs|[\d.,]+ hrs post-deduction, [\d.,]+ hrs remaining)\)/.exec(rest))) {
    creditText = m[1]; st = STATUS.updated; title = `${detectCreditType(m[1], leaveTypes).name} updated`;
    hours = m[2] ? num(m[3]) - num(m[2]) : balance?.delta ?? null;
  } else if ((m = /^voided (.+?) period (\d{4}) \/ (\d+) for .*?\(prior remaining ([\d.,]+) hrs\)/.exec(rest))) {
    creditText = m[1]; st = STATUS.voided; title = `${detectCreditType(m[1], leaveTypes).name} period voided`; period = yearPeriodLabel(m[2], m[3]);
    tags.push(`${trimNum(num(m[4]))} hours were left`);
    listHeading = 'Period at the time it was voided';
    list.push(`${hoursText(num(m[4]))} were left on the period`);
  } else if ((m = /^voided (.+?) assignment period for/.exec(rest))) {
    creditText = m[1]; st = STATUS.voided; title = `${detectCreditType(m[1], leaveTypes).name} period voided`;
  } else if ((m = /^rolled back (.+?) (\d{4})(?: \/ (\d+))? for .*?: (\d+) deduction line\(s\), (\d+) earning\(s\), (\d+) half-day decision\(s\) voided/.exec(rest))) {
    creditText = m[1]; st = STATUS.voided; title = `${detectCreditType(m[1], leaveTypes).name} period rolled back`; period = m[3] ? yearPeriodLabel(m[2], m[3]) : m[2];
    if (Number(m[4])) tags.push(`${m[4]} deduction${m[4] === '1' ? '' : 's'} voided`);
    if (Number(m[5])) tags.push(`${m[5]} earning${m[5] === '1' ? '' : 's'} voided`);
    if (Number(m[6])) tags.push(`${m[6]} half-day decision${m[6] === '1' ? '' : 's'} voided`);
    listHeading = 'Voided in this action';
    if (Number(m[4])) list.push(`${plural(m[4], 'deduction')} (absences, tardiness) — credits given back`);
    if (Number(m[5])) list.push(`${plural(m[5], 'earned credit')} — taken back`);
    if (Number(m[6])) list.push(`${plural(m[6], 'half-day decision')}`);
    if (!list.length) list.push('Nothing was posted on this period, so there was nothing to void');
  } else if ((m = /^voided the (.+?) leave fill for (\d{4}-\d{2}-\d{2})(?: \(leave request #\d+\))?\.?(?: Reason: (.+))?/.exec(rest))) {
    creditText = m[1]; st = STATUS.voided; title = `${detectCreditType(m[1], leaveTypes).name} fill voided`; period = dayLabel(m[2]);
    if (m[3]) tags.push(`Reason: ${m[3]}`);
  } else if ((m = /^archived the (\w+) (\d{4}-\d{1,2}) period of .*?\.(?: Reason: (.+))?/.exec(rest))) {
    creditText = `[${m[1]}]`; st = STATUS.voided; title = `${detectCreditType(creditText, leaveTypes).name} period archived`; period = monthLabel(m[2]);
    if (m[3]) tags.push(`Reason: ${m[3]}`);
  } else if ((m = /^voided .*?'s (\d{4}) (.+?) deductions and earnings(?: \(reason: (.+?)\))?/.exec(rest))) {
    creditText = m[2]; st = STATUS.voided; title = `${detectCreditType(m[2], leaveTypes).name} period voided`; period = m[1];
    if (m[3]) tags.push(`Reason: ${m[3]}`);
  } else if ((m = /^deleted (.+?) assignment for/.exec(rest))) {
    creditText = m[1]; st = STATUS.deleted; title = `${detectCreditType(m[1], leaveTypes).name} period deleted`;
    const removed = /\((\d+) already-voided ledger line/.exec(rest);
    if (removed) tags.push(`${removed[1]} voided entr${removed[1] === '1' ? 'y' : 'ies'} removed with it`);
    // "(3 already-voided ledger line(s) were removed with it: HALF_DAY_POLICY -4 h, LEAVE_EARNING -24 h)"
    const removedList = /were removed with it: (.+?)(?:\)|$)/.exec(rest);
    if (removedList) {
      listHeading = 'Already-voided entries that were removed with the period';
      removedList[1].split(/,\s*/).forEach((part) => {
        const e = /^([A-Z_]+)\s+(-?[\d.,]+)\s*h$/.exec(part.trim());
        if (e) list.push(`${entryLabel(e[1])} — ${hoursText(Math.abs(num(e[2])))}`);
      });
    }
  } else if ((m = /^deducted ([\d.,]+) hrs from (.+?) \((\w+)\) balance for .*?(\(HR approval\))?/.exec(rest))) {
    creditText = m[2]; st = STATUS.deducted; hours = -num(m[1]); title = `${detectCreditType(m[2], leaveTypes).name} deducted`;
    if (/HR approval/.test(rest)) tags.push('HR approval');
  } else if ((m = /^restored ([\d.,]+) hrs to (.+?) \((\w+)\) balance/.exec(rest))) {
    creditText = m[2]; st = STATUS.restored; hours = num(m[1]); title = `${detectCreditType(m[2], leaveTypes).name} restored`;
  } else if ((m = /^filled (\d{4}-\d{2}-\d{2}) as (.+?) \((\w+)\) from (.+?)(?: \(leave request #\d+\))?\./.exec(rest))) {
    creditText = m[2]; st = STATUS.filled; title = `${detectCreditType(m[2], leaveTypes).name} filled`; period = dayLabel(m[1]); tags.push(m[4]);
  } else if ((m = /^submitted an? (.+?) request (?:from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \(([\d.]+) day\(s\)\)|on (\d{4}-\d{2}-\d{2}))/.exec(rest))) {
    creditText = m[1]; st = STATUS.submitted; title = `${detectCreditType(m[1], leaveTypes).name} requested`;
    period = m[2] ? (m[2] === m[3] ? dayLabel(m[2]) : `${dayLabel(m[2])} – ${dayLabel(m[3])}`) : dayLabel(m[5]);
    if (m[4]) days = num(m[4]);
    neutralAmount = true;
  } else if ((m = /^cancelled their (.+?) request/.exec(rest))) {
    creditText = m[1]; st = STATUS.cancelled; title = `${detectCreditType(m[1], leaveTypes).name} request cancelled`;
  } else if ((m = /^transferred (.+?) \(([\d.,]+) days\) to Leave Commutation/.exec(rest))) {
    creditText = m[1]; st = STATUS.commuted; days = -num(m[2]); title = `${detectCreditType(m[1], leaveTypes).name} sent to Commutation`; tags.push('Commutation');
  } else if ((m = /leave credits: Reversed (\d{4}) (.+?) \((\w+)\) deductions and earnings: ([\d.,]+) hrs.*? of deductions restored(?:.*?; ([\d.,]+) hrs.*? of earned .*? cancelled)?/.exec(rest))
      || (m = /leave credits: Reversed (\d{4}) (Service Credit) deductions and earnings: ([\d.,]+) hrs/.exec(rest))) {
    creditText = m[2]; st = STATUS.reversed; title = `${detectCreditType(m[2], leaveTypes).name} reversed`; period = `${m[1]}`;
    const restored = num(m[4] ?? m[3]);
    if (restored != null) tags.push(`${trimNum(restored)} hours restored`);
    if (m[5]) tags.push(`${trimNum(num(m[5]))} hours of earned credits cancelled`);
    listHeading = 'What was reversed';
    if (restored != null) list.push(`Deductions given back to the balance — ${hoursText(restored)}`);
    if (m[5]) list.push(`Earned credits cancelled — ${hoursText(num(m[5]))}`);
    const reason = /\(reason: (.+?)\)/.exec(rest);
    if (reason) tags.push(`Reason: ${reason[1]}`);
  } else if ((m = /leave credits: Cancelled earned credits of ([\d.,]+) hrs.*? for (.+?) \((\w+)\), (\w+ \d{4})/.exec(rest))) {
    creditText = m[2]; st = STATUS.cancelled; hours = -num(m[1]); title = `${detectCreditType(m[2], leaveTypes).name} earned credits cancelled`; period = m[4];
  } else if ((m = /^(approved|denied|rejected|cancelled) .*?(leave|request)/i.exec(rest))) {
    const v = m[1].toLowerCase();
    st = v === 'approved' ? STATUS.approved : v === 'cancelled' ? STATUS.cancelled : STATUS.denied;
    title = `Leave request ${v}`;
    creditText = rest;
  } else {
    const first = rest.replace(/\s*Balance updated:.*$/, '').replace(/\s+/g, ' ');
    title = first.length > 70 ? `${first.slice(0, 67)}…` : first;
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }

  // Balance line carries the amount for messages that don't state one
  if (hours == null && days == null && balance?.delta != null && !neutralAmount) hours = balance.delta;

  const type = detectCreditType(creditText, leaveTypes);
  // Whose credits: the first "<Name> (<employee no.>)" after the actor
  const tm = /((?:[A-Z][A-Za-z.'’-]*\s+)*[A-Z][A-Za-z.'’-]*) ?(?:'s)? ?\((\d{5,})\)/.exec(rest);
  const target = tm ? { name: tm[1].replace(/\s+/g, ' ').trim(), number: tm[2] } : null;
  const reasonM = /(?:Reason: |\(reason: )(.+?)\)?\.?\s*(?:Balance updated:|$)/.exec(rest);
  // Whatever the shape of the sentence, a stated reason is visible on the card itself
  if (reasonM && !tags.some((x) => x.startsWith('Reason:'))) tags.push(`Reason: ${reasonM[1].trim()}`);
  const t = log.created_at || log.createdAt || log.timestamp;
  const when = t ? new Date(t) : null;
  return {
    id: log.id,
    kind: st.kind,
    status: st,
    title,
    period,
    hours,
    days,
    neutralAmount,
    tags,
    code: type.code,
    actor: actorName ? `#${actorName}` : null,
    actorNumber,
    actorName,
    target,
    reason: reasonM ? reasonM[1].trim() : null,
    // One plain sentence: "Vacation Leave period deleted for John Bryan R. Aquino."
    summary: `${title}${target && !/\bfor\b/.test(title) ? ` for ${target.name}` : ''}${period && !/^\d{4}$/.test(period) ? ` (${period})` : ''}.`,
    listHeading,
    list,
    by: st.by,
    when: when && !Number.isNaN(when.getTime()) ? when : null,
    balance,
    details: message,
  };
};

/** "+1.000 day" / "−3.250 days" / "+8 hrs" for the unit the dialog is showing. */
export const formatCardAmount = (card, unit = 'days') => {
  let h = card.hours;
  if (h == null && card.days != null) h = card.days * HOURS_PER_DAY;
  if (h == null) return null;
  const sign = card.neutralAmount ? '' : h > 0 ? '+' : h < 0 ? '−' : '';
  const abs = Math.abs(h);
  if (unit === 'hours') return `${sign}${abs.toFixed(3)} ${abs === 1 ? 'hr' : 'hrs'}`;
  const d = abs / HOURS_PER_DAY;
  return `${sign}${d.toFixed(3)} ${d === 1 ? 'day' : 'days'}`;
};

export const formatCardWhen = (card) => {
  if (!card.when) return '';
  return `${card.when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · ${card.when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
};
