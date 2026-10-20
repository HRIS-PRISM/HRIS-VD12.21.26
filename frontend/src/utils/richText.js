/**
 * Rich-text descriptions (announcements, suspensions, holidays).
 *
 * `about` may hold either old plain text or HTML from RichTextEditor
 * (<b>, <i>, <u>, lists, links). Always render through RichTextView or
 * richTextToPlain — never inject the raw string.
 */
import DOMPurify from "dompurify";

const ALLOWED_TAGS = ["b", "strong", "i", "em", "u", "ol", "ul", "li", "a", "br", "p", "div", "span"];
const ALLOWED_ATTR = ["href"];

/** True when the string contains formatting tags (vs. old plain text). */
export const looksLikeHtml = (s) =>
  /<\/?(b|strong|i|em|u|ol|ul|li|a|br|p|div|span)\b[^>]*>/i.test(String(s || ""));

/** Keep only the formatting the editor produces; links open in a new tab. */
export const sanitizeRichText = (html) => {
  const clean = DOMPurify.sanitize(String(html || ""), { ALLOWED_TAGS, ALLOWED_ATTR });
  const tpl = document.createElement("template");
  tpl.innerHTML = clean;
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
