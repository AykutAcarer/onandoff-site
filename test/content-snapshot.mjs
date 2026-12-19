// The content of a page between its header and footer, for the snapshot tests of the legal and support
// pages: visible text (whitespace normalised) and ids, in page order. Chrome that the design system adds
// around the text is left out: the app sub-navigation, the table of contents (built from the page's own
// headings) and the Trademarks blocks of the Impressum (tested on their own).
const decode = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** The part of a page between </header> and <footer, without the sub-navigation, contents and trademark blocks. */
export function contentHtml(html) {
  const start = html.indexOf('</header>');
  const end = html.indexOf('<footer');
  if (start === -1 || end === -1) throw new Error('Page without header or footer.');
  return html
    .slice(start + '</header>'.length, end)
    .replace(/<nav class="app-subnav"[\s\S]*?<\/nav>/g, '')
    .replace(/<nav class="toc"[\s\S]*?<\/nav>/g, '')
    .replace(/<div class="trademarks-block"[\s\S]*?<\/div>/g, '');
}

/** Visible text of the content, whitespace normalised. */
export function pageText(html) {
  return decode(contentHtml(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Every id attribute of a whole page, in order. */
export function pageIds(html) {
  return [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
}

/** The pages whose text must not change, by their output path. */
export const SNAPSHOT_PAGES = [
  'privacy/index.html',
  'tr/privacy/index.html',
  'terms/index.html',
  'tr/terms/index.html',
  'support/index.html',
  'tr/support/index.html',
  'impressum/index.html',
];
