/**
 * Rich-text descriptions (announcements, suspensions, holidays).
 *
 * `about` may hold either old plain text or HTML from RichTextEditor
 * (<b>, <i>, <u>, lists, links). Always render through RichTextView or
 * richTextToPlain — never inject the raw string.
 */
import DOMPurify from "dompurify";

const ALLOWED_TAGS = ["mark", "h2", "h3", "h4", "b", "strong", "i", "em", "u", "ol", "ul", "li", "a", "br", "p", "div", "span"];
const ALLOWED_ATTR = ["href", "data-hl", "data-bg"];
/** Highlight colours the editor offers (anything else falls back to the default). */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
// colour names used by earlier saves
const LEGACY_FG = { maroon: "#6d2323", gold: "#9a6200", green: "#1b6b3a", blue: "#1f5aa6", red: "#b3261e" };
const LEGACY_BG = { maroon: "rgba(109,35,35,0.18)", gold: "rgba(250,190,40,0.45)", green: "rgba(60,180,100,0.3)", blue: "rgba(60,130,230,0.26)", red: "rgba(230,70,60,0.24)" };

/**
 * <mark data-hl="#rrggbb" data-bg="#rrggbb">: the style is rebuilt here from the two data
 * attributes (only a valid hex or a known old name is accepted), never taken from the saved HTML.
 */
export const styleMark = (m) => {
  const fg = m.getAttribute("data-hl") || "";
  const bg = m.getAttribute("data-bg") || "";
  const fgv = HEX_COLOR.test(fg) ? fg : LEGACY_FG[fg];
  const bgv = HEX_COLOR.test(bg) ? bg : LEGACY_BG[bg];
  if (!fgv) m.removeAttribute("data-hl");
  if (!bgv) m.removeAttribute("data-bg");
  const style = [fgv && `--hl-fg:${fgv}`, bgv && `--hl-bg:${bgv}`].filter(Boolean).join(";");
  if (style) m.setAttribute("style", style);
  else m.removeAttribute("style");
};

/** True when the string contains formatting tags (vs. old plain text). */
export const looksLikeHtml = (s) =>
  /<\/?(mark|h2|h3|h4|b|strong|i|em|u|ol|ul|li|a|br|p|div|span)\b[^>]*>/i.test(String(s || ""));

/** Keep only the formatting the editor produces; links open in a new tab. */
export const sanitizeRichText = (html) => {
  const clean = DOMPurify.sanitize(String(html || ""), { ALLOWED_TAGS, ALLOWED_ATTR });
  const tpl = document.createElement("template");
  tpl.innerHTML = clean;
  tpl.content.querySelectorAll("mark").forEach(styleMark);
  tpl.content.querySelectorAll("a").forEach((a) => {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  });
  return tpl.innerHTML;
};

const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Value → HTML for the editor (plain text keeps its line breaks). */
export const toEditorHtml = (value) => {
  const v = String(value || "");
  if (!v) return "";
  return looksLikeHtml(v) ? sanitizeRichText(v) : escapeHtml(v).replace(/\n/g, "<br>");
};

/** Rich text → readable plain text (previews, truncation, search). */
export const richTextToPlain = (value) => {
  const v = String(value || "");
  if (!looksLikeHtml(v)) return v;
  const tpl = document.createElement("template");
  tpl.innerHTML = sanitizeRichText(v);
  const root = tpl.content;
  root.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  root.querySelectorAll("li").forEach((li) => {
    li.prepend("• ");
    li.append("\n");
  });
  root.querySelectorAll("p, div, ul, ol").forEach((el) => el.append("\n"));
  return root.textContent.replace(/\n{3,}/g, "\n\n").trim();
};
