/* eslint-disable @typescript-eslint/no-explicit-any */
/** Builds discord.js message payloads (raw API JSON) from message-composition fields. */
import type { ComponentRowValue, ComponentValue, EmbedValue } from '@genius/shared';
import { downloadBuffer } from '../services/http';
import { parseEmoji } from './discord';
import type { ExecContext } from './types';
import { isPlainObject, stringify, toBool, toList, toNumber } from './values';

const BUTTON_STYLE: Record<string, number> = { primary: 1, secondary: 2, success: 3, danger: 4, link: 5 };
const SELECT_TYPE: Record<string, number> = { string: 3, user: 5, role: 6, mentionable: 7, channel: 8 };

export const FLAG_SUPPRESS_EMBEDS = 1 << 2;
export const FLAG_SUPPRESS_NOTIFICATIONS = 1 << 12;

const s = (v: unknown) => stringify(v).trim();

export function parseColor(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  const str = s(v);
  if (!str) return undefined;
  const hex = str.replace(/^#/, '').replace(/^0x/i, '');
  if (/^[0-9a-f]{6}$/i.test(hex)) return parseInt(hex, 16);
  const named: Record<string, number> = { red: 0xed4245, green: 0x57f287, blue: 0x5865f2, yellow: 0xfee75c, orange: 0xe67e22, purple: 0x9b59b6, white: 0xffffff, black: 0x000000, grey: 0x95a5a6, gray: 0x95a5a6, blurple: 0x5865f2, fuchsia: 0xeb459e };
  if (named[str.toLowerCase()] !== undefined) return named[str.toLowerCase()];
  const n = Number(str);
  return Number.isInteger(n) && n >= 0 && n <= 0xffffff ? n : undefined;
}

const url = (v: unknown) => {
  const u = s(v);
  return /^https?:\/\//i.test(u) || /^attachment:\/\//i.test(u) ? u : undefined;
};

/** EmbedValue (already rendered) → APIEmbed; null when empty. */
export function toApiEmbed(e: EmbedValue | undefined | null): Record<string, any> | null {
  if (!e || typeof e !== 'object') return null;
  const out: Record<string, any> = {};
  if (s(e.title)) out.title = s(e.title).slice(0, 256);
  if (s(e.description)) out.description = stringify(e.description).slice(0, 4096);
  if (url(e.url)) out.url = url(e.url);
  const color = parseColor(e.color);
  if (color !== undefined) out.color = color;
  if (e.author && s(e.author.name)) out.author = { name: s(e.author.name).slice(0, 256), icon_url: url(e.author.iconUrl), url: url(e.author.url) };
  if (e.footer && s(e.footer.text)) out.footer = { text: s(e.footer.text).slice(0, 2048), icon_url: url(e.footer.iconUrl) };
  if (url(e.thumbnailUrl)) out.thumbnail = { url: url(e.thumbnailUrl) };
  if (url(e.imageUrl)) out.image = { url: url(e.imageUrl) };
  if (toBool(e.timestamp)) out.timestamp = new Date().toISOString();
  if (Array.isArray(e.fields)) {
    const fields = e.fields
      .filter((f) => f && (s(f.name) || s(f.value)))
      .slice(0, 25)
      .map((f) => ({ name: (s(f.name) || '​').slice(0, 256), value: (stringify(f.value).trim() || '​').slice(0, 1024), inline: toBool(f.inline) }));
    if (fields.length) out.fields = fields;
  }
  if (!out.title && !out.description && !out.fields && !out.image && !out.thumbnail && !out.author && !out.footer) return null;
  return out;
}

/** `embeds` field value (list of {embed} items, or EmbedValue[]) → APIEmbed[]. */
export function toApiEmbeds(v: unknown): Record<string, any>[] {
  return toList(v)
    .map((item: any) => toApiEmbed(isPlainObject(item) && isPlainObject(item.embed) ? item.embed : item))
    .filter((x): x is Record<string, any> => !!x)
    .slice(0, 10);
}

function emojiOf(v: unknown) {
  const e = parseEmoji(s(v));
  return e ?? undefined;
}

export function toApiComponent(c: ComponentValue): Record<string, any> | null {
  if (!c || typeof c !== 'object') return null;
  if (c.kind === 'button') {
    const style = BUTTON_STYLE[c.style] ?? 2;
    const out: Record<string, any> = { type: 2, style, disabled: toBool(c.disabled) };
    if (s(c.label)) out.label = s(c.label).slice(0, 80);
    const emoji = emojiOf(c.emoji);
    if (emoji) out.emoji = emoji;
    if (style === 5) {
      if (!url(c.url)) return null;
      out.url = url(c.url);
    } else {
      if (!s(c.customId)) return null;
      out.custom_id = s(c.customId).slice(0, 100);
    }
    if (!out.label && !out.emoji) out.label = '​';
    return out;
  }
  if (c.kind === 'select') {
    const type = SELECT_TYPE[c.menuType] ?? 3;
    if (!s(c.customId)) return null;
    const out: Record<string, any> = { type, custom_id: s(c.customId).slice(0, 100), disabled: toBool(c.disabled) };
    if (s(c.placeholder)) out.placeholder = s(c.placeholder).slice(0, 150);
    const min = toNumber(c.minValues);
    const max = toNumber(c.maxValues);
    if (Number.isFinite(min)) out.min_values = Math.max(0, Math.min(25, min));
    if (Number.isFinite(max)) out.max_values = Math.max(1, Math.min(25, max));
    if (type === 3) {
      const options = (Array.isArray(c.options) ? c.options : [])
        .filter((o) => o && s(o.label))
        .slice(0, 25)
        .map((o) => {
          const opt: Record<string, any> = { label: s(o.label).slice(0, 100), value: (s(o.value) || s(o.label)).slice(0, 100) };
          if (s(o.description)) opt.description = s(o.description).slice(0, 100);
          const emoji = emojiOf(o.emoji);
          if (emoji) opt.emoji = emoji;
          return opt;
        });
      if (!options.length) return null;
      out.options = options;
      if (out.max_values !== undefined) out.max_values = Math.min(out.max_values, options.length);
    }
    return out;
  }
  return null;
}

/** ComponentRowValue[] → API action rows. */
export function toApiComponents(v: unknown): Record<string, any>[] {
  const rows = Array.isArray(v) ? (v as ComponentRowValue[]) : [];
  return rows
    .map((row) => ({ type: 1, components: (Array.isArray(row?.components) ? row.components : []).map(toApiComponent).filter(Boolean) }))
    .filter((r) => r.components.length > 0)
    .slice(0, 5);
}

export interface BuiltPayload {
  content?: string;
  embeds?: Record<string, any>[];
  components?: Record<string, any>[];
  files?: { attachment: Buffer; name: string }[];
  tts?: boolean;
  allowedMentions?: Record<string, any>;
  flags?: number;
}

export interface PayloadOptions {
  /** Edits: leave out empty fields instead of clearing them (unless replaceAll). */
  edit?: boolean;
}

/** Build a message payload from the standard composition fields of the current block. */
export async function buildPayload(ctx: ExecContext, opts: PayloadOptions = {}): Promise<BuiltPayload> {
  const has = (k: string) => ctx.def.fields.some((f) => f.key === k);
  const replaceAll = has('replaceAll') && ctx.bool('replaceAll');
  const out: BuiltPayload = {};

  const contentVal = has('content') ? ctx.value('content') : undefined;
  const content = stringify(contentVal);
  if (content.trim()) {
    if (content.length > 2000) throw new Error(`Message content is ${content.length} characters (Discord limit is 2000). Use the truncate filter.`);
    out.content = content;
  } else if (opts.edit && replaceAll) out.content = '';

  if (has('embeds')) {
    const embeds = toApiEmbeds(ctx.value('embeds'));
    if (embeds.length) out.embeds = embeds;
    else if (opts.edit && replaceAll) out.embeds = [];
  }
  if (has('components')) {
    const comps = toApiComponents(ctx.value('components'));
    if (comps.length) out.components = comps;
    else if (opts.edit && replaceAll) out.components = [];
  }
  if (has('files')) {
    const items = ctx.list<Record<string, unknown>>('files').filter((f) => f && s(f.url));
    if (items.length) {
      out.files = [];
      for (const f of items.slice(0, 10)) {
        const dl = await downloadBuffer(s(f.url), { allowPrivate: ctx.run.services.allowPrivateHttp, maxBytes: 10 * 1024 * 1024, signal: ctx.run.signal });
        let name = s(f.name) || dl.name;
        if (toBool(f.spoiler) && !name.startsWith('SPOILER_')) name = 'SPOILER_' + name;
        out.files.push({ attachment: dl.data, name });
      }
    }
  }
  if (has('tts') && ctx.bool('tts')) out.tts = true;
  if (has('allowedMentions')) {
    const allowed = ctx.value('allowedMentions');
    const list = Array.isArray(allowed) ? allowed.map(String) : ['users', 'roles'];
    out.allowedMentions = { parse: list.filter((x) => x === 'users' || x === 'roles' || x === 'everyone'), repliedUser: list.includes('repliedUser') };
  }
  let flags = 0;
  if (has('suppressEmbeds') && ctx.bool('suppressEmbeds')) flags |= FLAG_SUPPRESS_EMBEDS;
  if (has('silent') && ctx.bool('silent')) flags |= FLAG_SUPPRESS_NOTIFICATIONS;
  if (flags) out.flags = flags;

  if (!opts.edit && !out.content && !out.embeds?.length && !out.files?.length && !out.components?.length) {
    throw new Error('Cannot send an empty message — add content, an embed or a file.');
  }
  return out;
}
