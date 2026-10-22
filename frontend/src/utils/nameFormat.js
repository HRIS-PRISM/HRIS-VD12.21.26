// Single source of truth for how employee names are displayed:
//   "LASTNAME, FirstName M. Ext"
// Casing is normalized at display time, so records saved in all-lowercase or
// ALL CAPS still render consistently.

const SUFFIX_RE = /^(jr|sr)\.?$/i;
const ROMAN_RE = /^(ii|iii|iv|v|vi)$/i;

export const titleCaseName = (s) =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());

export const formatNameExtension = (ext) => {
  const v = String(ext || '').trim();
  if (!v) return '';
  if (SUFFIX_RE.test(v)) return `${titleCaseName(v.replace(/\.$/, ''))}.`;
  if (ROMAN_RE.test(v)) return v.toUpperCase();
  return titleCaseName(v);
};

export const formatMiddleName = (middle, { initialOnly = true } = {}) => {
  const v = String(middle || '').trim();
  if (!v) return '';
  const letters = v.replace(/\./g, '').trim();
  if (!letters) return '';
  if (initialOnly) return `${letters.charAt(0).toUpperCase()}.`;
  return letters.length === 1
    ? `${letters.toUpperCase()}.`
    : titleCaseName(letters);
};

/**
 * @param {object} p  { lastName, firstName, middleName, nameExtension }
 * @param {object} opts { initialOnly: true => middle shown as initial }
 */
export const formatEmployeeName = (p = {}, opts = {}) => {
  const last = String(p.lastName || p.surname || p.familyName || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  const first = titleCaseName(p.firstName || p.givenName || '');
  const middle = formatMiddleName(p.middleName || p.middleInitial, opts);
  const ext = formatNameExtension(p.nameExtension);
  const given = [first, middle, ext].filter(Boolean).join(' ');
  if (last && given) return `${last}, ${given}`;
  return last || given;
};

export default formatEmployeeName;
