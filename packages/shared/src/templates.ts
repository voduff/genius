/**
 * Template language shared by the editor (autocomplete, validation) and the runtime (rendering).
 *
 *   "Hello {user.username | upper}!"     → text with an interpolated expression
 *   "{var.items}"                        → whole-string expression: the raw value (list) is returned
 *   "\{literal\}"                        → escaped braces
 *
 * Expression grammar (inside braces):
 *   expr   := head ( '|' filter )*
 *   head   := path | literal
 *   path   := segment ( '.' segment )*         segment = [A-Za-z0-9_$-]+ (numeric segments index arrays)
 *   filter := name ( ':' arg ( ',' arg )* )?
 *   arg    := "string" | 'string' | number | true | false | null | path
 * Anything in braces that does not parse (e.g. JSON like {"a": 1}) is left as literal text.
 */

/** Filters supported by the runtime template renderer: `{value | name:arg}`. Used by the editor for autocomplete. */
export interface TemplateFilterDoc {
  name: string;
  description: string;
  /** e.g. 'round:2' */
  example: string;
}

/** Context roots (see ARCHITECTURE.md). */
export const TEMPLATE_ROOTS = ['user', 'member', 'guild', 'server', 'channel', 'message', 'interaction', 'option', 'modal', 'var', 'event', 'loop', 'error', 'bot', 'time'] as const;

/** Every filter implemented by the runtime renderer (kept in sync by a runtime test). */
export const TEMPLATE_FILTERS: TemplateFilterDoc[] = [
  // text
  { name: 'upper', description: 'UPPERCASE', example: '{user.username | upper}' },
  { name: 'lower', description: 'lowercase', example: '{user.username | lower}' },
  { name: 'capitalize', description: 'Uppercase the first letter', example: '{option.word | capitalize}' },
  { name: 'title', description: 'Title Case Every Word', example: '{option.name | title}' },
  { name: 'trim', description: 'Remove surrounding whitespace', example: '{message.content | trim}' },
  { name: 'truncate', description: 'Shorten to N characters (adds …)', example: '{message.content | truncate:100}' },
  { name: 'replace', description: 'Replace all occurrences', example: '{message.content | replace:"foo","bar"}' },
  { name: 'pad_start', description: 'Pad at the start to a length', example: '{var.n | pad_start:3,"0"}' },
  { name: 'pad_end', description: 'Pad at the end to a length', example: '{var.name | pad_end:10}' },
  { name: 'escape_markdown', description: 'Escape Discord markdown characters', example: '{user.username | escape_markdown}' },
  { name: 'url_encode', description: 'Encode for use in a URL', example: 'https://x.com/?q={option.query | url_encode}' },
  { name: 'base64', description: 'Base64-encode', example: '{var.text | base64}' },
  { name: 'base64_decode', description: 'Base64-decode', example: '{var.encoded | base64_decode}' },
  { name: 'split', description: 'Split text into a list', example: '{option.tags | split:","}' },
  { name: 'contains', description: 'true if text/list contains the value', example: '{message.content | contains:"hello"}' },
  // fallback & types
  { name: 'default', description: 'Fallback when empty', example: '{option.reason | default:"No reason"}' },
  { name: 'json', description: 'Convert to JSON text', example: '{var.response.data | json}' },
  { name: 'pretty', description: 'Pretty-printed JSON (in a code block)', example: '{var.data | pretty}' },
  { name: 'parse_json', description: 'Parse JSON text into a value', example: '{var.text | parse_json}' },
  { name: 'string', description: 'Convert to text', example: '{var.count | string}' },
  { name: 'number', description: 'Convert to a number (NaN → 0)', example: '{option.amount | number}' },
  { name: 'bool', description: 'Convert to true/false', example: '{var.flag | bool}' },
  // numbers
  { name: 'round', description: 'Round to N decimals', example: '{var.avg | round:2}' },
  { name: 'floor', description: 'Round down', example: '{var.x | floor}' },
  { name: 'ceil', description: 'Round up', example: '{var.x | ceil}' },
  { name: 'abs', description: 'Absolute value', example: '{var.diff | abs}' },
  { name: 'plus', description: 'Add a number', example: '{loop.index | plus:1}' },
  { name: 'minus', description: 'Subtract a number', example: '{var.hp | minus:10}' },
  { name: 'times', description: 'Multiply', example: '{var.price | times:2}' },
  { name: 'divide', description: 'Divide', example: '{var.total | divide:4}' },
  { name: 'mod', description: 'Remainder', example: '{var.n | mod:2}' },
  { name: 'format_number', description: 'Thousands separators (optional decimals)', example: '{var.coins | format_number}' },
  { name: 'ordinal', description: '1 → 1st, 2 → 2nd', example: '{var.rank | ordinal}' },
  // lists
  { name: 'length', description: 'Length of text or list', example: '{var.items | length}' },
  { name: 'join', description: 'Join a list into text', example: '{member.roles | join:", "}' },
  { name: 'first', description: 'First item / character', example: '{var.items | first}' },
  { name: 'last', description: 'Last item / character', example: '{var.items | last}' },
  { name: 'at', description: 'Item at index (negative from end)', example: '{var.items | at:-2}' },
  { name: 'slice', description: 'Part of a list/text: start,end', example: '{var.items | slice:0,5}' },
  { name: 'reverse', description: 'Reverse a list or text', example: '{var.items | reverse}' },
  { name: 'sort', description: 'Sort a list (optional property)', example: '{var.items | sort:"value"}' },
  { name: 'unique', description: 'Remove duplicate items', example: '{var.items | unique}' },
  { name: 'map', description: 'Pick a property from each item', example: '{var.leaderboard | map:"mention"}' },
  { name: 'sum', description: 'Sum of a list of numbers', example: '{var.scores | sum}' },
  { name: 'random', description: 'Random item of a list', example: '{var.answers | random}' },
  { name: 'keys', description: 'Object keys', example: '{var.obj | keys}' },
  { name: 'values', description: 'Object values', example: '{var.obj | values}' },
  // discord
  { name: 'mention', description: 'User ID → <@id>', example: '{var.winnerId | mention}' },
  { name: 'channel_mention', description: 'Channel ID → <#id>', example: '{var.channelId | channel_mention}' },
  { name: 'role_mention', description: 'Role ID → <@&id>', example: '{var.roleId | role_mention}' },
  { name: 'timestamp', description: 'Date → Discord timestamp (style t T d D f F R)', example: '{member.joinedAt | timestamp:"R"}' },
  // dates
  { name: 'date', description: 'Format a date (pattern, optional timezone)', example: '{time.now | date:"YYYY-MM-DD HH:mm","Europe/Paris"}' },
  { name: 'unix', description: 'Date → unix seconds', example: '{member.joinedAt | unix}' },
  { name: 'from_now', description: 'Date → relative text ("3 hours ago")', example: '{user.createdAt | from_now}' },
  { name: 'duration', description: 'Seconds → "1h 30m"', example: '{var.cooldown.remaining | duration}' },
];

/* ───────────────────────── parser ───────────────────────── */

export type TemplateArg = { kind: 'literal'; value: unknown } | { kind: 'path'; path: string[] };

export interface TemplateFilterCall {
  name: string;
  args: TemplateArg[];
}

export interface TemplateExpr {
  head: TemplateArg;
  filters: TemplateFilterCall[];
}

export type TemplatePart = { kind: 'text'; text: string } | { kind: 'expr'; expr: TemplateExpr; source: string };

const SEGMENT_RE = /^[A-Za-z0-9_$-]+$/;

/** Parse the inside of `{…}`; returns null when it is not a valid expression. */
export function parseExpression(src: string): TemplateExpr | null {
  let i = 0;
  const n = src.length;
  const ws = () => {
    while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\n' || src[i] === '\r')) i++;
  };
  const readArg = (): TemplateArg | null => {
    ws();
    if (i >= n) return null;
    const c = src[i];
    if (c === '"' || c === "'") {
      let out = '';
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === '\\' && i + 1 < n) {
          const e = src[i + 1];
          out += e === 'n' ? '\n' : e === 't' ? '\t' : e;
          i += 2;
        } else out += src[i++];
      }
      if (i >= n) return null; // unterminated
      i++;
      return { kind: 'literal', value: out };
    }
    const start = i;
    while (i < n && /[A-Za-z0-9_$.\-+]/.test(src[i])) i++;
    const tok = src.slice(start, i);
    if (!tok) return null;
    if (/^[-+]?\d+(\.\d+)?$/.test(tok)) return { kind: 'literal', value: Number(tok) };
    if (tok === 'true' || tok === 'false') return { kind: 'literal', value: tok === 'true' };
    if (tok === 'null') return { kind: 'literal', value: null };
    const path = tok.split('.');
    if (!path.every((s) => SEGMENT_RE.test(s))) return null;
    if (!/^[A-Za-z_$]/.test(path[0])) return null;
    return { kind: 'path', path };
  };

  const head = readArg();
  if (!head) return null;
  const filters: TemplateFilterCall[] = [];
  ws();
  while (i < n) {
    if (src[i] !== '|') return null;
    i++;
    ws();
    const start = i;
    while (i < n && /[A-Za-z0-9_]/.test(src[i])) i++;
    const name = src.slice(start, i);
    if (!name) return null;
    const args: TemplateArg[] = [];
    ws();
    if (src[i] === ':') {
      i++;
      for (;;) {
        const a = readArg();
        if (!a) return null;
        args.push(a);
        ws();
        if (src[i] === ',') {
          i++;
          continue;
        }
        break;
      }
    }
    filters.push({ name, args });
    ws();
  }
  return { head, filters };
}

/** Split a string into literal text and `{expression}` parts. Pure; safe for the editor. */
export function parseTemplate(input: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let text = '';
  let i = 0;
  const n = input.length;
  while (i < n) {
    const c = input[i];
    if (c === '\\' && (input[i + 1] === '{' || input[i + 1] === '}')) {
      text += input[i + 1];
      i += 2;
      continue;
    }
    if (c === '{') {
      // find the matching close brace, skipping quoted strings
      let j = i + 1;
      let quote: string | null = null;
      let ok = false;
      while (j < n) {
        const d = input[j];
        if (quote) {
          if (d === '\\') j++;
          else if (d === quote) quote = null;
        } else if (d === '"' || d === "'") quote = d;
        else if (d === '{') break; // nested brace: not an expression start
        else if (d === '}') {
          ok = true;
          break;
        }
        j++;
      }
      if (ok) {
        const source = input.slice(i + 1, j);
        const expr = source.trim() ? parseExpression(source) : null;
        if (expr) {
          if (text) parts.push({ kind: 'text', text });
          text = '';
          parts.push({ kind: 'expr', expr, source });
          i = j + 1;
          continue;
        }
      }
      text += c;
      i++;
      continue;
    }
    text += c;
    i++;
  }
  if (text) parts.push({ kind: 'text', text });
  return parts;
}

/** True if the string contains at least one template expression. */
export function hasTemplate(input: unknown): boolean {
  return typeof input === 'string' && input.includes('{') && parseTemplate(input).some((p) => p.kind === 'expr');
}

/** If the (trimmed) string is exactly one expression, returns it (raw-value passthrough). */
export function singleExpression(input: string): TemplateExpr | null {
  const parts = parseTemplate(input.trim());
  return parts.length === 1 && parts[0].kind === 'expr' ? parts[0].expr : null;
}

/* ───────────────────────── durations ───────────────────────── */

const UNIT_SECONDS: Record<string, number> = {
  ms: 0.001,
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
  m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
  d: 86400, day: 86400, days: 86400,
  w: 604800, week: 604800, weeks: 604800,
};

/**
 * Parse a duration into seconds: numbers are seconds; strings like "90", "10m", "1h30m", "2 days", "1h 5m 3s".
 * Returns null when invalid.
 */
export function parseDuration(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const re = /(\d+(?:\.\d+)?)\s*([a-z]+)\s*,?\s*/y;
  let total = 0;
  let pos = 0;
  let matched = false;
  while (pos < s.length) {
    re.lastIndex = pos;
    const m = re.exec(s);
    if (!m) return null;
    const mult = UNIT_SECONDS[m[2]];
    if (mult === undefined) return null;
    total += Number(m[1]) * mult;
    pos = re.lastIndex;
    matched = true;
  }
  return matched ? total : null;
}

/** Seconds → compact human text, e.g. 5400 → "1h 30m". */
export function formatDuration(seconds: number, long = false): string {
  if (!Number.isFinite(seconds)) return '';
  let s = Math.max(0, Math.round(seconds));
  const units: [number, string, string][] = [
    [604800, 'w', 'week'],
    [86400, 'd', 'day'],
    [3600, 'h', 'hour'],
    [60, 'm', 'minute'],
    [1, 's', 'second'],
  ];
  const out: string[] = [];
  for (const [size, short, name] of units) {
    if (s >= size) {
      const q = Math.floor(s / size);
      s -= q * size;
      out.push(long ? `${q} ${name}${q === 1 ? '' : 's'}` : `${q}${short}`);
    }
  }
  if (!out.length) return long ? '0 seconds' : '0s';
  return out.join(long ? ', ' : ' ');
}
