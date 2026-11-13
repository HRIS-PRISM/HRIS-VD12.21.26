import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  IconButton,
  MenuItem,
  Select,
  Tooltip,
  Typography,
} from '@mui/material';
import { Close, Download, ZoomIn, ZoomOut } from '@mui/icons-material';

// Preview of the Appendix 33 workbook exactly as the download will open in Excel.
// The server builds the real .xlsm, recalculates it and sends every visible sheet as
// a grid (backend/services/payrollTemplate/previewAppendix33.js); this dialog draws
// that grid the way Excel does: column widths, row heights, merges, fonts, fills,
// borders, gridlines, number formats, text spilling into empty neighbours, "####"
// for numbers that do not fit, and the sheet tabs along the bottom.

const XL_GREEN = '#217346';
const HEADER_BG = '#f3f3f3';
const HEADER_LINE = '#d4d4d4';
const GRID_LINE = '#e1e1e1';
const COL_HEAD_H = 22;
const ROW_HEAD_W = 46;
const ZOOMS = [50, 60, 75, 90, 100, 110, 125, 150, 175, 200];

const colLetter = (index) => {
  let n = index;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

let measureCtx = null;
const fontCss = (st) =>
  `${st.i ? 'italic ' : ''}${st.b ? 'bold ' : ''}${(st.size || 11) * (4 / 3)}px "${st.font || 'Calibri'}", serif`;
const textWidth = (text, st) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = fontCss(st);
  return measureCtx.measureText(text).width;
};

/** Excel's maximum digit width (px) for the workbook's default font. */
export const maxDigitWidth = (font) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = fontCss(font);
  let w = 0;
  for (let d = 0; d <= 9; d++) w = Math.max(w, measureCtx.measureText(String(d)).width);
  return Math.max(5, Math.round(w));
};

const BORDER_W = { thin: 1, hair: 1, dotted: 1, dashed: 1, dashDot: 1, dashDotDot: 1, medium: 2, mediumDashed: 2, mediumDashDot: 2, mediumDashDotDot: 2, slantDashDot: 2, thick: 3, double: 3 };
const BORDER_DASH = { hair: '1 1', dotted: '1 2', dashed: '3 2', dashDot: '4 2 1 2', dashDotDot: '4 2 1 2 1 2', mediumDashed: '6 3', mediumDashDot: '6 3 2 3', mediumDashDotDot: '6 3 2 3 2 3', slantDashDot: '6 2 2 2' };

/** Pixel geometry and draw lists for one sheet. */
function layoutSheet(sheet, mdw) {
  const colPx = (w) => Math.trunc(((256 * w + Math.trunc(128 / mdw)) / 256) * mdw);
  const xs = [0];
  const ws = [0];
  let x = 0;
  sheet.cols.forEach((col, i) => {
    const w = col.hidden ? 0 : colPx(col.w);
    xs[i + 1] = x;
    ws[i + 1] = w;
    x += w;
  });
  const width = x;
  const ys = [0];
  const hs = [0];
  let y = 0;
  sheet.rows.forEach((row, i) => {
    const h = row.hidden ? 0 : Math.round(row.h * (4 / 3));
    ys[i + 1] = y;
    hs[i + 1] = h;
    y += h;
  });
  const height = y;
  const nCols = sheet.cols.length;
  const nRows = sheet.rows.length;

  const mergeAt = new Map();
  const mergeOf = new Map();
  sheet.merges.forEach((m) => {
    mergeAt.set(`${m.r1},${m.c1}`, m);
    for (let r = m.r1; r <= Math.min(m.r2, nRows); r++) {
      for (let c = m.c1; c <= Math.min(m.c2, nCols); c++) mergeOf.set(`${r},${c}`, m);
    }
  });
  const box = (r, c) => {
    const m = mergeAt.get(`${r},${c}`);
    if (!m) return { x: xs[c], y: ys[r], w: ws[c], h: hs[r] };
    const c2 = Math.min(m.c2, nCols);
    const r2 = Math.min(m.r2, nRows);
    return { x: xs[c], y: ys[r], w: xs[c2] + ws[c2] - xs[c], h: ys[r2] + hs[r2] - ys[r] };
  };

  const byKey = new Map();
  sheet.cells.forEach((cell) => byKey.set(`${cell[0]},${cell[1]}`, cell));
  const hasText = (r, c) => {
    const cell = byKey.get(`${r},${c}`);
    return Boolean(cell && cell[3] !== undefined && cell[3] !== '');
  };

  const fills = [];
  const texts = [];
  const lines = new Map(); // `${dir}|${pos}|${style}|${color}` -> [[from, to]]
  const addLine = (dir, pos, from, to, side) => {
    const key = `${dir}|${pos}|${side.style}|${side.color}`;
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push([from, to]);
  };

  sheet.cells.forEach(([r, c, si, text, kind]) => {
    if (r > nRows || c > nCols || sheet.rows[r - 1].hidden || sheet.cols[c - 1].hidden) return;
    const st = sheet.styles[si] || {};
    const merge = mergeOf.get(`${r},${c}`);
    const isTopLeft = !merge || (merge.r1 === r && merge.c1 === c);

    if (st.fill && isTopLeft) fills.push({ ...box(r, c), color: st.fill });

    if (st.border) {
      const b = st.border;
      const left = xs[c];
      const right = xs[c] + ws[c];
      const top = ys[r];
      const bottom = ys[r] + hs[r];
      // Edges inside a merged block are not drawn.
      const inside = (dr, dc) => merge && mergeOf.get(`${r + dr},${c + dc}`) === merge;
      if (b.l && !inside(0, -1)) addLine('v', left, top, bottom, b.l);
      if (b.r && !inside(0, 1)) addLine('v', right, top, bottom, b.r);
      if (b.t && !inside(-1, 0)) addLine('h', top, left, right, b.t);
      if (b.b && !inside(1, 0)) addLine('h', bottom, left, right, b.b);
    }

    if (!isTopLeft || text === undefined || text === '') return;
    const bx = box(r, c);
    let shown = text;
    let ha = st.ha || 'general';
    if (ha === 'general') ha = kind === 'n' ? 'right' : kind === 'b' || kind === 'e' ? 'center' : 'left';
    if (ha === 'centerContinuous' || ha === 'distributed' || ha === 'justify') ha = 'center';
    if (ha === 'fill') ha = 'left';
    const wrap = Boolean(st.wrap);
    if (!wrap) shown = shown.replace(/\r?\n/g, ' ');
    const pad = 3 + (st.indent ? st.indent * mdw * 1.5 : 0);
    const rotated = Boolean(st.rot);

    let left = bx.x;
    let w = bx.w;
    let scale = 1;
    if (!wrap && !rotated) {
      const need = textWidth(shown, st) + pad * 2 - 2;
      if (need > bx.w + 0.5) {
        if (kind === 'n') {
          if (st.shrink) scale = Math.max(0.4, bx.w / need);
          else {
            const hashW = textWidth('#', st) || 7;
            shown = '#'.repeat(Math.max(1, Math.floor((bx.w - 2) / hashW)));
            ha = 'center';
          }
        } else if (st.shrink) {
          scale = Math.max(0.4, bx.w / need);
        } else if (!merge) {
          // Text spills into empty neighbours on the side(s) it is aligned away from.
          const free = (cc) => cc >= 1 && cc <= nCols && !hasText(r, cc) && !mergeOf.has(`${r},${cc}`);
          if (ha === 'left') {
            let cc = c + 1;
            while (w < need && free(cc)) { w += ws[cc]; cc += 1; }
          } else if (ha === 'right') {
            let cc = c - 1;
            while (w < need && free(cc)) { w += ws[cc]; left -= ws[cc]; cc -= 1; }
          } else {
            let lc = c - 1;
            let rc = c + 1;
            while (w < need && (free(lc) || free(rc))) {
              const extra = (need - w) / 2;
              let grew = false;
              if (free(lc)) { left -= Math.min(ws[lc], extra); w += Math.min(ws[lc], extra); lc -= 1; grew = true; }
              if (free(rc)) { w += Math.min(ws[rc], extra); rc += 1; grew = true; }
              if (!grew) break;
            }
          }
        }
      }
    }
    texts.push({ key: `${r},${c}`, x: left, y: bx.y, w, h: bx.h, text: shown, st, ha, wrap, pad, scale, kind });
  });

  // Join collinear border pieces into runs so a sheet draws a few hundred lines.
  const borderRuns = [];
  lines.forEach((segs, key) => {
    const [dir, pos, style, color] = key.split('|');
    segs.sort((a, b) => a[0] - b[0]);
    let [s0, e0] = segs[0];
    for (let i = 1; i < segs.length; i++) {
      const [s, e] = segs[i];
      if (s <= e0 + 0.5) e0 = Math.max(e0, e);
      else { borderRuns.push({ dir, pos: Number(pos), from: s0, to: e0, style, color }); [s0, e0] = [s, e]; }
    }
    borderRuns.push({ dir, pos: Number(pos), from: s0, to: e0, style, color });
  });
  borderRuns.sort((a, b) => (BORDER_W[a.style] || 1) - (BORDER_W[b.style] || 1));

  const anchorX = (a) => xs[Math.min(a.c, nCols)] + a.cOff;
  const anchorY = (a) => ys[Math.min(a.r, nRows)] + a.rOff;
  const pictures = (sheet.pictures || [])
    .filter((p) => p.from.c <= nCols && p.from.r <= nRows)
    .map((p, i) => {
      const px = anchorX(p.from);
      const py = anchorY(p.from);
      const pw = p.to && p.to.c <= nCols ? anchorX(p.to) - px : p.w;
      const ph = p.to && p.to.r <= nRows ? anchorY(p.to) - py : p.h;
      return { key: i, src: p.src, x: px, y: py, w: pw || p.w, h: ph || p.h, round: p.round };
    });

  return { xs, ws, ys, hs, width, height, fills, texts, borderRuns, pictures, mergeOf, box, byKey };
}

const textTransformFor = (rot) => {
  if (!rot) return {};
  if (rot === 255) return { writingMode: 'vertical-rl', textOrientation: 'upright' };
  if (rot === 90) return { writingMode: 'vertical-rl', transform: 'rotate(180deg)' };
  if (rot === 180) return { writingMode: 'vertical-rl' };
  const deg = rot <= 90 ? -rot : rot - 90;
  return { transform: `rotate(${deg}deg)` };
};

const SheetCanvas = ({ sheet, layout, images, zoom, marks, onCellClick, onCellDoubleClick, editor }) => {
  const z = zoom / 100;
  const { xs, ws, ys, hs, width, height } = layout;

  const cellAt = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / z;
    const y = (e.clientY - rect.top) / z;
    const c = xs.findIndex((left, i) => i > 0 && ws[i] > 0 && x >= left && x < left + ws[i]);
    const r = ys.findIndex((top, i) => i > 0 && hs[i] > 0 && y >= top && y < top + hs[i]);
    return c > 0 && r > 0 ? { r, c } : null;
  };

  const handleClick = (e) => {
    const cell = cellAt(e);
    if (cell) onCellClick(cell);
  };

  // A double click lands on any cell of a merged block; edit the block's top-left cell.
  const handleDoubleClick = (e) => {
    const cell = cellAt(e);
    if (!cell) return;
    const merge = layout.mergeOf.get(`${cell.r},${cell.c}`);
    const target = merge ? { r: merge.r1, c: merge.c1 } : cell;
    const entry = layout.byKey.get(`${target.r},${target.c}`);
    onCellDoubleClick({ ...target, text: entry && entry[3] ? entry[3] : '', formula: Boolean(entry && entry[5]) });
  };

  const gridPath = useMemo(() => {
    if (!sheet.showGridLines) return '';
    let d = '';
    for (let c = 1; c < xs.length; c++) if (ws[c] > 0) d += `M${xs[c] + ws[c] - 0.5} 0V${height}`;
    for (let r = 1; r < ys.length; r++) if (hs[r] > 0) d += `M0 ${ys[r] + hs[r] - 0.5}H${width}`;
    return d;
  }, [sheet, xs, ws, ys, hs, width, height]);

  return (
    <Box
      onClick={onCellClick ? handleClick : undefined}
      onDoubleClick={onCellDoubleClick ? handleDoubleClick : undefined}
      sx={{ position: 'relative', width: width * z, height: height * z, cursor: onCellClick ? 'pointer' : onCellDoubleClick ? 'cell' : undefined }}
    >
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          width,
          height,
          transform: `scale(${z})`,
          transformOrigin: '0 0',
          bgcolor: '#fff',
        }}
      >
        <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
          <path d={gridPath} stroke={GRID_LINE} strokeWidth={1} fill="none" shapeRendering="crispEdges" />
        </svg>
        {layout.fills.map((f, i) => (
          <div
            key={`f${i}`}
            style={{ position: 'absolute', left: f.x, top: f.y, width: f.w, height: f.h, background: f.color }}
          />
        ))}
        {layout.texts.map((t) => {
          const st = t.st;
          const deco = [st.u ? 'underline' : '', st.strike ? 'line-through' : ''].filter(Boolean).join(' ');
          return (
            <div
              key={t.key}
              style={{
                position: 'absolute',
                left: t.x,
                top: t.y,
                width: t.w,
                height: t.h,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: st.va === 'top' ? 'flex-start' : st.va === 'center' || st.va === 'distributed' || st.va === 'justify' ? 'center' : 'flex-end',
                alignItems: st.rot ? (t.ha === 'left' ? 'flex-start' : t.ha === 'right' ? 'flex-end' : 'center') : 'stretch',
                padding: `0 ${t.pad}px`,
                overflow: 'hidden',
                boxSizing: 'border-box',
                pointerEvents: 'none',
              }}
            >
              <span
                style={{
                  display: 'block',
                  fontFamily: `"${st.font || 'Calibri'}", serif`,
                  fontSize: `${(st.size || 11) * t.scale}pt`,
                  fontWeight: st.b ? 700 : 400,
                  fontStyle: st.i ? 'italic' : 'normal',
                  textDecoration: deco || 'none',
                  textDecorationStyle: st.u === 'double' || st.u === 'doubleAccounting' ? 'double' : undefined,
                  textUnderlineOffset: st.u ? 2 : undefined,
                  color: st.color || '#000',
                  textAlign: t.ha,
                  whiteSpace: t.wrap ? 'pre-wrap' : 'pre',
                  wordBreak: t.wrap ? 'break-word' : undefined,
                  lineHeight: 1.15,
                  overflow: 'hidden',
                  ...textTransformFor(st.rot),
                }}
              >
                {t.text}
              </span>
            </div>
          );
        })}
        {layout.pictures.map((p) =>
          images[p.src] ? (
            <img
              key={`p${p.key}`}
              src={images[p.src]}
              alt=""
              style={{
                position: 'absolute',
                left: p.x,
                top: p.y,
                width: p.w,
                height: p.h,
                borderRadius: p.round ? '50%' : 0,
                objectFit: 'fill',
                pointerEvents: 'none',
              }}
            />
          ) : null,
        )}
        <svg width={width + 2} height={height + 2} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
          {layout.borderRuns.map((b, i) => {
            const w = BORDER_W[b.style] || 1;
            const off = w % 2 === 1 ? 0.5 : 0;
            const common = {
              stroke: b.color,
              strokeDasharray: BORDER_DASH[b.style],
              shapeRendering: 'crispEdges',
            };
            if (b.style === 'double') {
              return b.dir === 'h' ? (
                <g key={i}>
                  <line x1={b.from} x2={b.to} y1={b.pos - 1 + 0.5} y2={b.pos - 1 + 0.5} strokeWidth={1} {...common} />
                  <line x1={b.from} x2={b.to} y1={b.pos + 1 + 0.5} y2={b.pos + 1 + 0.5} strokeWidth={1} {...common} />
                </g>
              ) : (
                <g key={i}>
                  <line y1={b.from} y2={b.to} x1={b.pos - 1 + 0.5} x2={b.pos - 1 + 0.5} strokeWidth={1} {...common} />
                  <line y1={b.from} y2={b.to} x1={b.pos + 1 + 0.5} x2={b.pos + 1 + 0.5} strokeWidth={1} {...common} />
                </g>
              );
            }
            return b.dir === 'h' ? (
              <line key={i} x1={b.from} x2={b.to} y1={b.pos - off} y2={b.pos - off} strokeWidth={w} {...common} />
            ) : (
              <line key={i} y1={b.from} y2={b.to} x1={b.pos - off} x2={b.pos - off} strokeWidth={w} {...common} />
            );
          })}
        </svg>
        {(marks || []).map((m) => (
          <div
            key={m.key}
            style={{
              position: 'absolute',
              left: xs[m.c],
              top: ys[m.r1],
              width: ws[m.c],
              height: ys[m.r2] + hs[m.r2] - ys[m.r1],
              background: m.fill,
              boxShadow: `inset 0 0 0 ${m.strong ? 3 : 1.5}px ${m.line}`,
              boxSizing: 'border-box',
              pointerEvents: 'none',
              display: m.text !== undefined ? 'flex' : undefined,
              alignItems: 'flex-end',
              padding: m.text !== undefined ? '0 3px' : undefined,
              overflow: 'hidden',
              fontSize: m.text !== undefined ? '10pt' : undefined,
              whiteSpace: 'pre',
              color: '#000',
            }}
          >
            {m.text}
          </div>
        ))}
        {editor && (() => {
          const b = layout.box(editor.r, editor.c);
          return (
            <input
              autoFocus
              value={editor.value}
              onChange={(e) => editor.onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') editor.onCommit();
                else if (e.key === 'Escape') editor.onCancel();
              }}
              onBlur={editor.onCommit}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left: b.x,
                top: b.y,
                minWidth: b.w,
                width: Math.max(b.w, 160),
                height: Math.max(b.h, 22),
                boxSizing: 'border-box',
                border: `2px solid ${XL_GREEN}`,
                outline: 'none',
                padding: '0 3px',
                fontSize: '10pt',
                zIndex: 5,
                background: '#fff',
              }}
            />
          );
        })()}
      </Box>
    </Box>
  );
};

export const SheetView = ({ sheet, images, zoom, mdw, marks, onCellClick, onCellDoubleClick, editor }) => {
  const layout = useMemo(() => layoutSheet(sheet, mdw), [sheet, mdw]);
  const z = zoom / 100;
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTo({ left: 0, top: 0 });
  }, [sheet.name]); // keep the scroll position when edits redraw the same sheet

  const headCell = {
    position: 'absolute',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: 'Segoe UI, Calibri, Arial, sans-serif',
    fontSize: 11,
    color: '#444',
    borderRight: `1px solid ${HEADER_LINE}`,
    borderBottom: `1px solid ${HEADER_LINE}`,
    boxSizing: 'border-box',
    overflow: 'hidden',
  };

  return (
    <Box ref={scrollRef} sx={{ flex: 1, overflow: 'auto', bgcolor: '#fff', position: 'relative' }}>
      <Box sx={{ width: ROW_HEAD_W + layout.width * z, minWidth: '100%' }}>
        {/* column letters */}
        <Box sx={{ position: 'sticky', top: 0, zIndex: 3, display: 'flex', height: COL_HEAD_H }}>
          <Box
            sx={{
              position: 'sticky',
              left: 0,
              zIndex: 4,
              width: ROW_HEAD_W,
              minWidth: ROW_HEAD_W,
              height: COL_HEAD_H,
              bgcolor: HEADER_BG,
              borderRight: `1px solid ${HEADER_LINE}`,
              borderBottom: `1px solid ${HEADER_LINE}`,
              boxSizing: 'border-box',
            }}
          />
          <Box sx={{ position: 'relative', width: layout.width * z, height: COL_HEAD_H, bgcolor: HEADER_BG, flexShrink: 0 }}>
            {sheet.cols.map((col, i) =>
              layout.ws[i + 1] > 0 ? (
                <div
                  key={i}
                  style={{ ...headCell, left: layout.xs[i + 1] * z, width: layout.ws[i + 1] * z, height: COL_HEAD_H }}
                >
                  {colLetter(i + 1)}
                </div>
              ) : null,
            )}
          </Box>
        </Box>
        <Box sx={{ display: 'flex' }}>
          {/* row numbers */}
          <Box
            sx={{
              position: 'sticky',
              left: 0,
              zIndex: 2,
              width: ROW_HEAD_W,
              minWidth: ROW_HEAD_W,
              height: layout.height * z,
              bgcolor: HEADER_BG,
            }}
          >
            {sheet.rows.map((row, i) =>
              layout.hs[i + 1] > 0 ? (
                <div
                  key={i}
                  style={{ ...headCell, left: 0, top: layout.ys[i + 1] * z, width: ROW_HEAD_W, height: layout.hs[i + 1] * z }}
                >
                  {i + 1}
                </div>
              ) : null,
            )}
          </Box>
          <SheetCanvas
            sheet={sheet}
            layout={layout}
            images={images}
            zoom={zoom}
            marks={marks}
            onCellClick={onCellClick}
            onCellDoubleClick={onCellDoubleClick}
            editor={editor}
          />
        </Box>
      </Box>
    </Box>
  );
};

/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   onDownload: () => void,
 *   data: null | {
 *     filename: string, employees: number, skippedNoBudget: number, template: string,
 *     preview: null | { sheets: object[], images: Record<string,string>, defaultFont: object },
 *     previewError?: string,
 *   },
 * }} props
 */
export default function Appendix33PreviewDialog({ open, onClose, onDownload, onApplyEdits, data }) {
  const sheets = data?.preview?.sheets || [];
  const images = data?.preview?.images || {};
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(100);
  // Edits typed in the preview that are not in the workbook yet: `${sheet}|${ref}` -> {sheet, ref, r, c, value}
  const [pending, setPending] = useState({});
  // Tab renames not in the workbook yet: current tab name -> new name
  const [renames, setRenames] = useState({});
  const [tabEditor, setTabEditor] = useState(null); // { name, value }
  const [editor, setEditor] = useState(null); // { sheet, r, c, value }
  const [applying, setApplying] = useState(false);
  const [editError, setEditError] = useState('');
  const canEdit = Boolean(onApplyEdits && data?.file && data?.preview);
  const pendingList = Object.values(pending);
  const renameList = Object.entries(renames).map(([from, to]) => ({ from, to }));
  const pendingCount = pendingList.length + renameList.length;
  const tabLabel = (name) => renames[name] ?? name;

  // A new workbook (new preview, or the same one after edits were applied) starts the
  // sheet tab where it was; only a different file resets the view.
  const fileKey = data?.filename;
  const lastFile = useRef(null);
  useEffect(() => {
    if (!open) return;
    if (lastFile.current !== fileKey) {
      const i = sheets.findIndex((s) => s.active);
      setActive(i > -1 ? i : 0);
      setZoom(100);
      setPending({});
      setRenames({});
      setTabEditor(null);
      setEditor(null);
      setEditError('');
      lastFile.current = fileKey;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data]);

  useEffect(() => {
    if (!open) lastFile.current = null;
  }, [open]);

  const cellRef = (r, c) => `${colLetter(c)}${r}`;

  const startEdit = ({ r, c, text, formula }) => {
    if (!canEdit || applying) return;
    skipCommit.current = false;
    const ref = cellRef(r, c);
    const queued = pending[`${sheets[active]?.name}|${ref}`];
    if (formula && !queued && !window.confirm(
      `${sheets[active]?.name}!${ref} is calculated by a formula. Replace it with your own value?`,
    )) return;
    setEditor({ sheet: sheets[active]?.name, r, c, value: queued ? queued.value : text });
  };

  const skipCommit = useRef(false);

  const cancelEdit = () => {
    skipCommit.current = true;
    setEditor(null);
  };

  const commitEdit = () => {
    if (skipCommit.current) { skipCommit.current = false; return; }
    if (!editor) return;
    const ref = cellRef(editor.r, editor.c);
    const shown = (sheets.find((s) => s.name === editor.sheet)?.cells || []).find(
      (cell) => cell[0] === editor.r && cell[1] === editor.c,
    );
    const original = shown && shown[3] ? shown[3] : '';
    const key = `${editor.sheet}|${ref}`;
    setPending((prev) => {
      const next = { ...prev };
      if (editor.value === original && !prev[key]) return prev; // nothing changed
      next[key] = { sheet: editor.sheet, ref, r: editor.r, c: editor.c, value: editor.value };
      return next;
    });
    setEditor(null);
  };

  const discardEdits = () => {
    setPending({});
    setRenames({});
    setTabEditor(null);
    setEditor(null);
    setEditError('');
  };

  const startTabEdit = (name) => {
    if (!canEdit || applying) return;
    setEditor(null);
    setTabEditor({ name, value: tabLabel(name) });
  };

  const skipTabCommit = useRef(false);
  const cancelTabEdit = () => {
    skipTabCommit.current = true;
    setTabEditor(null);
  };

  // Tab names follow Excel's rules; the server checks them again when applying.
  const commitTabEdit = () => {
    if (skipTabCommit.current) { skipTabCommit.current = false; return; }
    if (!tabEditor) return;
    const { name } = tabEditor;
    const value = tabEditor.value.trim();
    setTabEditor(null);
    if (value === name) {
      setRenames((prev) => { const next = { ...prev }; delete next[name]; return next; });
      return;
    }
    const taken = sheets.some((s) => s.name !== name && tabLabel(s.name).toLowerCase() === value.toLowerCase());
    if (!value) setEditError('A tab name cannot be blank.');
    else if (value.length > 31) setEditError('A tab name can be at most 31 characters.');
    else if (/[:\\/?*[\]&<>"]/.test(value)) setEditError('A tab name cannot contain : \\ / ? * [ ] & < > or quotes.');
    else if (taken) setEditError(`A tab named "${value}" already exists.`);
    else {
      setEditError('');
      setRenames((prev) => ({ ...prev, [name]: value }));
    }
  };

  // Sends the queued edits to the server, which patches the workbook and redraws it.
  // Resolves to the updated data so Download can use it straight away.
  const applyEdits = async () => {
    if (!pendingCount) return data;
    setApplying(true);
    setEditError('');
    try {
      const updated = await onApplyEdits(
        pendingList.map(({ sheet, ref, value }) => ({ sheet, ref, value })),
        renameList,
      );
      setPending({});
      setRenames({});
      return updated;
    } catch (err) {
      setEditError(err?.response?.data?.error || err?.message || 'Could not apply the edits.');
      return null;
    } finally {
      setApplying(false);
    }
  };

  const handleDownload = async () => {
    const latest = await applyEdits();
    if (latest) onDownload(latest);
  };

  const mdw = useMemo(
    () => (data?.preview ? maxDigitWidth(data.preview.defaultFont || { font: 'Calibri', size: 11 }) : 7),
    [data],
  );
  const sheet = sheets[active];
  const stepZoom = (dir) => {
    const i = ZOOMS.indexOf(zoom);
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i === -1 ? 4 : i) + dir))];
    setZoom(next);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      PaperProps={{
        sx: {
          width: '96vw',
          height: '94vh',
          maxHeight: '94vh',
          m: 1,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: 2,
        },
      }}
    >
      {/* title bar, Excel green */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: 2,
          py: 1,
          bgcolor: XL_GREEN,
          color: '#fff',
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', lineHeight: 1.3 }}>
            Preview: Appendix 33 payroll
          </Typography>
          <Typography
            sx={{ fontSize: '0.78rem', opacity: 0.9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {data?.filename}
          </Typography>
        </Box>
        {data?.employees != null && (
          <Chip
            size="small"
            label={`${data.employees} employee${data.employees === 1 ? '' : 's'}`}
            sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', fontWeight: 600 }}
          />
        )}
        {data?.template && (
          <Chip
            size="small"
            label={`Template: ${data.template}`}
            sx={{ bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', maxWidth: 280 }}
          />
        )}
        <Button
          variant="contained"
          startIcon={<Download />}
          onClick={handleDownload}
          disabled={!data?.file || applying}
          sx={{
            bgcolor: '#fff',
            color: XL_GREEN,
            fontWeight: 700,
            textTransform: 'none',
            '&:hover': { bgcolor: '#e8f3ec' },
          }}
        >
          Download
        </Button>
        <Tooltip title="Close without downloading">
          <IconButton onClick={onClose} sx={{ color: '#fff' }} aria-label="Close preview">
            <Close />
          </IconButton>
        </Tooltip>
      </Box>

      {data?.noBudget > 0 && (
        <Alert severity="warning" sx={{ borderRadius: 0, py: 0.25 }}>
          {data.noBudget} employee{data.noBudget === 1 ? ' has' : 's have'} no Budget Department — included
          under their own department / category.
        </Alert>
      )}

      {canEdit && (
        <Alert
          severity={editError ? 'error' : pendingCount ? 'info' : 'success'}
          icon={false}
          sx={{ borderRadius: 0, py: 0.25, alignItems: 'center' }}
          action={pendingCount > 0 ? (
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button size="small" onClick={discardEdits} disabled={applying} sx={{ textTransform: 'none' }}>
                Discard
              </Button>
              <Button size="small" variant="contained" onClick={applyEdits} disabled={applying} sx={{ textTransform: 'none', bgcolor: XL_GREEN, '&:hover': { bgcolor: '#1a5c38' } }}>
                {applying ? 'Applying…' : 'Apply & recalculate'}
              </Button>
            </Box>
          ) : undefined}
        >
          {editError
            || (pendingCount
              ? `${pendingCount} edit${pendingCount === 1 ? '' : 's'} not applied yet. Download applies them automatically.`
              : 'Double-click a cell to edit it, or double-click a tab at the bottom to rename it. Totals recalculate when you apply.')}
        </Alert>
      )}

      {!data?.preview ? (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 4 }}>
          <Alert severity="info" sx={{ maxWidth: 520 }}>
            {data?.previewError || 'No preview is available for this workbook.'} You can still download it.
          </Alert>
        </Box>
      ) : (
        sheet && (
          <SheetView
            key={sheet.name}
            sheet={sheet}
            images={images}
            zoom={zoom}
            mdw={mdw}
            marks={pendingList
              .filter((p) => p.sheet === sheet.name && !(editor && editor.sheet === p.sheet && editor.r === p.r && editor.c === p.c))
              .map((p) => ({
                key: `${p.sheet}|${p.ref}`, c: p.c, r1: p.r, r2: p.r, fill: '#fff8c5', line: '#e0a800', text: p.value,
              }))}
            onCellDoubleClick={canEdit ? startEdit : undefined}
            editor={editor && editor.sheet === sheet.name
              ? {
                r: editor.r,
                c: editor.c,
                value: editor.value,
                onChange: (value) => setEditor((prev) => (prev ? { ...prev, value } : prev)),
                onCommit: commitEdit,
                onCancel: cancelEdit,
              }
              : null}
          />
        )
      )}

      {/* sheet tabs + zoom, like Excel's status bar */}
      {sheets.length > 0 && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'stretch',
            borderTop: `1px solid ${HEADER_LINE}`,
            bgcolor: HEADER_BG,
            minHeight: 34,
          }}
        >
          <Box sx={{ display: 'flex', overflowX: 'auto', flex: 1, alignItems: 'flex-end' }}>
            {sheets.map((s, i) => {
              const on = i === active;
              return (
                tabEditor && tabEditor.name === s.name ? (
                  <Box
                    key={s.name}
                    component="input"
                    autoFocus
                    value={tabEditor.value}
                    onChange={(e) => setTabEditor((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitTabEdit();
                      else if (e.key === 'Escape') cancelTabEdit();
                    }}
                    onBlur={commitTabEdit}
                    onFocus={(e) => e.target.select()}
                    maxLength={31}
                    sx={{
                      alignSelf: 'center',
                      mx: 0.5,
                      width: 180,
                      fontFamily: 'Segoe UI, Calibri, Arial, sans-serif',
                      fontSize: 13,
                      px: 1,
                      py: 0.25,
                      border: `2px solid ${XL_GREEN}`,
                      outline: 'none',
                    }}
                  />
                ) : (
                <Box
                  key={s.name}
                  component="button"
                  type="button"
                  onClick={() => setActive(i)}
                  onDoubleClick={() => startTabEdit(s.name)}
                  title={canEdit ? 'Double-click to rename this tab' : undefined}
                  sx={{
                    border: 0,
                    borderRight: `1px solid ${HEADER_LINE}`,
                    borderBottom: s.tabColor ? `3px solid ${s.tabColor}` : '3px solid transparent',
                    bgcolor: renames[s.name] ? '#fff8c5' : on ? '#fff' : 'transparent',
                    color: on ? XL_GREEN : '#333',
                    fontWeight: on ? 700 : 400,
                    fontFamily: 'Segoe UI, Calibri, Arial, sans-serif',
                    fontSize: 13,
                    px: 2,
                    py: 0.75,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    boxShadow: on ? `inset 0 2px 0 ${XL_GREEN}` : 'none',
                    '&:hover': { bgcolor: on ? '#fff' : '#e6e6e6' },
                  }}
                >
                  {tabLabel(s.name)}
                </Box>
                )
              );
            })}
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, px: 1, borderLeft: `1px solid ${HEADER_LINE}` }}>
            <IconButton size="small" onClick={() => stepZoom(-1)} aria-label="Zoom out">
              <ZoomOut fontSize="small" />
            </IconButton>
            <Select
              size="small"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              variant="standard"
              disableUnderline
              sx={{ fontSize: 13, minWidth: 64, '& .MuiSelect-select': { py: 0.25 } }}
            >
              {ZOOMS.map((zv) => (
                <MenuItem key={zv} value={zv} sx={{ fontSize: 13 }}>
                  {zv}%
                </MenuItem>
              ))}
            </Select>
            <IconButton size="small" onClick={() => stepZoom(1)} aria-label="Zoom in">
              <ZoomIn fontSize="small" />
            </IconButton>
          </Box>
        </Box>
      )}
    </Dialog>
  );
}
