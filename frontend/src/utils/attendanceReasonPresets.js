/**
 * Quick-pick reasons for manual attendance edits / fills, grouped for the
 * picker. Every label is ≤ 12 characters so it prints in full as the DTR day tag.
 */
export const ATTENDANCE_REASON_GROUPS = [
  {
    group: 'Punch / Device',
    reasons: [
      'Forgot Punch', 'Missed IN', 'Missed Break', 'Missed OUT', 'Wrong Punch',
      'Double Punch', 'Device Error', 'Scan Failure', 'Device Down', 'Sync Error',
      'No Biometric', 'Late Sync', 'ID Not Read', 'Mismatch',
    ],
  },
  {
    group: 'Power / Network / Calamity',
    reasons: [
      'Power Outage', 'No Internet', 'Typhoon', 'Flood', 'Earthquake', 'Fire',
      'Transport', 'Road Closure', 'Calamity', 'Brownout',
    ],
  },
  {
    group: 'Official Business',
    reasons: [
      'Travel Order', 'Spec. Order', 'Off. Order', 'Official Biz', 'Field Work',
      'Off-campus', 'Seminar', 'Training', 'Workshop', 'Conference', 'Meeting',
      'Orientation', 'Conv. Class', 'Accredit.', 'Inspection', 'Delivery',
      'Errand', 'Court Case', 'Audit', 'Extension', 'Outreach', 'Fieldtrip',
      'Exam Duty', 'Proctoring', 'Enrollment', 'Graduation', 'Foundation',
      'Intramurals', 'Sports Event', 'Committee', 'Board Mtg', 'Research',
      'Benchmarking', 'Procurement', 'Bidding', 'Liaison',
    ],
  },
  {
    group: 'Leave / Absence',
    reasons: [
      'Leave w/ Pay', 'Sick Leave', 'Vacation', 'Force Leave', 'Maternity',
      'Paternity', 'Solo Parent', 'Study Leave', 'Bereavement', 'Emergency',
      'Spec. Leave', 'Medical', 'Clinic Visit', 'Quarantine', 'Comp. Leave',
      'CTO', 'Wellness', 'Birthday', 'Rehab Leave', 'VAWC Leave', 'Calamity Lv',
    ],
  },
  {
    group: 'Work Arrangement',
    reasons: [
      'WFH', 'Remote Work', 'Sched Change', 'Shift Swap', 'Flexi Time',
      'Comp. Week', 'Rest Day', 'Overtime', 'Holiday Work', 'Weekend Duty',
      'Detailed', 'Reassigned', 'Cross-campus', 'Part-time', 'Substitute',
      'Makeup Class', 'Sched Adjust', 'On Duty',
    ],
  },
  {
    group: 'Records / Admin',
    reasons: [
      'HR Approved', 'Superior OK', 'Corrected', 'Late Filing', 'Late Report',
      'Encode Error', 'Data Entry', 'Re-encoded', 'Audit Fix', 'Per Memo',
      'Per Advisory', 'Per Request', 'Verified', 'Attachment', 'Certificate',
      'Per Director', 'Per Dean', 'Dept. Head', 'Dup. Record', 'New Hire',
      'Separation', 'Transfer', 'Probation',
    ],
  },
];

export const ATTENDANCE_REASON_PRESETS = [
  ...new Set(ATTENDANCE_REASON_GROUPS.flatMap((g) => g.reasons)),
];

/** Preset the reason starts with (case-insensitive), or null. Longest match wins. */
export const findLeadingReasonPreset = (reason) => {
  const text = String(reason ?? '').trim().toLowerCase();
  if (!text) return null;
  const hits = ATTENDANCE_REASON_PRESETS.filter((p) => {
    const key = p.toLowerCase();
    return text === key || text.startsWith(`${key} ·`) || text.startsWith(`${key} -`);
  });
  return hits.sort((a, b) => b.length - a.length)[0] || null;
};

/**
 * One word for the DTR so HR can tell at a glance what backs a filled/edited
 * day (e.g. "Special Order 580-2026" → "SO", "Work From Home" → "WFH").
 * The full reason stays in the hover title.
 */
const DTR_REASON_KEYWORDS = [
  [/\bspecial\s+order\b|\bspec\.?\s*order\b|\bS\.?\s?O\.?\s*(no\.?\s*)?\d/i, 'SO'],
  [/\btravel\s+order\b|\bT\.?\s?O\.?\s*(no\.?\s*)?\d/i, 'TO'],
  [/\boff(ice|\.)?\s*order\b|\bO\.?\s?O\.?\s*(no\.?\s*)?\d/i, 'OO'],
  [/\bmemo(randum)?\b|\bper\s+memo\b/i, 'MEMO'],
  [/\bwork\s*from\s*home\b|\bwfh\b|\bremote\b/i, 'WFH'],
  [/\battach(ment|ed)?\b|\bcertificat(e|ion)\b|\bproof\b|\bletter\b/i, 'ATTACHMENT'],
  [/\b(official\s*(biz|business)|seminar|training|workshop|conference|meeting|ceremony|attended|field\s*work|off-campus|outreach|errand)\b/i, 'OB'],
  [/\b(leave|cto|vacation|sick|maternity|paternity)\b/i, 'LEAVE'],
  [/\b(forgot|missed|device|biometric|scan|sync|punch|power|outage|brownout|internet)\b/i, 'CORRECTION'],
];

export const dtrReasonKeyword = (reason) => {
  // "CORRECT: Special Order 638-2026" → judge by what follows the prefix.
  const text = String(reason ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*(correct(ed|ion)?|updated?|revised?)\s*[:\-–]\s*/i, '')
    .trim();
  if (!text) return '';
  const hit = DTR_REASON_KEYWORDS.find(([re]) => re.test(text));
  // Anything that doesn't match a category is treated as a supporting attachment.
  return hit ? hit[1] : 'ATTACHMENT';
};

/**
 * Chip click: replaces the text when it is empty or just another preset,
 * otherwise puts the preset in front of what the user already typed.
 */
export const applyReasonPreset = (current, preset) => {
  const text = String(current ?? '').trim();
  const leading = findLeadingReasonPreset(text);
  if (!text) return preset;
  if (leading && text.toLowerCase() === leading.toLowerCase()) return preset;
  if (leading) return `${preset}${text.slice(leading.length)}`;
  return `${preset} · ${text}`;
};
