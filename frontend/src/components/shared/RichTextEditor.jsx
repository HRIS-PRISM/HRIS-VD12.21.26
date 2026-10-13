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
} from "@mui/icons-material";
import { looksLikeHtml, sanitizeRichText, toEditorHtml } from "../../utils/richText";

const contentSx = (accent) => ({
  "& ul, & ol": { pl: 3, my: 0.5 },
  "& li": { my: 0.15 },
  "& p": { m: 0 },
  "& a": { color: accent, textDecoration: "underline" },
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
}) => {
  const ref = useRef(null);
  const lastValue = useRef(null);
  const savedRange = useRef(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState({});
  const [link, setLink] = useState(null); // { url } while the link row is open

  // Load outside changes (opening another record) without moving the caret while typing.
  useEffect(() => {
    if (!ref.current || value === lastValue.current) return;
    ref.current.innerHTML = toEditorHtml(value);
    lastValue.current = value;
  }, [value]);

  const emit = () => {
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

  const clearFormatting = () => {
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
  const btn = (title, on, onClick, icon) => (
    <Tooltip title={title} enterDelay={400}>
      <IconButton
        size="small"
        aria-label={title}
        aria-pressed={!!on}
        // Keep the text selection: act on mousedown, never take focus.
        onMouseDown={(e) => {
          e.preventDefault();
          onClick();
        }}
        sx={{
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
        {btn("Bold (Ctrl+B)", active.bold, () => exec("bold"), <FormatBold />)}
        {btn("Italic (Ctrl+I)", active.italic, () => exec("italic"), <FormatItalic />)}
        {btn("Underline (Ctrl+U)", active.underline, () => exec("underline"), <FormatUnderlined />)}
        {divider()}
        {btn("Numbered list", active.ol, () => exec("insertOrderedList"), <FormatListNumbered />)}
        {btn("Bulleted list", active.ul, () => exec("insertUnorderedList"), <FormatListBulleted />)}
        {divider()}
        {btn("Insert link (Ctrl+K)", !!link, openLink, <InsertLink />)}
        {btn("Remove formatting", false, clearFormatting, <FormatClear />)}
      </Box>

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
        onInput={emit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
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
