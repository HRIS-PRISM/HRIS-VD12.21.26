import React, { createContext, useContext, useState } from "react";
import { Box } from "@mui/material";
import earistLogo from "../../../assets/earist-logo.png";
// From the abstract template; replace this file with an official copy if you have one.
import bagongPilipinasLogo from "../../../assets/bagong-pilipinas.png";

/**
 * The Non-Teaching Abstract drawn as the printed letter: letterhead, addressee, period lines, the
 * request paragraph, the NO./NAMES/DATES/OFFICIAL TIME/DD-HH-MM table, note, prepared by and
 * signatory. Pages and slots come from planAbstractPages(), the same plan the Excel writer uses.
 *
 * `design` is the configurable layout, edited like a canvas: paper, margins, numbering, letterhead
 * picture, per-block font / size / colour / scale / position, wording, and free text boxes and
 * pictures placed anywhere on the page. In design mode blocks show an outline and can be dragged.
 */

// Column widths of the template (Excel character units, columns A–G).
const COLS = [3.5, 27.5, 43.93, 17.93, 7.36, 7.5, 8.21];
const TOTAL = COLS.reduce((a, b) => a + b, 0);
const pct = (from, to = from) => `${((COLS.slice(from, to + 1).reduce((a, b) => a + b, 0) / TOTAL) * 100).toFixed(3)}%`;
const FONT = "'Times New Roman', Times, serif";
const MED = "2px solid #000";
const THIN = "1px solid #000";
const MM_TO_PX = 96 / 25.4;
const BLUE = "#1565c0";

/** Paper sizes at 96 dpi (screen) plus the jsPDF format name. */
export const ABSTRACT_PAPER_SIZES = {
  letter: { label: 'Letter (8.5" × 11")', width: 816, height: 1056, pdf: "letter" },
  a4: { label: "A4 (210 × 297 mm)", width: 794, height: 1123, pdf: "a4" },
  legal: { label: 'Legal (8.5" × 14")', width: 816, height: 1344, pdf: "legal" },
};

export const ABSTRACT_BLOCKS = {
  letterhead: "Letterhead",
  date: "Date",
  heading: "Addressee & subject",
  body: "Salutation & request",
  table: "Table",
  note: "Note",
  signatures: "Prepared by & signatory",
  footer: "Page footer",
};

export const ABSTRACT_FONTS = [
  { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Calibri", value: "Calibri, Carlito, Arial, sans-serif" },
  { label: "Cambria", value: "Cambria, Georgia, serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Tahoma", value: "Tahoma, Verdana, sans-serif" },
  { label: "Verdana", value: "Verdana, sans-serif" },
  { label: "Courier New", value: "'Courier New', Courier, monospace" },
  { label: "Brush Script MT", value: "'Brush Script MT', cursive" },
];

export const DEFAULT_ABSTRACT_DESIGN = {
  paper: "legal",
  marginMm: 12,
  fontSize: 13.5,
  rowHeight: 20,
  showLetterhead: true,
  letterheadAlign: "center",
  /** Header: logo 1, text lines, logo 2 — each part styled and placed on its own. */
  header: null,
  showFooter: true,
  /**
   * Row numbers: run on across pages ('continuous') or restart each page ('perPage'), first number,
   * whether empty rows are numbered, and how many empty rows follow the names (null = all template rows).
   */
  numbering: { mode: "continuous", start: 1, numberBlanks: true, blankRows: null },
  /** Where each block was dragged to, in px from its normal spot: { table: { x, y } }. */
  offsets: {},
  /** Per block: { fontFamily, fontSize, bold, italic, color, scale }. */
  blockStyles: {},
  /** Wording that replaces the template's (blank = template wording). Also used in the Excel. */
  texts: {},
  /** Table column widths A–G in Excel units (null = template). Also used in the Excel. */
  colWidths: null,
  /** Columns added after MM: { id, label, width, align } (screen and PDF). */
  extraColumns: [],
  /** Free text boxes / pictures on every page: { id, type: 'text'|'image', x, y, w, h, text, src, ...style }. */
  elements: [],
};

/** Saved design on top of the defaults (nested numbering merged too). */
export const normalizeAbstractDesign = (saved) => {
  const d = saved && typeof saved === "object" ? saved : {};
  return {
    ...DEFAULT_ABSTRACT_DESIGN,
    ...d,
    numbering: { ...DEFAULT_ABSTRACT_DESIGN.numbering, ...(d.numbering || {}) },
    offsets: d.offsets || {},
    blockStyles: d.blockStyles || {},
    texts: d.texts || {},
    elements: Array.isArray(d.elements) ? d.elements : [],
    extraColumns: Array.isArray(d.extraColumns) ? d.extraColumns : [],
    colWidths: Array.isArray(d.colWidths) ? d.colWidths : null,
    header: normalizeAbstractHeader(d.header),
  };
};

/** Logo pictures used when a header logo has no uploaded picture of its own. */
export const HEADER_LOGO_DEFAULTS = { logo1: earistLogo, logo2: bagongPilipinasLogo };
export const HEADER_LOGO_LABELS = { logo1: "Header logo 1", logo2: "Header logo 2" };

export const DEFAULT_ABSTRACT_HEADER = {
  gap: 22,
  logos: {
    logo1: { src: "", size: 80, show: true },
    logo2: { src: "", size: 80, show: true },
  },
  lines: [
    { id: "l1", text: "Republic of the Philippines", fontFamily: "", fontSize: 15, italic: true },
    { id: "l2", text: "EULOGIO “AMANG” RODRIGUEZ", fontFamily: "", fontSize: 16, bold: true },
    { id: "l3", text: "INSTITUTE OF SCIENCE AND TECHNOLOGY", fontFamily: "", fontSize: 16, bold: true },
    { id: "l4", text: "Nagtahan, Sampaloc, Manila", fontFamily: "", fontSize: 15 },
  ],
  /** Where each part was dragged to: { logo1: {x,y}, "line:l2": {x,y} }. */
  offsets: {},
};

export const normalizeAbstractHeader = (h) => {
  const src = h && typeof h === "object" ? h : {};
  const logos = {};
  ["logo1", "logo2"].forEach((key) => {
    logos[key] = { ...DEFAULT_ABSTRACT_HEADER.logos[key], ...(src.logos?.[key] || {}) };
  });
  return {
    ...DEFAULT_ABSTRACT_HEADER,
    ...src,
    logos,
    lines: Array.isArray(src.lines) ? src.lines : DEFAULT_ABSTRACT_HEADER.lines,
    offsets: src.offsets || {},
  };
};

/** Note lines as typed (blank lines dropped). Every line is printed on the screen and the PDF. */
export const abstractNoteLines = (notes) => String(notes || "").split("\n").map((l) => l.trim()).filter(Boolean);

/**
 * How many name slots (two rows each) fit on one page of the chosen paper, after the letterhead,
 * letter wording, note and signatures. One slot is kept spare for names or dates that wrap.
 * Used for the screen and the PDF so the first page is filled instead of stopping at the template's 9.
 */
export const abstractSlotsPerPage = (designProp, notes) => {
  const design = normalizeAbstractDesign(designProp);
  const paper = ABSTRACT_PAPER_SIZES[design.paper] || ABSTRACT_PAPER_SIZES.legal;
  const rowH = Number(design.rowHeight) || 20;
  const margin = Math.round((Number(design.marginMm) || 0) * MM_TO_PX);
  let letterhead = 0;
  if (design.showLetterhead) {
    const header = normalizeAbstractHeader(design.header);
    const logoH = Math.max(0, ...["logo1", "logo2"].map((k) => (header.logos[k].show ? Number(header.logos[k].size) || 80 : 0)));
    const textH = header.lines.reduce((sum, line) => sum + (Number(line.fontSize) || 14) * 1.2, 0);
    letterhead = Math.max(logoH, textH) + 12;
  }
  // date 1 + blank 2 + heading 3 + blank 1 + body 5 + table head 2 + "nothing follows" 1 + blank 1
  // + signatures 7 + footer 1 + note lines.
  const fixedRows = 23 + (design.showFooter ? 1 : 0) + Math.max(2, abstractNoteLines(notes).length);
  const room = paper.height - margin * 2 - letterhead - fixedRows * rowH;
  return Math.max(3, Math.min(40, Math.floor(room / (rowH * 2)) - 1));
};

/** The editable wording and the template's original for each. */
export const abstractTemplateTexts = (structure) => {
  const [closingWord, signerName, signerTitle] = structure?.signer || [];
  return {
    addressee1: structure?.addressee?.[0] || "",
    addressee2: structure?.addressee?.[1] || "",
    addressee3: structure?.addressee?.[2] || "",
    salutation: "Sir:",
    intro: structure?.intro || "",
    closing: structure?.closing || "",
    closingWord: closingWord || "",
    signerName: signerName || "",
    signerTitle: signerTitle || "",
  };
};

export const resolveAbstractTexts = (structure, design) => {
  const base = abstractTemplateTexts(structure);
  const out = {};
  Object.keys(base).forEach((k) => {
    const v = design?.texts?.[k];
    out[k] = v != null && String(v).trim() ? v : base[k];
  });
  return out;
};

/** [templateText, newText] pairs for the Excel writer. */
export const abstractTextReplacements = (structure, design) => {
  const base = abstractTemplateTexts(structure);
  const now = resolveAbstractTexts(structure, design);
  return Object.keys(base).filter((k) => base[k] && now[k] !== base[k]).map((k) => [base[k], now[k]]);
};


/** Follows the mouse from a mousedown: onMove({dx, dy}) while dragging, onEnd({dx, dy}) on release. */
function trackPointer(e, onMove, onEnd) {
  const startX = e.clientX;
  const startY = e.clientY;
  let last = { dx: 0, dy: 0 };
  const move = (ev) => {
    last = { dx: ev.clientX - startX, dy: ev.clientY - startY };
    onMove(last);
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    onEnd(last);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

/** Text style shared by blocks and free text boxes. */
const textStyleSx = (st = {}) => ({
  fontFamily: st.fontFamily || undefined,
  fontSize: st.fontSize ? `${st.fontSize}px` : undefined,
  fontWeight: st.bold ? 700 : undefined,
  fontStyle: st.italic ? "italic" : undefined,
  color: st.color || undefined,
});

const PageCtx = createContext({ rowH: 20, wrap: true, design: DEFAULT_ABSTRACT_DESIGN });

/** One sheet row: left part from column A, right part starting at column D (D:G). */
function Line({ left = null, right = null, rightAlign = "left", rightBold = false, leftBold = false }) {
  const { rowH, wrap } = useContext(PageCtx);
  const ws = wrap ? { xs: "normal", md: "nowrap" } : "nowrap";
  return (
    <Box sx={{ display: "flex", minHeight: rowH, lineHeight: `${rowH}px` }}>
      <Box sx={{ width: pct(0, 2), fontWeight: leftBold ? 700 : "inherit", whiteSpace: ws }}>{left}</Box>
      <Box sx={{ width: pct(3, 6), textAlign: rightAlign, fontWeight: rightBold ? 700 : "inherit", whiteSpace: ws }}>{right}</Box>
    </Box>
  );
}

function Blank({ rows = 1 }) {
  const { rowH } = useContext(PageCtx);
  return <Box sx={{ height: rowH * rows }} />;
}

const selectionOutline = (designMode, selected) =>
  designMode ? (selected ? `2px solid ${BLUE}` : "1px dashed rgba(21,101,192,0.55)") : "none";

function BlockLabel({ text, selected }) {
  return (
    <Box
      className="abstract-block-label"
      sx={{
        position: "absolute", top: 0, right: 0, opacity: selected ? 1 : 0, transition: "opacity 120ms",
        fontSize: 10, lineHeight: "14px", fontFamily: "Arial, sans-serif", fontWeight: 400, fontStyle: "normal",
        bgcolor: selected ? BLUE : "rgba(21,101,192,0.75)", color: "#fff", px: 0.5, borderRadius: "3px",
        pointerEvents: "none", whiteSpace: "nowrap", zIndex: 3,
      }}
    >
      {text}
    </Box>
  );
}

/** A block of the letter: draggable in design mode, with its own font / size / colour / scale. */
function Movable({ id, children }) {
  const { design, designMode, selected, onSelect, onDesignChange } = useContext(PageCtx);
  const saved = design.offsets?.[id] || { x: 0, y: 0 };
  const style = design.blockStyles?.[id] || {};
  const [live, setLive] = useState(null);
  const pos = live || saved;
  const isSelected = designMode && selected === id;
  const scale = Number(style.scale) > 0 ? Number(style.scale) / 100 : 1;

  const onMouseDown = (e) => {
    if (!designMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(id);
    const base = { x: Number(saved.x) || 0, y: Number(saved.y) || 0 };
    trackPointer(
      e,
      ({ dx, dy }) => setLive({ x: Math.round(base.x + dx), y: Math.round(base.y + dy) }),
      ({ dx, dy }) => {
        setLive(null);
        if (dx || dy) {
          onDesignChange?.((d) => ({ ...d, offsets: { ...(d.offsets || {}), [id]: { x: Math.round(base.x + dx), y: Math.round(base.y + dy) } } }));
        }
      },
    );
  };

  const transforms = [];
  if (pos.x || pos.y) transforms.push(`translate(${pos.x}px, ${pos.y}px)`);
  if (scale !== 1) transforms.push(`scale(${scale})`);

  return (
    <Box
      onMouseDown={onMouseDown}
      sx={{
        position: "relative",
        transform: transforms.length ? transforms.join(" ") : "none",
        transformOrigin: "top left",
        outline: selectionOutline(designMode, isSelected),
        outlineOffset: 2,
        cursor: designMode ? "move" : undefined,
        userSelect: designMode ? "none" : undefined,
        zIndex: isSelected ? 2 : undefined,
        bgcolor: isSelected ? "rgba(21,101,192,0.04)" : undefined,
        "&:hover > .abstract-block-label": { opacity: 1 },
        ...textStyleSx(style),
      }}
    >
      {designMode && <BlockLabel text={ABSTRACT_BLOCKS[id]} selected={isSelected} />}
      {children}
    </Box>
  );
}

/**
 * One part of the header (a logo or a text line): selected and dragged on its own in design mode.
 * Its selection id is "hdr:<id>" (e.g. "hdr:logo1", "hdr:line:l2").
 */
function HeaderPart({ id, children, sx }) {
  const { design, designMode, selected, onSelect, onDesignChange } = useContext(PageCtx);
  const saved = design.header?.offsets?.[id] || { x: 0, y: 0 };
  const [live, setLive] = useState(null);
  const pos = live || saved;
  const isSelected = designMode && selected === `hdr:${id}`;
  const onMouseDown = (e) => {
    if (!designMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(`hdr:${id}`);
    const base = { x: Number(saved.x) || 0, y: Number(saved.y) || 0 };
    trackPointer(
      e,
      ({ dx, dy }) => setLive({ x: Math.round(base.x + dx), y: Math.round(base.y + dy) }),
      ({ dx, dy }) => {
        setLive(null);
        if (!dx && !dy) return;
        onDesignChange?.((d) => {
          const h = normalizeAbstractHeader(d.header);
          return { ...d, header: { ...h, offsets: { ...h.offsets, [id]: { x: Math.round(base.x + dx), y: Math.round(base.y + dy) } } } };
        });
      },
    );
  };
  return (
    <Box
      data-hdr-item={id}
      onMouseDown={onMouseDown}
      sx={{
        position: "relative",
        transform: pos.x || pos.y ? `translate(${pos.x}px, ${pos.y}px)` : "none",
        outline: designMode ? (isSelected ? `2px solid ${BLUE}` : "1px dotted rgba(21,101,192,0.45)") : "none",
        outlineOffset: 1,
        cursor: designMode ? "move" : undefined,
        userSelect: designMode ? "none" : undefined,
        zIndex: isSelected ? 3 : undefined,
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/** Header logo 1 / 2: its own picture and size; the blue corner resizes it when selected. */
function HeaderLogo({ id }) {
  const { design, designMode, selected, onDesignChange } = useContext(PageCtx);
  const logo = normalizeAbstractHeader(design.header).logos[id];
  const [liveSize, setLiveSize] = useState(null);
  const size = liveSize ?? (Number(logo.size) || 80);
  if (!logo.show) return null;
  const startResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const base = size;
    const clamp = (v) => Math.max(16, Math.min(400, Math.round(v)));
    trackPointer(
      e,
      ({ dy }) => setLiveSize(clamp(base + dy)),
      ({ dy }) => {
        setLiveSize(null);
        if (!dy) return;
        onDesignChange?.((d) => {
          const h = normalizeAbstractHeader(d.header);
          return { ...d, header: { ...h, logos: { ...h.logos, [id]: { ...h.logos[id], size: clamp(base + dy) } } } };
        });
      },
    );
  };
  return (
    <HeaderPart id={id} sx={{ flexShrink: 0 }}>
      <Box
        component="img"
        src={logo.src || HEADER_LOGO_DEFAULTS[id]}
        alt=""
        draggable={false}
        sx={{ display: "block", height: size, width: "auto", maxWidth: size * 2 }}
      />
      {designMode && selected === `hdr:${id}` && <ResizeHandle onMouseDown={startResize} />}
    </HeaderPart>
  );
}

/** The header: logo 1, the text lines, logo 2. Every part can be styled and moved on its own. */
function Letterhead() {
  const { design, designMode } = useContext(PageCtx);
  const header = normalizeAbstractHeader(design.header);
  const align = { left: "flex-start", center: "center", right: "flex-end" }[design.letterheadAlign] || "center";
  return (
    <Box sx={{ display: "flex", justifyContent: align, mb: 1.5 }}>
      <Box
        data-abstract-letterhead=""
        sx={{
          display: "flex", alignItems: "center", gap: `${Number(header.gap) || 0}px`, maxWidth: "100%",
          fontFamily: FONT, color: "#000", lineHeight: 1.2, bgcolor: "#fff",
        }}
      >
        <HeaderLogo id="logo1" />
        <Box sx={{ textAlign: "center", whiteSpace: "nowrap" }}>
          {header.lines.map((line) => (
            <HeaderPart
              key={line.id}
              id={`line:${line.id}`}
              sx={{ ...textStyleSx(line), fontSize: `${Number(line.fontSize) || 14}px` }}
            >
              {line.text || (designMode ? "(empty line)" : " ")}
            </HeaderPart>
          ))}
        </Box>
        <HeaderLogo id="logo2" />
      </Box>
    </Box>
  );
}

function ResizeHandle({ onMouseDown }) {
  return (
    <Box
      data-html2canvas-ignore="true"
      onMouseDown={onMouseDown}
      title="Drag to resize"
      sx={{
        position: "absolute", right: -6, bottom: -6, width: 12, height: 12, bgcolor: BLUE,
        border: "2px solid #fff", borderRadius: "2px", cursor: "nwse-resize", zIndex: 4, boxShadow: "0 0 0 1px rgba(0,0,0,0.2)",
      }}
    />
  );
}

/** A free text box or picture placed anywhere on the page. */
function FreeElement({ el }) {
  const { designMode, selected, onSelect, onDesignChange } = useContext(PageCtx);
  const id = `el:${el.id}`;
  const isSelected = designMode && selected === id;
  const [live, setLive] = useState(null);
  const [editing, setEditing] = useState(false);
  const box = { x: el.x, y: el.y, w: el.w, h: el.h, ...(live || {}) };

  const patchElement = (patch) =>
    onDesignChange?.((d) => ({ ...d, elements: (d.elements || []).map((item) => (item.id === el.id ? { ...item, ...patch } : item)) }));

  const start = (e, mode) => {
    if (!designMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(id);
    const base = { x: el.x, y: el.y, w: el.w, h: el.h };
    const next = ({ dx, dy }) => (mode === "move"
      ? { x: Math.round(base.x + dx), y: Math.round(base.y + dy) }
      : { w: Math.max(20, Math.round(base.w + dx)), h: Math.max(14, Math.round(base.h + dy)) });
    trackPointer(
      e,
      (d) => setLive(next(d)),
      (d) => {
        setLive(null);
        if (d.dx || d.dy) patchElement(next(d));
      },
    );
  };

  return (
    <Box
      onMouseDown={(e) => { if (!editing) start(e, "move"); }}
      onDoubleClick={() => { if (designMode && el.type === "text") setEditing(true); }}
      sx={{
        position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, zIndex: isSelected ? 5 : 1,
        outline: selectionOutline(designMode, isSelected), outlineOffset: 1,
        cursor: designMode && !editing ? "move" : undefined, userSelect: designMode && !editing ? "none" : undefined,
        "&:hover > .abstract-block-label": { opacity: 1 },
        ...textStyleSx(el),
      }}
    >
      {designMode && !editing && <BlockLabel text={el.type === "image" ? "Picture" : "Text (double-click to type)"} selected={isSelected} />}
      {el.type === "image" ? (
        <Box component="img" src={el.src} alt="" draggable={false} sx={{ width: "100%", height: "100%", objectFit: "contain", display: "block", pointerEvents: "none" }} />
      ) : editing ? (
        <textarea
          autoFocus
          value={el.text || ""}
          onChange={(e) => onDesignChange?.(
            (d) => ({ ...d, elements: (d.elements || []).map((item) => (item.id === el.id ? { ...item, text: e.target.value } : item)) }),
            `eltext:${el.id}`,
          )}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditing(false); } }}
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            width: "100%", height: "100%", boxSizing: "border-box", border: "none", outline: "none", resize: "none",
            background: "#fffde7", font: "inherit", color: "inherit", textAlign: el.align || "left", padding: 0, margin: 0,
          }}
        />
      ) : (
        <Box sx={{ width: "100%", height: "100%", overflow: "hidden", whiteSpace: "pre-wrap", textAlign: el.align || "left" }}>
          {el.text || (designMode ? "Double-click to type" : "")}
        </Box>
      )}
      {isSelected && !editing && <ResizeHandle onMouseDown={(e) => start(e, "resize")} />}
    </Box>
  );
}

/** Names of the template's table columns (A–G), for the layout panel. */
export const ABSTRACT_STANDARD_COLUMNS = ["No.", "Names", "Inclusive dates", "Official time", "DD", "HH", "MM"];
export const DEFAULT_ABSTRACT_COL_WIDTHS = COLS;

/** Column widths (template A–G + added columns), in Excel character units. */
export const abstractTableColumns = (design) => {
  const base = Array.isArray(design?.colWidths) && design.colWidths.length === COLS.length
    ? design.colWidths.map((w, i) => (Number(w) > 0 ? Number(w) : COLS[i]))
    : COLS;
  const extra = (design?.extraColumns || []).map((col) => ({ ...col, width: Number(col.width) > 0 ? Number(col.width) : 12 }));
  return { base, extra, widths: [...base, ...extra.map((col) => col.width)] };
};

/** Drag handle on a header's right edge: moves the border between this column and the next. */
function ColumnResizer({ index }) {
  const { designMode, setLiveWidths, design, onDesignChange } = useContext(PageCtx);
  if (!designMode) return null;
  const onMouseDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const table = e.currentTarget.closest("table");
    const tableW = table ? table.getBoundingClientRect().width : 800;
    const { widths, base } = abstractTableColumns(design);
    const total = widths.reduce((a, b) => a + b, 0);
    const resized = (dx) => {
      const du = (dx * total) / tableW;
      const next = [...widths];
      const min = 1.5;
      if (index < next.length - 1) {
        const d = Math.max(min - next[index], Math.min(next[index + 1] - min, du));
        next[index] += d;
        next[index + 1] -= d;
      } else {
        next[index] = Math.max(min, next[index] + du);
      }
      return next.map((w) => Math.round(w * 100) / 100);
    };
    trackPointer(
      e,
      ({ dx }) => setLiveWidths(resized(dx)),
      ({ dx }) => {
        setLiveWidths(null);
        if (!dx) return;
        const next = resized(dx);
        onDesignChange?.((d) => ({
          ...d,
          colWidths: next.slice(0, base.length),
          extraColumns: (d.extraColumns || []).map((col, i) => ({ ...col, width: next[base.length + i] ?? col.width })),
        }));
      },
    );
  };
  return (
    <Box
      onMouseDown={onMouseDown}
      title="Drag to resize the column"
      sx={{
        position: "absolute", top: 0, right: -4, width: 8, height: "100%", cursor: "col-resize", zIndex: 4,
        "&:hover": { bgcolor: "rgba(21,101,192,0.35)" },
      }}
    />
  );
}

function SlotBlock({ entry, isLast, rawDates, editable, editingKey, setEditingKey, onEditDates, extra, extraValues, onEditExtra }) {
  const { rowH } = useContext(PageCtx);
  // Long names, dates and times wrap onto the next line (also in the PDF) instead of being cut off.
  const cellBase = {
    fontFamily: "inherit", fontSize: "inherit", color: "inherit", padding: "0 3px", verticalAlign: "top",
    lineHeight: `${rowH}px`, whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden",
  };
  // The last slot on a page keeps its spare row (the row above "nothing follows").
  const rows = Math.max(1, entry.endRow - entry.slot.row) + (isLast ? 1 : 0);
  const emp = entry.emp;
  const height = rows * rowH;
  const td = (more = {}) => ({ ...cellBase, height, borderTop: MED, borderBottom: THIN, borderLeft: THIN, borderRight: THIN, ...more });
  const lines = (text) => String(text || "").split("\n");
  // The table's right edge is the medium line: on MM, or on the last added column.
  const mmRight = extra.length ? THIN : MED;
  const edgeOf = (i) => (i === extra.length - 1 ? MED : THIN);
  const editArea = (value, onChange) => (
    <textarea
      autoFocus
      wrap="off"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => setEditingKey(null)}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setEditingKey(null); } }}
      style={{
        width: "100%", height: Math.max(height, rowH * 2), boxSizing: "border-box", border: "none",
        outline: "2px solid #c9a227", background: "#fffde7", resize: "none", padding: "0 4px",
        font: "inherit", lineHeight: `${rowH}px`, color: "inherit", display: "block",
      }}
    />
  );
  if (!emp) {
    return (
      <tr>
        <td style={td({ textAlign: "center", borderLeft: MED, whiteSpace: "nowrap", overflowWrap: "normal", padding: 0, overflow: "visible" })}>{entry.no ?? entry.slot.no}</td>
        <td style={td()} />
        <td style={td()} />
        <td style={td()} />
        <td style={td()} />
        <td style={td()} />
        <td style={td({ borderRight: mmRight })} />
        {extra.map((col, i) => <td key={col.id} style={td({ borderRight: edgeOf(i) })} />)}
      </tr>
    );
  }
  const editing = editable && editingKey === emp.key;
  return (
    <tr>
      <td style={td({ textAlign: "center", fontWeight: 700, borderLeft: MED, whiteSpace: "nowrap", overflowWrap: "normal", padding: 0, overflow: "visible" })}>{entry.seq}</td>
      <td style={td()}>{emp.name}</td>
      <td
        style={td({ padding: editing ? 0 : cellBase.padding, cursor: editable ? "text" : "default" })}
        title={editable && !editing ? "Click to edit this wording" : undefined}
        onClick={() => { if (editable && !editing) setEditingKey(emp.key); }}
      >
        {editing ? editArea(rawDates ?? emp.dates, (v) => onEditDates(emp.key, v)) : (
          <Box component="span" sx={{ display: "block", minHeight: height, "&:hover": editable ? { bgcolor: "#fffde7" } : undefined }}>
            {lines(emp.dates).map((line, i) => <div key={i}>{line || " "}</div>)}
          </Box>
        )}
      </td>
      <td style={td({ textAlign: "center", padding: "0 1px" })}>
        {lines(emp.officialTime).map((line, i) => <div key={i}>{line || " "}</div>)}
      </td>
      <td style={td({ textAlign: "center", fontWeight: 700 })}>{emp.dd ?? 0}</td>
      <td style={td({ textAlign: "center", fontWeight: 700 })}>{emp.hh ?? 0}</td>
      <td style={td({ textAlign: "center", fontWeight: 700, borderRight: mmRight })}>{emp.mm ?? 0}</td>
      {extra.map((col, i) => {
        const cellKey = `x:${col.id}:${emp.key}`;
        const value = extraValues?.[`${col.id}|${emp.key}`] ?? "";
        const isEditing = editable && editingKey === cellKey;
        return (
          <td
            key={col.id}
            style={td({ borderRight: edgeOf(i), padding: isEditing ? 0 : cellBase.padding, cursor: editable ? "text" : "default", textAlign: col.align || "left" })}
            title={editable && !isEditing ? "Click to type" : undefined}
            onClick={() => { if (editable && !isEditing) setEditingKey(cellKey); }}
          >
            {isEditing ? editArea(value, (v) => onEditExtra?.(col.id, emp.key, v)) : (
              <Box component="span" sx={{ display: "block", minHeight: height, "&:hover": editable ? { bgcolor: "#fffde7" } : undefined }}>
                {lines(value).map((line, k) => <div key={k}>{line || " "}</div>)}
              </Box>
            )}
          </td>
        );
      })}
    </tr>
  );
}

function AbstractPage({ structure, fixedWidth, period, subject, entries, pageNumber, lastOfSubject = true, preparedBy, notes, rawDates, editable, editingKey, setEditingKey, onEditDates, extraValues, onEditExtra }) {
  const { rowH, design, designMode, onSelect, liveWidths } = useContext(PageCtx);
  const paper = ABSTRACT_PAPER_SIZES[design.paper] || ABSTRACT_PAPER_SIZES.legal;
  const margin = Math.round((Number(design.marginMm) || 0) * MM_TO_PX);
  const texts = resolveAbstractTexts(structure, design);
  const { extra, widths: savedWidths } = abstractTableColumns(design);
  const widths = liveWidths && liveWidths.length === savedWidths.length ? liveWidths : savedWidths;
  const totalW = widths.reduce((a, b) => a + b, 0);
  const colPct = (i) => `${((widths[i] / totalW) * 100).toFixed(3)}%`;
  const head = {
    fontFamily: "inherit", fontSize: "inherit", color: "inherit", padding: "0 3px", lineHeight: `${rowH}px`,
    fontWeight: 700, textAlign: "center", verticalAlign: "middle", borderLeft: THIN, borderRight: THIN, position: "relative",
  };
  const mmRight = extra.length ? THIN : MED;
  const rows = entries.filter((entry) => !entry.hidden);
  const noteLines = abstractNoteLines(notes);
  const pageLabel = String(structure.pageLabel || "page 1").replace(/\d+\s*$/, String(pageNumber || 1));
  return (
    <Box
      data-abstract-page=""
      onMouseDown={(e) => { if (designMode && e.target === e.currentTarget) onSelect?.(null); }}
      sx={{
        position: "relative",
        width: fixedWidth ? paper.width : "100%",
        maxWidth: paper.width,
        // The PDF page is the full paper; on screen the page ends after its footer (no empty paper).
        minHeight: fixedWidth ? paper.height : undefined,
        flexShrink: 0, bgcolor: "#fff", color: "#000", fontFamily: FONT, fontSize: `${design.fontSize}px`,
        p: fixedWidth ? `${margin}px` : { xs: "16px", md: `${margin}px` },
        boxShadow: fixedWidth ? "none" : "0 2px 10px rgba(0,0,0,0.18)", boxSizing: "border-box",
      }}
    >
      {design.showLetterhead && (
        <Movable id="letterhead">
          <Letterhead />
        </Movable>
      )}
      <Movable id="date">
        <Line right={period.letterDate} />
      </Movable>
      <Blank rows={2} />
      <Movable id="heading">
        <Line left={texts.addressee1} leftBold right={subject} rightAlign="center" rightBold />
        <Line left={texts.addressee2} right={`REGULAR SALARY- ${period.salaryRange}`} />
        <Line left={texts.addressee3} right={`PERA & ADDCOM - ${period.salaryRange}`} />
      </Movable>
      <Blank />
      <Movable id="body">
        <Line left={texts.salutation} />
        <Blank />
        <Box sx={{ lineHeight: `${rowH}px`, pl: pct(0) }}>{texts.intro}</Box>
        <Box sx={{ lineHeight: `${rowH}px` }}>
          {`Without Pay for the month of ${period.absenceRange}, as shown in their Log sheets with the request that the same`}
        </Box>
        <Box sx={{ lineHeight: `${rowH}px` }}>{texts.closing}</Box>
      </Movable>

      <Movable id="table">
        <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontSize: "inherit", fontFamily: "inherit", color: "inherit" }}>
          <colgroup>
            {widths.map((_, i) => <col key={i} style={{ width: colPct(i) }} />)}
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2} style={{ ...head, padding: 0, borderTop: MED, borderLeft: MED, borderBottom: THIN }}>No.<ColumnResizer index={0} /></th>
              <th rowSpan={2} style={{ ...head, borderTop: MED, borderBottom: THIN }}>NAMES<ColumnResizer index={1} /></th>
              <th style={{ ...head, borderTop: MED, height: rowH }}>INCLUSIVE DATES OF<ColumnResizer index={2} /></th>
              <th style={{ ...head, borderTop: MED }}>OFFICIAL<ColumnResizer index={3} /></th>
              <th rowSpan={2} style={{ ...head, borderTop: MED, borderBottom: THIN }}>DD<ColumnResizer index={4} /></th>
              <th rowSpan={2} style={{ ...head, borderTop: MED, borderBottom: THIN }}>HH<ColumnResizer index={5} /></th>
              <th rowSpan={2} style={{ ...head, borderTop: MED, borderRight: mmRight, borderBottom: THIN }}>MM<ColumnResizer index={6} /></th>
              {extra.map((col, i) => (
                <th
                  key={col.id}
                  rowSpan={2}
                  style={{ ...head, borderTop: MED, borderBottom: THIN, borderRight: i === extra.length - 1 ? MED : THIN, whiteSpace: "pre-wrap" }}
                >
                  {col.label || " "}
                  <ColumnResizer index={7 + i} />
                </th>
              ))}
            </tr>
            <tr>
              <th style={{ ...head, borderBottom: THIN, height: rowH }}>ABS/ UND/ LEAVE W/O PAY</th>
              <th style={{ ...head, borderBottom: THIN }}>TIME</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((entry, i) => (
              <SlotBlock
                key={entry.slot.row}
                entry={entry}
                isLast={i === rows.length - 1}
                rawDates={entry.emp ? rawDates[entry.emp.key] : undefined}
                editable={editable}
                editingKey={editingKey}
                setEditingKey={setEditingKey}
                onEditDates={onEditDates}
                extra={extra}
                extraValues={extraValues}
                onEditExtra={onEditExtra}
              />
            ))}
            <tr>
              <td colSpan={widths.length} style={{ padding: 0, borderTop: MED, height: 0 }} />
            </tr>
            {lastOfSubject && (
              <tr>
                <td colSpan={2} />
                <td style={{ ...head, fontWeight: "inherit", borderBottom: MED, height: rowH }}>nothing follows</td>
                <td colSpan={widths.length - 3} />
              </tr>
            )}
          </tbody>
        </table>
      </Movable>

      <Blank />
      <Movable id="note">
        {Array.from({ length: Math.max(2, noteLines.length) }, (_, i) => (
          <Box key={i} sx={{ display: "flex", minHeight: rowH, lineHeight: `${rowH}px` }}>
            <Box sx={{ width: pct(0, 1), flexShrink: 0, textAlign: "right", pr: 1 }}>{i === 0 ? "note:" : ""}</Box>
            <Box sx={{ width: pct(2, 6), whiteSpace: "normal" }}>{noteLines[i] || ""}</Box>
          </Box>
        ))}
      </Movable>
      <Movable id="signatures">
        <Line left="Prepared by:" />
        <Blank />
        <Line right={texts.closingWord} />
        <Box sx={{ lineHeight: `${rowH}px`, pl: pct(0), fontWeight: 700 }}>{String(preparedBy.name || "").toUpperCase() || " "}</Box>
        <Box sx={{ lineHeight: `${rowH}px`, pl: `calc(${pct(0)} + 10px)` }}>{preparedBy.title || " "}</Box>
        <Line right={texts.signerName} rightAlign="center" rightBold />
        <Line right={texts.signerTitle} rightAlign="center" />
      </Movable>
      {design.showFooter && (
        <Movable id="footer">
          <Box sx={{ display: "flex", alignItems: "center", lineHeight: `${rowH}px` }}>
            <Box sx={{ pl: pct(0), flex: 1 }}>{pageLabel}</Box>
            {/* The preparer's own mark (typed in step 3), not the one saved in the template. */}
            <Box sx={{ fontFamily: "'Brush Script MT', cursive", fontSize: "11px" }}>{String(preparedBy?.code || "").trim()}</Box>
          </Box>
        </Movable>
      )}

      {(design.elements || []).map((el) => <FreeElement key={el.id} el={el} />)}
    </Box>
  );
}

export default function AbstractFormPages({
  structure,
  layout,
  design: designProp = DEFAULT_ABSTRACT_DESIGN,
  /** Render every page at the exact paper size (used for the PDF). */
  fixedWidth = false,
  designMode = false,
  /** Selected block id, or "el:<id>" for a free element. */
  selected = null,
  onSelect,
  /** onDesignChange(updater, coalesceTag?) — updater receives the current design. */
  onDesignChange,
  preparedBy,
  notes,
  rawDates = {},
  editable = true,
  onEditDates,
  /** Typed values of added columns: { "<columnId>|<employeeKey>": text }. */
  extraValues = {},
  onEditExtra,
}) {
  const [editingKey, setEditingKey] = useState(null);
  const [liveWidths, setLiveWidths] = useState(null);
  if (!structure) return null;
  const design = normalizeAbstractDesign(designProp);
  const pages = layout.flatMap((month) =>
    month.plan.pages
      .filter((page) => page.subject && page.entries.some((entry) => entry.emp))
      .map((page, index) => ({ month, page, index })),
  );
  const ctx = {
    rowH: Number(design.rowHeight) || 20,
    wrap: !fixedWidth,
    design,
    designMode: designMode && !fixedWidth,
    selected,
    onSelect,
    onDesignChange,
    liveWidths,
    setLiveWidths,
  };
  return (
    <PageCtx.Provider value={ctx}>
      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
        {pages.map(({ month, page, index }) => (
          <AbstractPage
            key={`${month.year}-${month.month}-${index}`}
            structure={structure}
            fixedWidth={fixedWidth}
            period={month.period}
            subject={page.subject}
            entries={page.entries}
            pageNumber={index + 1}
            lastOfSubject={page.lastOfSubject !== false}
            extraValues={extraValues}
            onEditExtra={onEditExtra}
            preparedBy={preparedBy}
            notes={notes}
            rawDates={rawDates}
            editable={editable && !designMode && !fixedWidth}
            editingKey={editingKey}
            setEditingKey={setEditingKey}
            onEditDates={onEditDates}
          />
        ))}
      </Box>
    </PageCtx.Provider>
  );
}
