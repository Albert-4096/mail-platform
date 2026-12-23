const URL_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g;

// The reader only renders HTML, so plain-text mail is escaped, its links made
// clickable and its line breaks kept.
export function textToHtml(text: string): string {
  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let html = "";
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const url = escape(match[0]);
    html += `${escape(text.slice(last, match.index))}<a href="${url}">${url}</a>`;
    last = match.index + match[0].length;
  }
  return `<div style="white-space:pre-wrap">${html}${escape(text.slice(last))}</div>`;
}
