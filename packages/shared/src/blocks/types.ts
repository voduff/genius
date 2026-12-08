/**
 * Block definition schema. The catalog (./catalog/*) is the single source of truth used by:
 *  - the web editor (palette, node rendering, inspector form generation, validation)
 *  - the runtime (each block type has an executor with the same `type` string)
 *
 * VALUE CONVENTIONS
 *  - Any string value may contain template expressions like "{user.id}"; the runtime renders
 *    templates before use when FieldDef.templatable !== false (default true for text-ish fields).
 *  - 'number' / 'duration' fields may hold a number OR a string (so templates work); the runtime
 *    renders and coerces.
 *  - Snowflake fields ('channel' | 'role' | 'user' | 'guild' | 'message') hold a string: a raw ID,
 *    a template like "{channel.id}", or "" meaning "use the context default" when the field's
 *    help says so.
 */

export type FieldType =
  | 'text' // single-line string
  | 'textarea' // multi-line string
  | 'number' // number | string
  | 'boolean'
  | 'select' // one of options[].value
  | 'multiselect' // string[] of options[].value
  | 'channel' // snowflake string (channelTypes hint for picker)
  | 'role'
  | 'user'
  | 'guild'
  | 'message' // message id
  | 'color' // "#rrggbb" or template
  | 'emoji' // unicode emoji or "<:name:id>" or template
  | 'duration' // seconds: number | string ("10m", "1h30m", "{var.x}")
  | 'keyvalue' // KeyValueItem[]
  | 'code' // string, monospace editor (JSON bodies, expressions, JS-free)
  | 'embed' // EmbedValue
  | 'components' // ComponentRowValue[]
  | 'permissions' // string[] of Discord PermissionFlagsBits keys (e.g. "ManageMessages")
  | 'variable' // identifier string: name of a variable to WRITE to (no braces)
  | 'list'; // unknown[] of objects shaped by itemFields

export interface FieldOption {
  label: string;
  value: string;
  description?: string;
}

export interface ShowIf {
  /** Key of a sibling field (same object level). */
  field: string;
  equals?: unknown;
  notEquals?: unknown;
  in?: unknown[];
  /** true → shown when the sibling has a non-empty value. */
  truthy?: boolean;
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  default?: unknown;
  placeholder?: string;
  help?: string;
  /** For select/multiselect. */
  options?: FieldOption[];
  /** For type 'list': the shape of each item (rendered as a repeatable sub-form). */
  itemFields?: FieldDef[];
  /** For type 'list': label for the "add" button, e.g. "Add option". */
  itemLabel?: string;
  /** For type 'list': max items. */
  maxItems?: number;
  /** For number: bounds. */
  min?: number;
  max?: number;
  /** For channel pickers: Discord ChannelType names allowed, e.g. ["GuildText","GuildVoice"]. */
  channelTypes?: string[];
  /** Default true for text, textarea, code, number, duration, color, emoji, snowflake fields. */
  templatable?: boolean;
  /** Conditional visibility; all entries must match. */
  showIf?: ShowIf | ShowIf[];
  /** Inspector grouping (collapsible section title). Fields without a group render first. */
  group?: string;
  /** Hidden behind an "Advanced" toggle in the inspector. */
  advanced?: boolean;
}

/** Execution output handle. Most actions have [{ id: 'next' }]. */
export interface HandleDef {
  id: string;
  /** Shown next to the handle when a block has more than one output, e.g. "True", "Error". */
  label?: string;
  /** Visual hint for the editor: 'success' | 'error' | 'neutral'. */
  tone?: 'success' | 'error' | 'neutral';
}

export type BlockKind = 'trigger' | 'action' | 'condition' | 'logic' | 'data';

export type BlockCategoryId =
  | 'triggers'
  | 'messages'
  | 'interactions'
  | 'members'
  | 'roles'
  | 'channels'
  | 'threads'
  | 'voice'
  | 'server'
  | 'moderation'
  | 'webhooks'
  | 'emojis'
  | 'events'
  | 'invites'
  | 'bot'
  | 'conditions'
  | 'logic'
  | 'variables'
  | 'database'
  | 'http'
  | 'text'
  | 'math'
  | 'time'
  | 'utility';

export interface BlockCategory {
  id: BlockCategoryId;
  label: string;
  /** lucide-react icon name in PascalCase, e.g. "MessageSquare". */
  icon: string;
  description?: string;
}

/** Documents a template variable available downstream, e.g. { path: "user.username", ... }. */
export interface VariableDoc {
  path: string;
  description: string;
  example?: string;
}

export interface BlockDef {
  /** Globally unique, dotted: "<kind-ish>.<name>", e.g. "trigger.slash_command", "action.send_message". */
  type: string;
  category: BlockCategoryId;
  kind: BlockKind;
  label: string;
  description: string;
  /** lucide-react icon name in PascalCase. */
  icon: string;
  fields: FieldDef[];
  /** Execution outputs. Default for non-terminal blocks: [{ id: 'next' }]. [] = terminal. */
  outputs: HandleDef[];
  /**
   * Variables this block makes available downstream. For triggers: context variables.
   * For actions: things they store. Paths may contain "<outputVar>" which the editor
   * substitutes with the node's actual `outputVar` value for autocomplete.
   */
  provides?: VariableDoc[];
  /** Gateway intents (discord.js GatewayIntentBits keys) this block requires when used. */
  intents?: string[];
  /** Extra search keywords for the palette. */
  keywords?: string[];
  /** Hide from palette (deprecated/internal). */
  hidden?: boolean;
}

/* ───────────── structured field values ───────────── */

export interface KeyValueItem {
  key: string;
  value: string;
}

export interface EmbedValue {
  title?: string;
  description?: string;
  url?: string;
  color?: string;
  author?: { name?: string; iconUrl?: string; url?: string };
  footer?: { text?: string; iconUrl?: string };
  thumbnailUrl?: string;
  imageUrl?: string;
  timestamp?: boolean;
  fields?: { name: string; value: string; inline?: boolean }[];
}

export interface ButtonComponentValue {
  kind: 'button';
  style: 'primary' | 'secondary' | 'success' | 'danger' | 'link';
  label: string;
  emoji?: string;
  /** Required unless style === 'link'. Matched by trigger.button_click. */
  customId?: string;
  /** Required when style === 'link'. */
  url?: string;
  disabled?: boolean;
}

export interface SelectMenuComponentValue {
  kind: 'select';
  /** 'string' uses options; others are Discord auto-populated selects. */
  menuType: 'string' | 'user' | 'role' | 'channel' | 'mentionable';
  customId: string;
  placeholder?: string;
  minValues?: number;
  maxValues?: number;
  options?: { label: string; value: string; description?: string; emoji?: string }[];
  disabled?: boolean;
}

export type ComponentValue = ButtonComponentValue | SelectMenuComponentValue;

export interface ComponentRowValue {
  components: ComponentValue[];
}
