export interface Segment {
  text: string;
  kind: 'text' | 'expr' | 'open';
}

/** Split a string into plain text and `{…}` expressions (honours `\{` escapes). */
export function tokenize(text: string): Segment[] {
  const out: Segment[] = [];
  let buf = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '{') {
      buf += '\\{';
      i += 2;
      continue;
    }
    if (ch === '{') {
      const close = text.indexOf('}', i + 1);
      const nl = text.indexOf('\n', i + 1);
      if (close === -1 || (nl !== -1 && nl < close)) {
        if (buf) out.push({ text: buf, kind: 'text' });
        buf = '';
        const end = nl === -1 ? text.length : nl;
        out.push({ text: text.slice(i, end), kind: 'open' });
        i = end;
        continue;
      }
      if (buf) out.push({ text: buf, kind: 'text' });
      buf = '';
      out.push({ text: text.slice(i, close + 1), kind: 'expr' });
      i = close + 1;
      continue;
    }
    buf += ch;
    i++;
  }
  if (buf) out.push({ text: buf, kind: 'text' });
  return out;
}

export function hasTemplate(text: string): boolean {
  return tokenize(text).some((s) => s.kind === 'expr');
}

export type CaretContext =
  | { mode: 'path'; query: string; from: number; to: number }
  | { mode: 'filter'; query: string; from: number; to: number };

/** Determine whether the caret is inside an open `{…` expression; returns replace range + query. */
export function caretContext(text: string, caret: number): CaretContext | null {
  let i = caret - 1;
  while (i >= 0) {
    const ch = text[i];
    if (ch === '}' || ch === '\n') return null;
    if (ch === '{') {
      if (i > 0 && text[i - 1] === '\\') return null;
      break;
    }
    i--;
  }
  if (i < 0) return null;
  const start = i + 1;
  const inner = text.slice(start, caret);
  const pipe = inner.lastIndexOf('|');
  if (pipe >= 0) {
    const segStart = start + pipe + 1;
    const seg = text.slice(segStart, caret);
    const lead = seg.length - seg.trimStart().length;
    return { mode: 'filter', query: seg.trim(), from: segStart + lead, to: caret };
  }
  const lead = inner.length - inner.trimStart().length;
  return { mode: 'path', query: inner.trim(), from: start + lead, to: caret };
}

/* ───────── caret pixel coordinates (mirror-div technique) ───────── */

/** DOMRect-compatible plain object (works outside the browser too). */
export function makeRect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({ x, y, width, height }) } as DOMRect;
}

const MIRROR_PROPS = [
  'direction', 'boxSizing', 'width', 'height', 'overflowX', 'overflowY',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontSizeAdjust', 'lineHeight', 'fontFamily', 'fontFeatureSettings',
  'textAlign', 'textTransform', 'textIndent', 'textDecoration', 'letterSpacing', 'wordSpacing', 'tabSize',
] as const;

/** Viewport rect of the caret at `position` inside an input/textarea. */
export function caretRect(el: HTMLInputElement | HTMLTextAreaElement, position: number): DOMRect {
  const isInput = el.nodeName === 'INPUT';
  const div = document.createElement('div');
  document.body.appendChild(div);
  const style = div.style;
  const computed = getComputedStyle(el);
  style.whiteSpace = isInput ? 'pre' : 'pre-wrap';
  if (!isInput) style.overflowWrap = 'break-word';
  style.position = 'absolute';
  style.visibility = 'hidden';
  style.top = '0';
  style.left = '-9999px';
  for (const p of MIRROR_PROPS) (style as unknown as Record<string, string>)[p] = computed[p as keyof CSSStyleDeclaration] as string;
  if (isInput) style.overflow = 'hidden';
  div.textContent = el.value.slice(0, position);
  const span = document.createElement('span');
  span.textContent = el.value.slice(position) || '.';
  div.appendChild(span);
  const lineHeight = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.4;
  const top = span.offsetTop + parseInt(computed.borderTopWidth) - el.scrollTop;
  const left = span.offsetLeft + parseInt(computed.borderLeftWidth) - el.scrollLeft;
  document.body.removeChild(div);
  const r = el.getBoundingClientRect();
  return makeRect(r.left + Math.min(left, r.width - 8), r.top + Math.min(top, r.height - lineHeight), 1, lineHeight);
}
