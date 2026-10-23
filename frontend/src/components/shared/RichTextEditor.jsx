import React, { useEffect, useRef, useState } from "react";
import { Box, Button, IconButton, InputBase, Tooltip, Typography, alpha } from "@mui/material";
import {
  FormatBold,
  FormatItalic,
  FormatUnderlined,
  FormatListNumbered,
  FormatListBulleted,
  InsertLink,
  FormatClear,
  Close,
  Title,
  TextFields,
  BorderColor,
  Undo,
  Redo,
} from "@mui/icons-material";
import { looksLikeHtml, sanitizeRichText, toEditorHtml, styleMark, HEX_COLOR } from "../../utils/richText";

// quick picks; any other colour comes from the colour picker
const TEXT_PRESETS = ["#6d2323", "#9a6200", "#1b6b3a", "#1f5aa6", "#b3261e", "#7a3ea1"];
const BG_PRESETS = ["#ffe066", "#ffd6a5", "#ffc2d1", "#c7f0d2", "#bfdcff", "#e2d1f9"];
export const highlightSx = {
  "& mark": { color: "var(--hl-fg, inherit)", backgroundColor: "var(--hl-bg, transparent)", fontWeight: "inherit", fontSize: "inherit", lineHeight: "inherit", borderRadius: "4px" },
  "& mark[data-bg]": { px: "3px" },
};

const contentSx = (accent) => ({
  "& ul, & ol": { pl: 3, my: 0.5 },
  "& li": { my: 0.15 },
  "& p": { m: 0 },
  "& h2": { fontSize: "1.25rem", fontWeight: 800, lineHeight: 1.3, m: "10px 0 4px" },
  "& h3": { fontSize: "1.02rem", fontWeight: 700, lineHeight: 1.35, m: "8px 0 3px" },
  "& a": { color: accent, textDecoration: "underline" },
  ...highlightSx,
});

/**
 * Description field with a Google-Calendar-style toolbar:
 * bold · italic · underline | numbered · bulleted | link · clear formatting.
 * Emits sanitized HTML (or plain text when nothing is formatted).
 */
const RichTextEditor = ({
  value,
  onChange,
  placeholder = "Add description",
  accent = "#6d2323",
  minHeight = 72,
  maxHeight = 240,
  headings = false, // adds Heading / Subheading buttons (long-form pages such as About)
  basic = false, // only bold / italic / underline / clear formatting (short single-line text)
  toolbarExtra = null, // extra controls placed at the end of the toolbar (e.g. an attach button)
}) => {
  const ref = useRef(null);
  const lastValue = useRef(null);
  const savedRange = useRef(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState({});
  const [link, setLink] = useState(null); // { url } while the link row is open
  const [hlOpen, setHlOpen] = useState(false); // colour row under the toolbar

  // Load outside changes (opening another record) without moving the caret while typing.
  useEffect(() => {
    if (!ref.current || value === lastValue.current) return;
    ref.current.innerHTML = toEditorHtml(value);
    lastValue.current = value;
    resetHistory();
  }, [value]);

  // ── Undo / redo ─────────────────────────────────────────────────────────
  // The editor changes the DOM itself (highlight, headings, links), which the browser's own
  // undo cannot see, so it keeps its own history of snapshots (html + caret position).
  const history = useRef({ stack: [], idx: -1, at: 0 });
  const [histState, setHistState] = useState({ canUndo: false, canRedo: false });
  const syncHist = () => setHistState({ canUndo: history.current.idx > 0, canRedo: history.current.idx < history.current.stack.length - 1 });

  const getOffsets = () => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) return null;
    const range = sel.getRangeAt(0);
    const pre = range.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    return { start, end: start + range.toString().length };
  };
  const setOffsets = (offs) => {
    const el = ref.current;
    if (!el) return;
    const sel = window.getSelection();
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let pos = 0;
    let startSet = false;
    let node = walker.nextNode();
    const target = offs || { start: Infinity, end: Infinity };
    while (node) {
      const len = node.nodeValue.length;
      if (!startSet && target.start <= pos + len) {
        range.setStart(node, Math.max(0, target.start - pos));
        startSet = true;
      }
      if (startSet && target.end <= pos + len) {
        range.setEnd(node, Math.max(0, target.end - pos));
        break;
      }
      pos += len;
      node = walker.nextNode();
    }
    if (!startSet) {
      range.selectNodeContents(el);
      range.collapse(false);
    } else if (range.endContainer === document) {
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const resetHistory = () => {
    const el = ref.current;
    history.current = { stack: [{ html: el ? el.innerHTML : "", sel: null }], idx: 0, at: 0 };
    syncHist();
  };
  const record = (coalesce) => {
    const h = history.current;
    const el = ref.current;
    if (!el) return;
    const snap = { html: el.innerHTML, sel: getOffsets() };
    if (h.stack[h.idx] && h.stack[h.idx].html === snap.html) {
      h.stack[h.idx].sel = snap.sel;
      return;
    }
    const now = Date.now();
    h.stack = h.stack.slice(0, h.idx + 1);
    // typing in quick succession is one undo step
    if (coalesce && h.idx > 0 && now - h.at < 700) h.stack[h.idx] = snap;
    else {
      h.stack.push(snap);
      h.idx += 1;
      if (h.stack.length > 100) {
        h.stack.shift();
        h.idx -= 1;
      }
    }
    h.at = now;
    syncHist();
  };
  const restore = (idx) => {
    const h = history.current;
    const snap = h.stack[idx];
    const el = ref.current;
    if (!snap || !el) return;
    h.idx = idx;
    el.innerHTML = snap.html;
    el.focus();
    setOffsets(snap.sel);
    emit(false, true);
    syncHist();
  };
  const undo = () => {
    // a snapshot of the current state first, so pending typing is not lost
    record(false);
    const h = history.current;
    if (h.idx > 0) restore(h.idx - 1);
  };
  const redo = () => {
    const h = history.current;
    if (h.idx < h.stack.length - 1) restore(h.idx + 1);
  };

  const emit = (coalesce = false, skipRecord = false) => {
    const el = ref.current;
    if (!el) return;
    const text = el.textContent.replace(/\u200b/g, "").trim();
    let out;
    if (!text && !el.querySelector("li")) {
      out = "";
      if (el.innerHTML) el.innerHTML = ""; // shows the placeholder again
    } else if (!looksLikeHtml(el.innerHTML)) {
      out = el.textContent;
    } else {
      out = sanitizeRichText(el.innerHTML);
    }
    lastValue.current = out;
    onChange(out);
    if (!skipRecord) record(coalesce === true);
  };

  const selectionInside = () => {
    const sel = window.getSelection();
    return sel && sel.rangeCount > 0 && ref.current?.contains(sel.anchorNode) ? sel : null;
  };

  const refreshActive = () => {
    if (!selectionInside()) return;
    setActive({
      bold: document.queryCommandState("bold"),
      italic: document.queryCommandState("italic"),
      underline: document.queryCommandState("underline"),
      ol: document.queryCommandState("insertOrderedList"),
      ul: document.queryCommandState("insertUnorderedList"),
      mark: !!selectionInside()?.anchorNode?.parentElement?.closest?.("mark"),
      markText: selectionInside()?.anchorNode?.parentElement?.closest?.("mark")?.getAttribute("data-hl") || "",
      markBg: selectionInside()?.anchorNode?.parentElement?.closest?.("mark")?.getAttribute("data-bg") || "",
      block: String(document.queryCommandValue("formatBlock") || "").toLowerCase().replace(/[<>]/g, ""),
    });
  };

  useEffect(() => {
    document.addEventListener("selectionchange", refreshActive);
    return () => document.removeEventListener("selectionchange", refreshActive);
  });

  const exec = (cmd, arg) => {
    ref.current?.focus();
    document.execCommand("styleWithCSS", false, false);
    document.execCommand(cmd, false, arg);
    emit();
    refreshActive();
  };

  // Toggle: pressing the active heading again turns it back into normal text
  const setBlock = (tag) => exec("formatBlock", active.block === tag ? "<div>" : `<${tag}>`);

  // Colour the selection in <mark data-hl="text colour" data-bg="background">. Done on the DOM
  // range (not insertHTML) so a selection inside a heading stays inside it, and the bold /
  // italic / heading around or inside the selection is left as it was.
  const unwrapMark = (m) => m.replaceWith(...m.childNodes);
  const applyMark = (attr, color, coalesce = false) => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!selectionInside() && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    }
    if (!selectionInside()) return;
    const existing = sel.anchorNode?.parentElement?.closest?.("mark");
    if (existing && el.contains(existing)) {
      if (color === "none") existing.removeAttribute(attr);
      else existing.setAttribute(attr, color);
      if (!existing.getAttribute("data-hl") && !existing.getAttribute("data-bg")) unwrapMark(existing);
      else styleMark(existing);
      emit(coalesce);
      refreshActive();
      return;
    }
    if (color === "none" || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const frag = range.extractContents();
    frag.querySelectorAll("mark").forEach(unwrapMark);
    const mark = document.createElement("mark");
    mark.setAttribute(attr, color);
    styleMark(mark);
    mark.appendChild(frag);
    range.insertNode(mark);
    el.querySelectorAll("mark").forEach((m) => { if (!m.textContent) m.remove(); });
    const r = document.createRange();
    r.selectNodeContents(mark);
    sel.removeAllRanges();
    sel.addRange(r);
    savedRange.current = r.cloneRange();
    emit(coalesce);
    refreshActive();
  };

  const clearFormatting = () => {
    if (headings) exec("formatBlock", "<div>");
    exec("removeFormat");
    exec("unlink");
  };

  // ── Links ───────────────────────────────────────────────────────────────
  // True while the link row is open and not yet applied / cancelled. A ref so
  // blur, Enter and Apply can't apply the same link twice.
  const linkPending = useRef(false);

  const openLink = () => {
    const sel = selectionInside();
    savedRange.current = sel ? sel.getRangeAt(0).cloneRange() : null;
    const anchor = sel?.anchorNode?.parentElement?.closest?.("a");
    linkPending.current = true;
    setLink({ url: anchor?.getAttribute("href") || "" });
  };

  const cancelLink = () => {
    linkPending.current = false;
    setLink(null);
  };

  /** fromBlur: the user clicked elsewhere (e.g. Save) with a link still typed. */
  const applyLink = (fromBlur = false) => {
    if (!linkPending.current) return;
    linkPending.current = false;
    let url = (link?.url || "").trim();
    if (fromBlur === true) {
      // Close the row only after that click lands — removing it now shifts the
      // layout and the click would miss the button it was aimed at.
      let timer;
      const close = () => {
        window.removeEventListener("click", close, true);
        clearTimeout(timer);
        setTimeout(() => setLink(null), 0);
      };
      window.addEventListener("click", close, true);
      timer = setTimeout(close, 500);
    } else {
      setLink(null);
    }
    if (!url) return;
    if (!/^(https?:|mailto:)/i.test(url)) url = `https://${url}`;
    const el = ref.current;
    el.focus();
    const sel = window.getSelection();
    if (savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    } else {
      // No caret yet — add the link at the end.
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    if (sel.isCollapsed) {
      const safe = url.replace(/"/g, "%22");
      exec("insertHTML", `<a href="${safe}">${safe.replace(/</g, "&lt;")}</a>&nbsp;`);
    } else {
      exec("createLink", url);
    }
  };

  // ── Toolbar ─────────────────────────────────────────────────────────────
  const btn = (title, on, onClick, icon, disabled = false) => (
    <Tooltip title={title} enterDelay={400}>
      <IconButton
        size="small"
        aria-label={title}
        aria-pressed={!!on}
        // Keep the text selection: act on mousedown, never take focus.
        onMouseDown={(e) => {
          e.preventDefault();
          if (!disabled) onClick();
        }}
        sx={{
          opacity: disabled ? 0.35 : 1,
          width: 30,
          height: 30,
          borderRadius: "6px",
          color: on ? accent : "#5f6368",
          bgcolor: on ? alpha(accent, 0.12) : "transparent",
          "&:hover": { bgcolor: on ? alpha(accent, 0.16) : "rgba(0,0,0,0.06)" },
          "& .MuiSvgIcon-root": { fontSize: 18 },
        }}
      >
        {icon}
      </IconButton>
    </Tooltip>
  );
  const divider = (key) => <Box key={key} sx={{ width: "1px", height: 18, bgcolor: "rgba(0,0,0,0.12)", mx: 0.5 }} />;

  return (
    <Box
      sx={{
        borderRadius: "8px",
        border: `${focused ? 1.5 : 1}px solid ${focused ? accent : alpha(accent, 0.14)}`,
        bgcolor: "#fff",
        transition: "border-color 0.15s",
        "&:hover": { borderColor: accent },
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 0.25,
          px: 0.75,
          py: 0.5,
          borderBottom: `1px solid ${alpha(accent, 0.08)}`,
          bgcolor: alpha(accent, 0.025),
          borderRadius: "8px 8px 0 0",
        }}
      >
        {!basic && <>
          {btn("Undo (Ctrl+Z)", false, undo, <Undo />, !histState.canUndo)}
          {btn("Redo (Ctrl+Y)", false, redo, <Redo />, !histState.canRedo)}
          {divider("ur")}
        </>}
        {headings && (
          <>
            {btn("Heading", active.block === "h2", () => setBlock("h2"), <Title />)}
            {btn("Subheading", active.block === "h3", () => setBlock("h3"), <TextFields />)}
            {divider("h")}
          </>
        )}
        {headings && <>{btn("Text color and highlight", active.mark || hlOpen, () => {
          const sel = selectionInside();
          if (sel) savedRange.current = sel.getRangeAt(0).cloneRange();
          setHlOpen((o) => !o);
        }, <BorderColor />)}{divider("hl")}</>}
        {btn("Bold (Ctrl+B)", active.bold, () => exec("bold"), <FormatBold />)}
        {btn("Italic (Ctrl+I)", active.italic, () => exec("italic"), <FormatItalic />)}
        {btn("Underline (Ctrl+U)", active.underline, () => exec("underline"), <FormatUnderlined />)}
        {divider()}
        {!basic && <>
          {btn("Numbered list", active.ol, () => exec("insertOrderedList"), <FormatListNumbered />)}
          {btn("Bulleted list", active.ul, () => exec("insertUnorderedList"), <FormatListBulleted />)}
          {divider()}
          {btn("Insert link (Ctrl+K)", !!link, openLink, <InsertLink />)}
        </>}
        {btn("Remove formatting", false, clearFormatting, <FormatClear />)}
        {toolbarExtra && <>{divider("extra")}{toolbarExtra}</>}
      </Box>

      {hlOpen && headings && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, px: 1.25, py: 0.75, borderBottom: `1px solid ${alpha(accent, 0.08)}` }}>
          {[
            { attr: "data-hl", label: "Text color", cur: active.markText, presets: TEXT_PRESETS, fallback: "#6d2323", swatch: (c) => <Typography component="span" sx={{ fontSize: "0.8rem", fontWeight: 800, lineHeight: 1, color: c }}>A</Typography> },
            { attr: "data-bg", label: "Highlight", cur: active.markBg, presets: BG_PRESETS, fallback: "#ffe066", swatch: (c) => <Box sx={{ width: 15, height: 15, borderRadius: "4px", bgcolor: c, border: "1px solid rgba(0,0,0,0.18)" }} /> },
          ].map((row, ri) => (
            <Box key={row.attr} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Typography sx={{ fontSize: "0.72rem", color: "#5f6368", width: 70, flexShrink: 0 }}>{row.label}</Typography>
              {row.presets.map((c) => (
                <Box
                  key={c}
                  role="button"
                  aria-label={`${row.label} ${c}`}
                  onMouseDown={(e) => { e.preventDefault(); applyMark(row.attr, c); }}
                  sx={{ width: 24, height: 24, borderRadius: "6px", cursor: "pointer", display: "grid", placeItems: "center", border: `1.5px solid ${String(row.cur).toLowerCase() === c ? "#5f6368" : "transparent"}`, "&:hover": { bgcolor: "rgba(0,0,0,0.06)" } }}
                >
                  {row.swatch(c)}
                </Box>
              ))}
              <Tooltip title="Pick any color">
                <Box
                  component="label"
                  onMouseDown={() => {
                    const sel = selectionInside();
                    if (sel) savedRange.current = sel.getRangeAt(0).cloneRange();
                  }}
                  sx={{ position: "relative", width: 24, height: 24, borderRadius: "6px", cursor: "pointer", display: "grid", placeItems: "center", overflow: "hidden", background: "conic-gradient(#e53935, #fdd835, #43a047, #1e88e5, #8e24aa, #e53935)", border: "1.5px solid rgba(0,0,0,0.15)" }}
                >
                  <input
                    type="color"
                    aria-label={`Custom ${row.label.toLowerCase()}`}
                    value={HEX_COLOR.test(row.cur || "") ? row.cur : row.fallback}
                    onChange={(e) => applyMark(row.attr, e.target.value, true)}
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: 0, padding: 0 }}
                  />
                </Box>
              </Tooltip>
              <Button size="small" onMouseDown={(e) => { e.preventDefault(); applyMark(row.attr, "none"); }} sx={{ minWidth: 0, textTransform: "none", fontSize: "0.72rem", color: "#5f6368" }}>None</Button>
              {ri === 0 && <IconButton size="small" onMouseDown={(e) => { e.preventDefault(); setHlOpen(false); }} aria-label="Close colours" sx={{ ml: "auto", p: 0.25 }}><Close sx={{ fontSize: 15 }} /></IconButton>}
            </Box>
          ))}
        </Box>
      )}

      {link && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            px: 1.25,
            py: 0.5,
            borderBottom: `1px solid ${alpha(accent, 0.08)}`,
          }}
        >
          <InsertLink sx={{ fontSize: 16, color: "#5f6368" }} />
          <InputBase
            autoFocus
            fullWidth
            placeholder="Paste or type a link"
            value={link.url}
            onChange={(e) => setLink({ url: e.target.value })}
            // Leaving the field (e.g. clicking Save) still applies the typed link.
            onBlur={() => applyLink(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                cancelLink();
              }
            }}
            sx={{ fontSize: "0.8rem" }}
          />
          <Button
            size="small"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyLink()}
            sx={{ minWidth: 0, textTransform: "none", fontWeight: 700, color: accent }}
          >
            Apply
          </Button>
          <IconButton
            size="small"
            onMouseDown={(e) => e.preventDefault()} // keep focus so blur doesn't apply
            onClick={cancelLink}
            aria-label="Cancel link"
            sx={{ p: 0.25 }}
          >
            <Close sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>
      )}

      <Box
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        data-placeholder={placeholder}
        onInput={() => emit(true)}
        onBeforeInput={(e) => {
          const t = e.nativeEvent?.inputType;
          if (t === "historyUndo") { e.preventDefault(); undo(); }
          else if (t === "historyRedo") { e.preventDefault(); redo(); }
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          const mod = e.ctrlKey || e.metaKey;
          if (mod && (e.key === "z" || e.key === "Z")) {
            e.preventDefault();
            if (e.shiftKey) redo();
            else undo();
            return;
          }
          if (mod && (e.key === "y" || e.key === "Y")) {
            e.preventDefault();
            redo();
            return;
          }
          if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
            e.preventDefault();
            openLink();
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData.getData("text/html");
          const text = e.clipboardData.getData("text/plain");
          document.execCommand("styleWithCSS", false, false);
          if (html) document.execCommand("insertHTML", false, sanitizeRichText(html));
          else document.execCommand("insertText", false, text);
          emit();
        }}
        sx={{
          px: 1.5,
          py: 1,
          minHeight,
          maxHeight,
          overflowY: "auto",
          outline: "none",
          fontFamily: (t) => t.typography.fontFamily,
          fontSize: "0.85rem",
          lineHeight: 1.6,
          color: "#1a1a1a",
          wordBreak: "break-word",
          cursor: "text",
          ...contentSx(accent),
          "&:empty:before": { content: "attr(data-placeholder)", color: "#a0a0a0", pointerEvents: "none" },
        }}
      />
    </Box>
  );
};

/**
 * Shows a description: formatted HTML (sanitized) or old plain text with its
 * line breaks. `fallback` is shown when empty.
 */
export const RichTextView = ({ value, fallback = "", accent = "#6d2323", sx }) => {
  const v = value || "";
  if (!v) return fallback ? <Typography sx={sx}>{fallback}</Typography> : null;
  if (!looksLikeHtml(v)) return <Typography sx={{ ...sx, whiteSpace: "pre-line" }}>{v}</Typography>;
  return (
    <Typography
      component="div"
      sx={{ ...sx, whiteSpace: "normal", ...contentSx(accent) }}
      dangerouslySetInnerHTML={{ __html: sanitizeRichText(v) }}
    />
  );
};

export default RichTextEditor;
