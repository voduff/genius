/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto';
import { ChannelType, PermissionsBitField } from 'discord.js';
import { getBlock, type FlowNode, type RuntimeFlow } from '@genius/shared';

const OPTION_TYPE: Record<string, number> = { string: 3, integer: 4, boolean: 5, user: 6, channel: 7, role: 8, mentionable: 9, number: 10, attachment: 11 };

export interface CommandRoute {
  flow: RuntimeFlow;
  node: FlowNode;
}

export interface BuiltCommands {
  /** Application command JSON bodies for a bulk overwrite. */
  body: any[];
  /** Route keys: "slash:<name>[ <group>][ <sub>]", "user:<name>", "message:<name>". */
  routes: Map<string, CommandRoute>;
  warnings: string[];
}

export function triggerOf(flow: RuntimeFlow): FlowNode | undefined {
  return (flow.graph?.nodes ?? []).find((n) => getBlock(n.type)?.kind === 'trigger');
}

function permissionsField(v: unknown): string | null {
  if (!Array.isArray(v) || !v.length) return null;
  try {
    return PermissionsBitField.resolve(v.filter((p) => typeof p === 'string') as any).toString();
  } catch {
    return null;
  }
}

function contexts(data: Record<string, unknown>): number[] {
  return data.dmPermission ? [0, 1] : [0];
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim();
}

function buildOption(o: Record<string, unknown>): any {
  const typeName = str(o.type) || 'string';
  const type = OPTION_TYPE[typeName] ?? 3;
  const out: any = {
    type,
    name: str(o.name).toLowerCase(),
    description: (str(o.description) || str(o.name) || 'option').slice(0, 100),
    required: !!o.required,
  };
  const isNum = type === 4 || type === 10;
  if ((type === 3 || isNum) && Array.isArray(o.choices) && o.choices.length) {
    out.choices = (o.choices as Record<string, unknown>[])
      .filter((c) => c && str(c.name))
      .slice(0, 25)
      .map((c) => ({ name: str(c.name).slice(0, 100), value: isNum ? Number(c.value) : (str(c.value) || str(c.name)).slice(0, 100) }));
  }
  if (isNum) {
    if (o.minValue !== undefined && o.minValue !== '' && Number.isFinite(Number(o.minValue))) out.min_value = Number(o.minValue);
    if (o.maxValue !== undefined && o.maxValue !== '' && Number.isFinite(Number(o.maxValue))) out.max_value = Number(o.maxValue);
  }
  if (type === 3) {
    if (o.minLength !== undefined && o.minLength !== '' && Number.isFinite(Number(o.minLength))) out.min_length = Number(o.minLength);
    if (o.maxLength !== undefined && o.maxLength !== '' && Number.isFinite(Number(o.maxLength))) out.max_length = Number(o.maxLength);
  }
  if (type === 7 && Array.isArray(o.channelTypes) && o.channelTypes.length) {
    out.channel_types = (o.channelTypes as string[]).map((t) => (ChannelType as any)[t]).filter((t) => typeof t === 'number');
  }
  return out;
}

function buildOptions(list: unknown): any[] {
  const opts = (Array.isArray(list) ? list : []).filter((o) => o && str((o as any).name)).slice(0, 25).map((o) => buildOption(o as Record<string, unknown>));
  // Discord requires required options first
  return [...opts.filter((o) => o.required), ...opts.filter((o) => !o.required)];
}

/** Build the application command set from enabled command-trigger flows. */
export function buildCommands(flows: RuntimeFlow[]): BuiltCommands {
  const routes = new Map<string, CommandRoute>();
  const warnings: string[] = [];
  const roots = new Map<string, any>(); // slash roots by name
  const rootOwner = new Map<string, string>(); // root name → flow name that defined it
  const ctxCommands: any[] = [];
  const seenCtx = new Set<string>();

  for (const flow of flows) {
    if (!flow.enabled) continue;
    const node = triggerOf(flow);
    if (!node || node.disabled) continue;
    const data = (node.data ?? {}) as Record<string, unknown>;
    if (node.type === 'trigger.slash_command') {
      const parts = str(data.name).toLowerCase().split(/\s+/).filter(Boolean);
      if (!parts.length || parts.length > 3) {
        warnings.push(`Flow "${flow.name}": invalid command name "${str(data.name)}" — skipped.`);
        continue;
      }
      const key = `slash:${parts.join(' ')}`;
      if (routes.has(key)) {
        warnings.push(`Duplicate command "/${parts.join(' ')}" in flows "${routes.get(key)!.flow.name}" and "${flow.name}" — only the first is registered.`);
        continue;
      }
      const [rootName, a, b] = parts;
      const description = (str(data.description) || 'No description').slice(0, 100);
      let root = roots.get(rootName);
      if (parts.length === 1) {
        if (root) {
          warnings.push(`Command "/${rootName}" in flow "${flow.name}" conflicts with subcommands defined in "${rootOwner.get(rootName)}" — skipped.`);
          continue;
        }
        root = { type: 1, name: rootName, description, options: buildOptions(data.options), default_member_permissions: permissionsField(data.defaultPermissions), contexts: contexts(data), nsfw: !!data.nsfw, _plain: true };
        roots.set(rootName, root);
        rootOwner.set(rootName, flow.name);
        routes.set(key, { flow, node });
        continue;
      }
      if (root?._plain) {
        warnings.push(`Subcommand "/${parts.join(' ')}" in flow "${flow.name}" conflicts with the plain command "/${rootName}" in "${rootOwner.get(rootName)}" — skipped.`);
        continue;
      }
      if (!root) {
        root = { type: 1, name: rootName, description: `${rootName} commands`, options: [], default_member_permissions: permissionsField(data.defaultPermissions), contexts: contexts(data), nsfw: !!data.nsfw };
        roots.set(rootName, root);
        rootOwner.set(rootName, flow.name);
      }
      const sub = { type: 1, name: parts.length === 2 ? a : b, description, options: buildOptions(data.options) };
      if (parts.length === 2) {
        if (root.options.some((o: any) => o.type === 2 && o.name === a)) {
          warnings.push(`"/${parts.join(' ')}" conflicts with subcommand group "${a}" — skipped.`);
          continue;
        }
        root.options.push(sub);
      } else {
        let group = root.options.find((o: any) => o.type === 2 && o.name === a);
        if (!group) {
          if (root.options.some((o: any) => o.type === 1 && o.name === a)) {
            warnings.push(`"/${parts.join(' ')}": "${a}" is already a subcommand — skipped.`);
            continue;
          }
          group = { type: 2, name: a, description: `${a} commands`, options: [] };
          root.options.push(group);
        }
        group.options.push(sub);
      }
      if (root.options.length > 25) warnings.push(`"/${rootName}" has more than 25 subcommands/groups; Discord will reject it.`);
      routes.set(key, { flow, node });
    } else if (node.type === 'trigger.user_context_menu' || node.type === 'trigger.message_context_menu') {
      const kind = node.type === 'trigger.user_context_menu' ? 'user' : 'message';
      const name = str(data.name).slice(0, 32);
      if (!name) continue;
      const key = `${kind}:${name}`;
      if (seenCtx.has(key)) {
        warnings.push(`Duplicate ${kind} context menu "${name}" in flows "${routes.get(key)!.flow.name}" and "${flow.name}" — only the first is registered.`);
        continue;
      }
      seenCtx.add(key);
      ctxCommands.push({ type: kind === 'user' ? 2 : 3, name, default_member_permissions: permissionsField(data.defaultPermissions), contexts: contexts(data), nsfw: !!data.nsfw });
      routes.set(key, { flow, node });
    }
  }

  const body = [...[...roots.values()].map(({ _plain, ...rest }) => (void _plain, rest)), ...ctxCommands];
  const counts = { slash: roots.size, user: ctxCommands.filter((c) => c.type === 2).length, message: ctxCommands.filter((c) => c.type === 3).length };
  if (counts.slash > 100) warnings.push(`${counts.slash} slash commands — Discord allows at most 100.`);
  if (counts.user > 15) warnings.push(`${counts.user} user context menus — Discord allows at most 15.`);
  if (counts.message > 15) warnings.push(`${counts.message} message context menus — Discord allows at most 15.`);
  return { body, routes, warnings };
}

/** Stable hash of a command set + registration target. */
export function commandsHash(body: unknown[], target: string): string {
  return createHash('sha256').update(JSON.stringify({ target, body })).digest('hex');
}
