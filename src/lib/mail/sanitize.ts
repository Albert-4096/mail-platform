import DOMPurify from "isomorphic-dompurify";

// Mirrors blockRemoteImages' "block anything that isn't data:" policy, but for
// url(...) references inside style attribute values (e.g. CSS background-image
// tracking pixels), which DOMPurify does not sanitize on its own.
const STYLE_URL_RE = /url\(\s*(['"]?)(?!data:)([^'")]*)\1\s*\)/gi;

DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
  if (data.attrName === "style") {
    data.attrValue = data.attrValue.replace(STYLE_URL_RE, "");
  }
});

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "a", "b", "strong", "i", "em", "u", "p", "br", "ul", "ol", "li",
      "blockquote", "div", "span", "table", "thead", "tbody", "tr", "td", "th",
      "img", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "pre", "code",
    ],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "style", "class", "colspan", "rowspan"],
    ALLOW_DATA_ATTR: false,
  });
}

// Matches an <img> tag's src attribute, requiring a whitespace or "/" separator
// before it (not just "\s") so the classic <img/src=...> whitespace-equivalent
// bypass (cf. <svg/onload=...>) is still caught even if this ever runs on
// unsanitized markup. Expected to run on sanitizeHtml's output, not raw HTML.
const REMOTE_IMG_SRC_RE = /(<img\b[^>]*[\s/])src=("|')((?!data:)[^"']*)\2/gi;

export function blockRemoteImages(html: string): string {
  return html.replace(REMOTE_IMG_SRC_RE, (_match, prefix, quote, src) => `${prefix}data-blocked-src=${quote}${src}${quote}`);
}

export function allowRemoteImages(html: string): string {
  return html.replace(/data-blocked-src=/gi, "src=");
}
