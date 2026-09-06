import DOMPurify from "isomorphic-dompurify";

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

const REMOTE_IMG_SRC_RE = /(<img\b[^>]*\s)src=("|')((?!data:)[^"']*)\2/gi;

export function blockRemoteImages(html: string): string {
  return html.replace(REMOTE_IMG_SRC_RE, (_match, prefix, quote, src) => `${prefix}data-blocked-src=${quote}${src}${quote}`);
}

export function allowRemoteImages(html: string): string {
  return html.replace(/data-blocked-src=/gi, "src=");
}
