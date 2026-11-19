/**
 * Joint "Job Order" option for Employment Category filters.
 * It sits inside its parent group (e.g. "Non-Academic | Job Order") with the
 * Graduate / Undergraduate types listed right below it, so one pick selects both.
 */
const JOB_ORDER_NAME = /\bjob[\s-]*order\b/i;

/** True for "Job Order - Graduate", "Non-Academic | Job Order - Undergraduate", "JO ..." etc. */
export const isJobOrderLabel = (...names) =>
  names.some((n) => {
    const s = String(n ?? '').trim();
    return Boolean(s) && (JOB_ORDER_NAME.test(s) || /^j[o0]$/i.test(s));
  });

/** "Non-Academic | Job Order - Graduate" -> "Non-Academic | Job Order"; '' when not Job Order. */
export const jobOrderGroupOf = (label) => {
  if (!isJobOrderLabel(label)) return '';
  const parts = String(label).split('|');
  return parts.length > 1 ? `${parts[0].trim()} | Job Order` : 'Job Order';
};

/** Label-based filters: exact label, or any Job Order label under the chosen joint group. */
export const matchesCategoryLabel = (label, filterValue) =>
  Boolean(filterValue) &&
  (label === filterValue ||
    (Boolean(label) && jobOrderGroupOf(label) === filterValue));

/** Id-based filters: `list` is [{ id, label }]. */
export const matchesCategoryId = (categoryId, filterValue, list) => {
  if (String(categoryId ?? '') === String(filterValue)) return true;
  const c = (list || []).find((x) => String(x.id) === String(categoryId ?? ''));
  return Boolean(c) && jobOrderGroupOf(c.label) === filterValue;
};

/**
 * Orders filter options so each Job Order group entry comes first with its
 * Graduate / Undergraduate types right below it.
 * Returns [{ key, value, label, isJobOrderGroup, isJobOrderChild, item }].
 */
export const buildCategoryOptions = (items, getLabel = (x) => x) => {
  const out = [];
  const emitted = new Set();
  (items || []).forEach((item) => {
    const label = getLabel(item);
    const group = jobOrderGroupOf(label);
    if (!group) {
      out.push({ key: label, value: label, label, item });
      return;
    }
    if (emitted.has(group)) return;
    emitted.add(group);
    out.push({ key: `jo:${group}`, value: group, label: group, isJobOrderGroup: true });
    (items || []).forEach((child) => {
      const cl = getLabel(child);
      if (jobOrderGroupOf(cl) === group) {
        out.push({ key: cl, value: cl, label: cl, isJobOrderChild: true, item: child });
      }
    });
  });
  return out;
};

/**
 * Same ordering as buildCategoryOptions, but each entry keeps the original
 * item's fields (colorHex, id, ...) so existing menu markup can be reused.
 * Adds `isGroup` (the joint Job Order row) and `isChild` (types listed below it).
 */
export const jobOrderFilterItems = (items, getLabel = (x) => x.label) => {
  const opts = buildCategoryOptions(items, getLabel);
  return opts.map((o) => {
    if (o.isJobOrderGroup) {
      const first = (items || []).find((i) => jobOrderGroupOf(getLabel(i)) === o.value);
      return { ...(first || {}), id: o.value, label: o.value, isGroup: true };
    }
    return { ...(o.item || {}), label: o.label, isChild: Boolean(o.isJobOrderChild) };
  });
};

/** Menu item styling for the joint row (bold) and its children (indented). */
export const jobOrderItemSx = (item) => ({
  ...(item?.isGroup ? { fontWeight: 700 } : {}),
  ...(item?.isChild ? { pl: 4 } : {}),
});

/**
 * For grouped (type-config) menus: non-Job-Order types first, then a marker row
 * ({ __jobOrderRow: true }) followed by the Job Order types listed beneath it.
 */
export const withJobOrderRow = (items, getName = (t) => t.typeName) => {
  const jo = (items || []).filter((t) => isJobOrderLabel(getName(t)));
  const rest = (items || []).filter((t) => !isJobOrderLabel(getName(t)));
  return jo.length ? [...rest, { __jobOrderRow: true }, ...jo] : rest;
};
