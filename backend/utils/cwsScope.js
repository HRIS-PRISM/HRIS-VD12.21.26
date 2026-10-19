/**
 * Compressed-week adjustment scope stored on holiday / suspensions rows.
 * Value is a comma list of attendance module keys; null means "off".
 * Keys match MODULE_TYPES in frontend/src/utils/halfDayReview.js.
 */
const CWS_MODULE_KEYS = ['NON_TEACHING', 'DESIGNATED_40HRS', 'FACULTY_30HRS'];

/** Accepts "A,B", ["A","B"], or a JSON array string; returns "A,B" or null. */
function parseCwsScopeField(value) {
  if (value == null) return null;
  let list = value;
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    if (s.startsWith('[')) {
      try {
        list = JSON.parse(s);
      } catch {
        list = s.split(',');
      }
    } else {
      list = s.split(',');
    }
  }
  if (!Array.isArray(list)) return null;
  const picked = CWS_MODULE_KEYS.filter((k) =>
    list.some((v) => String(v).trim().toUpperCase() === k),
  );
  return picked.length ? picked.join(',') : null;
}

module.exports = { CWS_MODULE_KEYS, parseCwsScopeField };
