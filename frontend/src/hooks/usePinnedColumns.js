import { useLayoutEffect, useRef, useState } from 'react';

const sameLefts = (a, b, keys) => keys.every((k) => a[k] === b[k]);

/** The columns every payroll table pins, in table order. */
export const PINNED_PAYROLL_COLUMNS = [
  'checkbox',
  'department',
  'employeeNumber',
  'name',
];

/** Header labels used across the payroll tables → pinned column key. */
export const PINNED_PAYROLL_HEADER_KEYS = {
  Department: 'department',
  'Employee Number': 'employeeNumber',
  'Employee #': 'employeeNumber',
  Name: 'name',
};

/**
 * Pins table columns to the left edge while the table scrolls sideways, the
 * way the payroll tables pin Checkbox / Department / Employee Number / Name.
 *
 * `keys` lists the pinned columns in table order. Each column's `left` is the
 * measured width of the pinned columns before it, so they stack flush while
 * the unpinned columns between them slide underneath.
 *
 * The scroll container must be the nearest ancestor with overflow — a
 * TableContainer between it and the table needs `overflow: 'visible'`.
 *
 *   const pin = usePinnedColumns(['checkbox', 'department', 'employeeNumber', 'name']);
 *   <TableCell ref={pin.headerRef('name')} sx={{ ...pin.headerSx('name') }} />
 *   <TableCell sx={{ ...pin.bodySx('name', rowBg, hoverBg) }} />
 */
export default function usePinnedColumns(keys) {
  const refs = useRef({});
  const [lefts, setLefts] = useState({});

  // Runs after every render: the table can mount later (view toggles, loading)
  // and widths change with the data shown.
  useLayoutEffect(() => {
    const els = keys.map((k) => refs.current[k]);
    if (els.some((el) => !el)) return undefined;
    const measure = () => {
      const next = {};
      let acc = 0;
      keys.forEach((k, i) => {
        next[k] = acc;
        acc += els[i].offsetWidth;
      });
      setLefts((prev) => (sameLefts(prev, next, keys) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    els.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  });

  const lastKey = keys[keys.length - 1];

  /** Callback ref for a pinned column's header cell (used for measuring). */
  const headerRef = (key) => (el) => {
    refs.current[key] = el;
  };

  /** Header cells already have the theme's opaque header background. */
  const headerSx = (key) => ({
    position: 'sticky',
    left: lefts[key] ?? 0,
    zIndex: 3,
    ...(key === lastKey && { boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.35)' }),
  });

  /**
   * Body cells get a white base with the row tint layered on top, so they stay
   * opaque over the scrolled cells while matching row striping and hover.
   */
  const bodySx = (key, rowBg = '#ffffff', hoverBg = rowBg) => ({
    position: 'sticky',
    left: lefts[key] ?? 0,
    zIndex: 2,
    backgroundColor: '#fff',
    backgroundImage: `linear-gradient(${rowBg}, ${rowBg})`,
    'tr:hover > &': {
      backgroundImage: `linear-gradient(${hoverBg}, ${hoverBg})`,
    },
    ...(key === lastKey && { boxShadow: 'inset -1px 0 0 rgba(0,0,0,0.08)' }),
  });

  return { headerRef, headerSx, bodySx };
}
