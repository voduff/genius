import type { BlockCategory, BlockDef, VariableDoc } from './types';
import { CATALOG } from './catalog';
import { ALL_CATEGORIES } from './categories';

export * from './types';
export { ALL_CATEGORIES } from './categories';
export { COMPARE_OPERATORS } from './catalog';

/** The full block catalog. */
export const BLOCKS: BlockDef[] = CATALOG;

const byType = new Map(BLOCKS.map((b) => [b.type, b]));

export function getBlock(type: string): BlockDef | undefined {
  return byType.get(type);
}

/** Palette categories, in display order — only categories that contain at least one visible block. */
export const CATEGORIES: BlockCategory[] = ALL_CATEGORIES.filter((c) => BLOCKS.some((b) => b.category === c.id && !b.hidden));

/** Template variables available in every flow regardless of trigger. */
export const GLOBAL_VARIABLES: VariableDoc[] = [
  { path: 'bot.id', description: "The bot's user ID" },
  { path: 'bot.username', description: "The bot's username" },
  { path: 'bot.mention', description: 'Mention of the bot' },
  { path: 'bot.avatarUrl', description: "The bot's avatar URL" },
  { path: 'bot.guildCount', description: 'Number of servers the bot is in' },
  { path: 'bot.ping', description: 'Gateway latency in ms' },
  { path: 'time.now', description: 'Current ISO timestamp', example: '2025-01-31T12:00:00.000Z' },
  { path: 'time.unix', description: 'Current unix seconds (use in <t:{time.unix}:R>)' },
  { path: 'time.ms', description: 'Current unix milliseconds' },
  { path: 'time.date', description: 'Current UTC date (YYYY-MM-DD)' },
  { path: 'time.time', description: 'Current UTC time (HH:mm)' },
  { path: 'time.year', description: 'Current UTC year' },
  { path: 'time.month', description: 'Current UTC month (1–12)' },
  { path: 'time.day', description: 'Current UTC day of month' },
  { path: 'time.weekday', description: 'Current UTC weekday name' },
  { path: 'time.hour', description: 'Current UTC hour (0–23)' },
];

export { validateGraph, validateCommandName, isFieldVisible, SLASH_NAME_RE, VARIABLE_NAME_RE, type GraphIssue } from './validate';

const COMMAND_TRIGGERS = new Set(['trigger.slash_command', 'trigger.user_context_menu', 'trigger.message_context_menu']);

/** Trigger types that register an application command with Discord. */
export const COMMAND_TRIGGER_TYPES: readonly string[] = [...COMMAND_TRIGGERS];

/** 'command' for slash/context-menu triggers, 'event' otherwise. */
export function flowKindForTrigger(triggerType: string | null | undefined): 'command' | 'event' {
  return triggerType && COMMAND_TRIGGERS.has(triggerType) ? 'command' : 'event';
}

/** Default values for a block's fields (what the editor should put in node.data for a fresh node). */
export function defaultBlockData(type: string): Record<string, unknown> {
  const def = byType.get(type);
  const out: Record<string, unknown> = {};
  if (!def) return out;
  for (const f of def.fields) if (f.default !== undefined) out[f.key] = JSON.parse(JSON.stringify(f.default));
  return out;
}
