import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, IconButton, Typography, alpha } from "@mui/material";
import { ChevronLeft, ChevronRight } from "@mui/icons-material";

// ─── Date helpers (all dates are local "YYYY-MM-DD" strings) ────────────────
export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const parseYmd = (s) => {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

/** Any date-ish value → "YYYY-MM-DD" (or "" when unparseable). */
export const toYmd = (s) => {
  const d = parseYmd(s);
  return d ? ymd(d) : "";
};

export const todayYmd = () => ymd(new Date());

export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};

/** Whole days from a to b (b − a). */
export const diffDays = (a, b) => {
  const da = parseYmd(a);
  const db = parseYmd(b);
  return Math.round(
    (Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) -
      Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) /
      86400000,
  );
};

/** Sunday-first weeks covering the month of `anchor` (4–6 rows). */
export const monthWeeks = (anchor) => {
  const a = parseYmd(anchor);
  const first = new Date(a.getFullYear(), a.getMonth(), 1);
  const daysInMonth = new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate();
  const rows = Math.ceil((first.getDay() + daysInMonth) / 7);
  const start = new Date(a.getFullYear(), a.getMonth(), 1 - first.getDay());
  return Array.from({ length: rows }, (_, w) =>
    Array.from({ length: 7 }, (__, i) =>
      ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i)),
    ),
  );
};

/** Always 6 Sunday-first weeks (42 days) — fixed height, like Google's mini calendar. */
export const sixWeeks = (anchor) => {
  const a = parseYmd(anchor);
  const first = new Date(a.getFullYear(), a.getMonth(), 1);
  const start = new Date(a.getFullYear(), a.getMonth(), 1 - first.getDay());
  return Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (__, i) =>
      ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i)),
    ),
  );
};

export const sameMonth = (a, b) => String(a).slice(0, 7) === String(b).slice(0, 7);

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ─── Month grid layout ──────────────────────────────────────────────────────
const HEADER_H = 28; // date number strip at the top of each cell
const LANE_H = 22; // one event bar + gap
const MORE_H = 20;

/** Assign each event in the week to the first free lane (GCal-style stacking). */
const layoutWeek = (week, events) => {
  const wStart = week[0];
  const wEnd = week[6];
  const inWeek = events
    .filter((e) => e.start <= wEnd && e.end >= wStart)
    .sort(
      (a, b) =>
        a.start.localeCompare(b.start) ||
        diffDays(b.start, b.end) - diffDays(a.start, a.end) ||
        (a.title || "").localeCompare(b.title || ""),
    );
  const laneEnds = [];
  return inWeek.map((ev) => {
    const s = ev.start < wStart ? 0 : diffDays(wStart, ev.start);
    const e = ev.end > wEnd ? 6 : diffDays(wStart, ev.end);
    let lane = laneEnds.findIndex((end) => end < s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(e);
    } else laneEnds[lane] = e;
    return { ev, s, e, lane, contLeft: ev.start < wStart, contRight: ev.end > wEnd };
  });
};

// ─── Event bar ──────────────────────────────────────────────────────────────
const EventBar = ({ seg, top, onPointerDown, dragging }) => {
  const { ev, s, e, contLeft, contRight } = seg;
  const Icon = ev.Icon;
  const outlined = ev.outlined; // e.g. inactive holiday
  const radius = `${contLeft ? 0 : 5}px ${contRight ? 0 : 5}px ${contRight ? 0 : 5}px ${contLeft ? 0 : 5}px`;
  const handle = (side) => (
    <Box
      onPointerDown={(evt) => onPointerDown(evt, ev, side === "left" ? "resize-start" : "resize-end")}
      sx={{
        position: "absolute",
        top: 0,
        bottom: 0,
        [side]: 0,
        width: 7,
        cursor: "ew-resize",
        zIndex: 1,
      }}
    />
  );
  return (
    <Box
      data-event
      title={ev.title}
      onPointerDown={(evt) => onPointerDown(evt, ev, "move")}
      sx={{
        position: "absolute",
        top,
        left: `calc(${(s / 7) * 100}% + ${contLeft ? 0 : 4}px)`,
        width: `calc(${((e - s + 1) / 7) * 100}% - ${(contLeft ? 0 : 4) + (contRight ? 0 : 5)}px)`,
        height: LANE_H - 3,
        display: "flex",
        alignItems: "center",
        gap: 0.5,
        px: 0.75,
        borderRadius: radius,
        // Light tint + colored left edge (no solid fills — easier on the eyes).
        bgcolor: outlined ? "#fff" : alpha(ev.color, ev.draft ? 0.2 : dragging ? 0.22 : 0.13),
        color: ev.color,
        border: outlined || ev.draft ? `1px dashed ${alpha(ev.color, 0.6)}` : "none",
        borderLeft: outlined || ev.draft ? undefined : contLeft ? "none" : `3px solid ${ev.color}`,
        opacity: ev.faded ? 0.6 : 1,
        boxShadow: dragging ? `0 6px 16px ${alpha(ev.color, 0.3)}` : "none",
        zIndex: dragging ? 5 : 2,
        cursor: ev.draft ? "default" : dragging ? "grabbing" : "pointer",
        overflow: "hidden",
        userSelect: "none",
        transition: dragging ? "none" : "background-color 0.12s",
        "&:hover": { bgcolor: outlined ? alpha(ev.color, 0.06) : alpha(ev.color, 0.22) },
      }}
    >
      {!ev.draft && !contLeft && handle("left")}
      {Icon && <Icon sx={{ fontSize: 12, flexShrink: 0, opacity: 0.9 }} />}
      {ev.timeLabel && (
        <Box component="span" sx={{ fontSize: "0.66rem", fontWeight: 500, opacity: 0.9, flexShrink: 0 }}>
          {ev.timeLabel}
        </Box>
      )}
      <Box
        component="span"
        sx={{
          fontSize: "0.72rem",
          fontWeight: 600,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          textDecoration: ev.strike ? "line-through" : "none",
        }}
      >
        {ev.title || "(No title)"}
      </Box>
      {!ev.draft && !contRight && handle("right")}
    </Box>
  );
};

// ─── Month grid ─────────────────────────────────────────────────────────────
/**
 * Big Google-Calendar-style month view.
 *
 * events: [{ id, start, end, title, color, Icon, timeLabel, faded, outlined, draft }]
 * onCreateRange(start, end, point)   click or drag across empty days
 * onEventClick(event, point)         click without dragging
 * onEventChange(event, start, end)   after a move or edge-resize
 * onMoreClick(date, point)           "+N more"
 */
export const MonthGrid = ({
  anchor,
  events,
  accent,
  selection,
  onCreateRange,
  onEventClick,
  onEventChange,
  onMoreClick,
}) => {
  const weeks = useMemo(() => monthWeeks(anchor), [anchor]);
  const today = todayYmd();
  const rowRefs = useRef([]);
  const gridRef = useRef(null);
  const [gridH, setGridH] = useState(null);

  // Measure the week-rows container (it is never re-created, unlike the rows,
  // which are keyed by date and replaced on every month change — watching a
  // removed row reported 0 height and hid every bar behind "N more").
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([entry]) => setGridH(entry.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Rows share the height equally (each is at least 92px tall).
  const rowH = gridH ? Math.max(92, gridH / weeks.length - 1) : 120;
  const lanesFit = Math.max(1, Math.floor((rowH - HEADER_H - 2) / LANE_H));

  // ── Pointer interactions (create / move / resize) ──────────────────────
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);
  dragRef.current = drag;
  const cb = useRef({});
  cb.current = { onCreateRange, onEventClick, onEventChange };

  const dateFromPoint = (x, y) => {
    const rows = rowRefs.current.slice(0, weeks.length);
    for (let w = 0; w < rows.length; w++) {
      const r = rows[w]?.getBoundingClientRect();
      if (!r) continue;
      const isLast = w === rows.length - 1;
      if ((w === 0 && y < r.top) || (y >= r.top && y < r.bottom) || (isLast && y >= r.bottom)) {
        const col = Math.min(6, Math.max(0, Math.floor((x - r.left) / (r.width / 7))));
        return weeks[w][col];
      }
    }
    return null;
  };

  const startCreate = (evt, date) => {
    if (evt.button !== 0 || !onCreateRange) return;
    evt.preventDefault();
    setDrag({ mode: "create", anchor: date, current: date });
  };

  const startEventDrag = (evt, ev, mode) => {
    if (evt.button !== 0 || ev.draft) return;
    evt.preventDefault();
    evt.stopPropagation();
    const at = dateFromPoint(evt.clientX, evt.clientY) || ev.start;
    setDrag({ mode, ev, grab: at, current: at });
  };

  const active = !!drag;
  useEffect(() => {
    if (!active) return undefined;
    const move = (e) => {
      const d = dateFromPoint(e.clientX, e.clientY);
      if (d) setDrag((p) => (p && p.current !== d ? { ...p, current: d } : p));
    };
    const up = (e) => {
      const p = dragRef.current;
      setDrag(null);
      if (!p) return;
      const point = { x: e.clientX, y: e.clientY };
      if (p.mode === "create") {
        const [lo, hi] = p.anchor <= p.current ? [p.anchor, p.current] : [p.current, p.anchor];
        cb.current.onCreateRange?.(lo, hi, point);
        return;
      }
      const next = previewRange(p);
      if (next.start !== p.ev.start || next.end !== p.ev.end) {
        cb.current.onEventChange?.(p.ev, next.start, next.end);
      } else if (p.mode === "move") {
        cb.current.onEventClick?.(p.ev, point);
      }
    };
    const cancel = (e) => e.key === "Escape" && setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", cancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const previewRange = (p) => {
    const { ev } = p;
    if (p.mode === "move") {
      const delta = diffDays(p.grab, p.current);
      return { start: addDays(ev.start, delta), end: addDays(ev.end, delta) };
    }
    if (p.mode === "resize-end") {
      return { start: ev.start, end: p.current < ev.start ? ev.start : p.current };
    }
    return { start: p.current > ev.end ? ev.end : p.current, end: ev.end };
  };

  // Events with the one being dragged shifted to its preview position.
  const shown = useMemo(() => {
    if (!drag || drag.mode === "create") return events;
    const next = previewRange(drag);
    return events.map((e) => (e.id === drag.ev.id ? { ...e, ...next, _dragging: true } : e));
  }, [events, drag]);

  const highlight =
    drag?.mode === "create"
      ? drag.anchor <= drag.current
        ? { start: drag.anchor, end: drag.current }
        : { start: drag.current, end: drag.anchor }
      : selection;

  return (
    <Box
      sx={{
        height: "100%",
        fontFamily: (t) => t.typography.fontFamily,
        display: "flex",
        flexDirection: "column",
        userSelect: "none",
        cursor: drag?.mode?.startsWith("resize") ? "ew-resize" : drag?.mode === "move" ? "grabbing" : "default",
      }}
    >
      {/* Weekday header */}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", borderBottom: "1px solid rgba(0,0,0,0.08)", flexShrink: 0 }}>
        {WEEKDAYS.map((d, i) => (
          <Typography
            key={d}
            sx={{
              py: 0.75,
              textAlign: "center",
              fontSize: "0.66rem",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: i === 0 || i === 6 ? alpha(accent, 0.55) : "#6b6b6b",
            }}
          >
            {d}
          </Typography>
        ))}
      </Box>

      {/* Week rows */}
      <Box ref={gridRef} sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {weeks.map((week, w) => {
          const segs = layoutWeek(week, shown);
          const maxLane = segs.reduce((m, sg) => Math.max(m, sg.lane + 1), 0);
          const lanesShown = maxLane > lanesFit ? Math.max(0, Math.floor((rowH - HEADER_H - MORE_H - 2) / LANE_H)) : lanesFit;
          const hiddenPerDay = week.map(
            (_, i) => segs.filter((sg) => sg.lane >= lanesShown && sg.s <= i && sg.e >= i).length,
          );
          return (
            <Box
              key={week[0]}
              ref={(el) => (rowRefs.current[w] = el)}
              sx={{
                position: "relative",
                flex: 1,
                minHeight: 92,
                display: "grid",
                gridTemplateColumns: "repeat(7, 1fr)",
                borderBottom: w === weeks.length - 1 ? "none" : "1px solid rgba(0,0,0,0.08)",
              }}
            >
              {week.map((date, i) => {
                const inMonth = sameMonth(date, anchor);
                const isToday = date === today;
                const selected = highlight && date >= highlight.start && date <= highlight.end;
                const d = parseYmd(date);
                const label = d.getDate() === 1 ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : d.getDate();
                return (
                  <Box
                    key={date}
                    onPointerDown={(e) => startCreate(e, date)}
                    sx={{
                      borderRight: i === 6 ? "none" : "1px solid rgba(0,0,0,0.08)",
                      bgcolor: selected ? alpha(accent, 0.1) : inMonth ? "#fff" : "#fafafa",
                      cursor: onCreateRange ? "pointer" : "default",
                      transition: "background-color 0.1s",
                      "&:hover": { bgcolor: selected ? alpha(accent, 0.12) : alpha(accent, 0.03) },
                    }}
                  >
                    <Box sx={{ height: HEADER_H, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Box
                        component="span"
                        sx={{
                          minWidth: 24,
                          height: 24,
                          px: d.getDate() === 1 ? 0.75 : 0,
                          borderRadius: 999,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: "0.74rem",
                          fontWeight: isToday ? 700 : 500,
                          color: isToday ? "#fff" : inMonth ? "#3c4043" : "#a0a0a0",
                          bgcolor: isToday ? accent : "transparent",
                        }}
                      >
                        {label}
                      </Box>
                    </Box>
                  </Box>
                );
              })}

              {segs
                .filter((sg) => sg.lane < lanesShown)
                .map((sg) => (
                  <EventBar
                    key={`${sg.ev.id}-${week[0]}`}
                    seg={sg}
                    top={HEADER_H + sg.lane * LANE_H}
                    onPointerDown={startEventDrag}
                    dragging={!!sg.ev._dragging}
                  />
                ))}

              {hiddenPerDay.map((n, i) =>
                n > 0 ? (
                  <Box
                    key={`more-${week[i]}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => onMoreClick?.(week[i], { x: e.clientX, y: e.clientY })}
                    sx={{
                      position: "absolute",
                      top: HEADER_H + lanesShown * LANE_H,
                      left: `calc(${(i / 7) * 100}% + 4px)`,
                      width: `calc(${100 / 7}% - 9px)`,
                      height: MORE_H - 2,
                      px: 0.75,
                      display: "flex",
                      alignItems: "center",
                      borderRadius: "5px",
                      fontSize: "0.7rem",
                      fontWeight: 700,
                      color: "#3c4043",
                      cursor: "pointer",
                      zIndex: 2,
                      "&:hover": { bgcolor: "rgba(0,0,0,0.06)" },
                    }}
                  >
                    {n} more
                  </Box>
                ) : null,
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};

// ─── Mini calendar (sidebar) ────────────────────────────────────────────────
export const MiniCalendar = ({ anchor, selected, events, accent, onSelect }) => {
  const [month, setMonth] = useState(anchor);
  useEffect(() => setMonth(anchor), [anchor]);
  const weeks = useMemo(() => sixWeeks(month), [month]);
  const today = todayYmd();
  const busy = useMemo(() => {
    const set = new Set();
    const first = weeks[0][0];
    const last = weeks[weeks.length - 1][6];
    events.forEach((e) => {
      if (e.end < first || e.start > last) return;
      for (let d = e.start < first ? first : e.start; d <= e.end && d <= last; d = addDays(d, 1)) set.add(d);
    });
    return set;
  }, [events, weeks]);
  const shift = (n) => {
    const d = parseYmd(month);
    setMonth(ymd(new Date(d.getFullYear(), d.getMonth() + n, 1)));
  };

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5, pl: 0.75 }}>
        <Typography sx={{ fontSize: "0.8rem" }}>
          <Box component="span" sx={{ fontWeight: 800, color: accent }}>
            {parseYmd(month).toLocaleDateString("en-US", { month: "long" })}
          </Box>{" "}
          <Box component="span" sx={{ fontWeight: 800, color: accent }}>
            {parseYmd(month).getFullYear()}
          </Box>
        </Typography>
        <Box>
          <IconButton size="small" onClick={() => shift(-1)} aria-label="Previous month" sx={{ p: 0.4 }}>
            <ChevronLeft sx={{ fontSize: 18 }} />
          </IconButton>
          <IconButton size="small" onClick={() => shift(1)} aria-label="Next month" sx={{ p: 0.4 }}>
            <ChevronRight sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>
      </Box>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", rowGap: 0.25 }}>
        {WEEKDAYS.map((d) => (
          <Typography key={d} sx={{ textAlign: "center", fontSize: "0.6rem", fontWeight: 600, color: "#8a8a8a" }}>
            {d[0]}
          </Typography>
        ))}
        {weeks.flat().map((date) => {
          const isToday = date === today;
          const isSel = date === selected;
          const inMonth = sameMonth(date, month);
          return (
            <Box
              key={date}
              component="button"
              type="button"
              onClick={() => onSelect(date)}
              sx={{
                position: "relative",
                mx: "auto",
                width: 26,
                height: 26,
                p: 0,
                border: 0,
                borderRadius: "50%",
                fontFamily: (t) => t.typography.fontFamily,
                fontSize: "0.68rem",
                fontWeight: isToday || isSel ? 700 : 500,
                cursor: "pointer",
                color: isToday ? "#fff" : isSel ? accent : inMonth ? "#3c4043" : "#b0b0b0",
                bgcolor: isToday ? accent : isSel ? alpha(accent, 0.14) : "transparent",
                "&:hover": { bgcolor: isToday ? accent : alpha(accent, 0.08) },
              }}
            >
              {parseYmd(date).getDate()}
              {busy.has(date) && !isToday && (
                <Box
                  component="span"
                  sx={{
                    position: "absolute",
                    bottom: 2,
                    left: "50%",
                    transform: "translateX(-50%)",
                    width: 3,
                    height: 3,
                    borderRadius: "50%",
                    bgcolor: alpha(accent, inMonth ? 0.7 : 0.35),
                  }}
                />
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
