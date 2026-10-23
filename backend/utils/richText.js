const sanitizeHtml = require('sanitize-html');

// Mirrors frontend/src/utils/richText.js: only the formatting the editor produces is kept
const HEX = /^#[0-9a-f]{6}$/i;
const RICH_OPTIONS = {
  allowedTags: ['mark', 'h2', 'h3', 'h4', 'b', 'strong', 'i', 'em', 'u', 'ol', 'ul', 'li', 'a', 'br', 'p', 'div', 'span'],
  allowedAttributes: { a: ['href'], mark: ['data-hl', 'data-bg'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer' }),
  },
  exclusiveFilter: () => false,
};

/** Clean user-supplied message HTML. Plain text passes through (entity-escaped). */
function sanitizeRich(input) {
  let out = sanitizeHtml(String(input ?? ''), RICH_OPTIONS);
  // highlight colours must be plain #rrggbb
  out = out.replace(/ data-(hl|bg)="([^"]*)"/g, (m, _k, v) => (HEX.test(v) ? m : ''));
  return out.trim();
}

/** Plain-text version (audit logs, notification previews). */
function richToText(input) {
  const withBreaks = String(input ?? '').replace(/<\/(p|div|li|h[2-4])>|<br\s*\/?>/gi, '\n');
  return sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {}, textFilter: (t) => t })
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

module.exports = { sanitizeRich, richToText };
