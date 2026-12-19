// Measures the boundary between a page's last section and its footer in headless Chrome (qts-design
// 1.6.1: the footer is always a separate area). For each page, width and colour scheme it reads:
// the footer's computed background; the background actually painted just above the footer (the
// first opaque layer under that point); the vertical gap from the last content box of <main> (text,
// images, icons) to the footer's first content box; the contrast of every footer text and icon
// against the footer's background; and the keyboard focus ring of a footer link.
// The same file is used, unchanged, by the On & Off site.

/** WCAG contrast ratio of two [r, g, b] colours (0–255). */
export function contrastRatio(a, b) {
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((value) => {
      const c = value / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The minimum gap between the last content and the footer's first content, in CSS px. */
export const minimumGap = (width) => (width >= 768 ? 96 : 64);

// Runs in the page; returns plain JSON. Colours as [r, g, b, a].
const PROBE = String.raw`(() => {
  const parse = (value) => {
    const m = value.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const parts = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
  };
  const footer = document.querySelector('footer.site-footer');
  if (!footer) return { error: 'no footer.site-footer' };
  // Put the footer's top edge in the middle of the viewport (no smooth scrolling).
  window.scrollTo({ top: footer.getBoundingClientRect().top + window.scrollY - window.innerHeight / 2, behavior: 'instant' });
  const top = footer.getBoundingClientRect().top;
  const x = Math.round(window.innerWidth / 2);
  let above = null;
  let aboveElement = '';
  for (const element of document.elementsFromPoint(x, top - 1)) {
    const colour = parse(getComputedStyle(element).backgroundColor);
    if (colour && colour[3] > 0) {
      above = colour;
      aboveElement = element.tagName.toLowerCase() + (element.className && typeof element.className === 'string' ? '.' + element.className.trim().split(/\s+/).join('.') : '');
      break;
    }
  }
  const hidden = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || node.classList.contains('sr-only')) return true;
    }
    return false;
  };
  // Content boxes: non-empty text and images or icons, visible, with a size.
  const boxes = (root) => {
    const result = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent.trim() === '' || hidden(node.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 1 && rect.height > 1) result.push({ top: rect.top, bottom: rect.bottom, element: node.parentElement });
      }
    }
    for (const element of root.querySelectorAll('img, svg, video, canvas')) {
      if (hidden(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width > 1 && rect.height > 1) result.push({ top: rect.top, bottom: rect.bottom, element });
    }
    return result;
  };
  const main = document.querySelector('main');
  const lastContent = Math.max(...boxes(main).map((box) => box.bottom));
  const footerBoxes = boxes(footer);
  const firstContent = Math.min(...footerBoxes.map((box) => box.top));
  // Every footer text and icon colour (text: its element's colour; icons: currentColor).
  const colours = [];
  const seen = new Set();
  for (const { element } of footerBoxes) {
    const colour = getComputedStyle(element).color;
    const kind = element.closest('svg') ? 'icon' : 'text';
    const key = kind + colour;
    if (!seen.has(key)) {
      seen.add(key);
      colours.push({ kind, colour: parse(colour), sample: (element.textContent || element.getAttribute('aria-label') || element.tagName).trim().slice(0, 40) });
    }
  }
  // The keyboard focus ring of the first footer link (focus() without a pointer matches :focus-visible).
  const link = footer.querySelector('a');
  link.focus();
  const style = getComputedStyle(link);
  const focus = { visible: link.matches(':focus-visible'), colour: parse(style.outlineColor), width: parseFloat(style.outlineWidth), style: style.outlineStyle };
  link.blur();
  return {
    footer: parse(getComputedStyle(footer).backgroundColor),
    above,
    aboveElement,
    gap: Math.round((firstContent - lastContent) * 100) / 100,
    colours,
    focus,
  };
})()`;

/**
 * Loads each page at each width in light and dark and returns one row per combination:
 * { url, width, scheme, footer, above, aboveElement, gap, colours, focus } (colours as [r, g, b, a]).
 */
export async function measureFooters(page, urls, widths, schemes = ['light', 'dark']) {
  const rows = [];
  // A headless page has no window focus; without it :focus-visible styles never apply.
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (const scheme of schemes) {
    for (const width of widths) {
      await page.viewport(width, 900, { touch: width < 600, dark: scheme === 'dark' });
      for (const url of urls) {
        await page.open(url);
        rows.push({ url, width, scheme, ...(await page.evaluate(PROBE)) });
      }
    }
  }
  return rows;
}

/** The problems of the rows: an empty list when every footer is a separate area. */
export function footerProblems(rows) {
  const problems = [];
  for (const row of rows) {
    const at = `${row.url} ${row.width}px ${row.scheme}`;
    if (row.error) {
      problems.push(`${at}: ${row.error}`);
      continue;
    }
    if (row.footer[3] !== 1) problems.push(`${at}: the footer's background is not opaque`);
    const rgb = row.footer.slice(0, 3);
    const separation = row.above ? contrastRatio(rgb, row.above.slice(0, 3)) : 0;
    if (separation < 1.15) problems.push(`${at}: footer against ${row.aboveElement} above it ${separation.toFixed(3)}:1 (1.15 needed)`);
    if (!(row.gap >= minimumGap(row.width))) problems.push(`${at}: gap ${row.gap}px (${minimumGap(row.width)} needed)`);
    for (const { kind, colour, sample } of row.colours) {
      const ratio = contrastRatio(colour.slice(0, 3), rgb);
      const needed = kind === 'icon' ? 3 : 4.5;
      if (colour[3] !== 1 || ratio < needed) problems.push(`${at}: footer ${kind} "${sample}" ${ratio.toFixed(2)}:1 (${needed} needed)`);
    }
    const ring = row.focus.colour ? contrastRatio(row.focus.colour.slice(0, 3), rgb) : 0;
    if (!row.focus.visible || row.focus.style === 'none' || row.focus.width < 2 || ring < 3) {
      problems.push(`${at}: footer focus ring ${row.focus.style} ${row.focus.width}px, ${ring.toFixed(2)}:1 (3 needed)`);
    }
  }
  return problems;
}
