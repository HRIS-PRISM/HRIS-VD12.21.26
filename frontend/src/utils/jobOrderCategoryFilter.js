/**
 * Joint "Job Order (All)" option for every Employment Category filter.
 * Job Order - Graduate and Job Order - Undergraduate are the same Job Order
 * category, so one option selects both (and any Job Order type added later).
 */
// Doubles as the display text, so chips / export headers read naturally.
export const JOB_ORDER_ALL = 'Job Order (All)';
export const JOB_ORDER_ALL_LABEL = JOB_ORDER_ALL;

const JOB_ORDER_NAME = /\bjob[\s-]*order\b/i;

/** True for "Job Order - Graduate", "Non-Academic | Job Order - Undergraduate", "JO ..." etc. */
export const isJobOrderLabel = (...names) =>
  names.some((n) => {
    const s = String(n ?? '').trim();
    return Boolean(s) && (JOB_ORDER_NAME.test(s) || /^j[o0]$/i.test(s));
  });

/** Whether the filter list needs the joint option (at least one Job Order category exists). */
export const hasJobOrderCategory = (labels) =>
  (labels || []).some((l) => isJobOrderLabel(l));

/** Label-based filters: exact label match, or any Job Order label for the joint option. */
export const matchesCategoryLabel = (label, filterValue) =>
  filterValue === JOB_ORDER_ALL
    ? isJobOrderLabel(label)
    : label === filterValue;

/** Id-based filters: `list` is [{ id, label }]; the joint option matches every Job Order id. */
export const matchesCategoryId = (categoryId, filterValue, list) => {
  if (filterValue === JOB_ORDER_ALL) {
    return (list || []).some(
      (c) => String(c.id) === String(categoryId ?? '') && isJobOrderLabel(c.label),
    );
  }
  return String(categoryId ?? '') === String(filterValue);
};
