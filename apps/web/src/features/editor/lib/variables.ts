import { flowKindForTrigger, getBlock, GLOBAL_VARIABLES, type VariableDoc } from '@genius/shared';
import { findTrigger, isBlockNode, nodeTitle, type BlockRFNode, type EditorEdge, type EditorNode } from './graph';

export interface VarItem {
  path: string;
  description: string;
  /** Where it comes from: "Trigger", "Context", a node title, "Global"… */
  source: string;
  example?: string;
}

/** Documented context roots (ARCHITECTURE.md → Template language). */
export const CONTEXT_DOCS: Record<string, VariableDoc[]> = {
  user: [
    { path: 'user.id', description: 'Acting user ID' },
    { path: 'user.username', description: 'Username' },
    { path: 'user.displayName', description: 'Display name' },
    { path: 'user.mention', description: 'Mention, e.g. @name' },
    { path: 'user.avatarUrl', description: 'Avatar URL' },
    { path: 'user.bot', description: 'Whether the user is a bot' },
    { path: 'user.createdAt', description: 'Account creation date' },
  ],
  member: [
    { path: 'member.id', description: 'Member ID' },
    { path: 'member.nickname', description: 'Server nickname' },
    { path: 'member.displayName', description: 'Display name in the server' },
    { path: 'member.roles', description: 'Role IDs' },
    { path: 'member.joinedAt', description: 'When they joined' },
    { path: 'member.permissions', description: 'Permission names' },
    { path: 'member.mention', description: 'Mention' },
  ],
  guild: [
    { path: 'guild.id', description: 'Server ID' },
    { path: 'guild.name', description: 'Server name' },
    { path: 'guild.memberCount', description: 'Member count' },
    { path: 'guild.ownerId', description: 'Owner user ID' },
    { path: 'guild.iconUrl', description: 'Server icon URL' },
  ],
  channel: [
    { path: 'channel.id', description: 'Channel ID' },
    { path: 'channel.name', description: 'Channel name' },
    { path: 'channel.type', description: 'Channel type' },
    { path: 'channel.mention', description: 'Channel mention' },
    { path: 'channel.topic', description: 'Channel topic' },
    { path: 'channel.parentId', description: 'Category ID' },
  ],
  message: [
    { path: 'message.id', description: 'Message ID' },
    { path: 'message.content', description: 'Message text' },
    { path: 'message.url', description: 'Jump URL' },
    { path: 'message.authorId', description: 'Author user ID' },
    { path: 'message.attachments', description: 'Attachments' },
    { path: 'message.mentions', description: 'Mentioned users' },
  ],
  interaction: [
    { path: 'interaction.id', description: 'Interaction ID' },
    { path: 'interaction.customId', description: 'Component custom ID' },
    { path: 'interaction.values', description: 'Selected menu values' },
    { path: 'interaction.commandName', description: 'Command name' },
    { path: 'interaction.locale', description: "User's locale" },
  ],
  loop: [
    { path: 'loop.item', description: 'Current item' },
    { path: 'loop.index', description: 'Current index (0-based)' },
    { path: 'loop.count', description: 'Total iterations' },
  ],
  error: [
    { path: 'error.message', description: 'Error message' },
    { path: 'error.code', description: 'Error code' },
    { path: 'error.nodeId', description: 'Failing block ID' },
  ],
};

const OBJECT_OPTION_PATHS: Record<string, [string, string][]> = {
  user: [['id', 'User ID'], ['username', 'Username'], ['mention', 'Mention']],
  channel: [['id', 'Channel ID'], ['name', 'Channel name'], ['mention', 'Mention']],
  role: [['id', 'Role ID'], ['name', 'Role name'], ['mention', 'Mention']],
  mentionable: [['id', 'ID'], ['mention', 'Mention']],
  attachment: [['url', 'File URL'], ['name', 'File name']],
};

function substitute(path: string, values: Record<string, unknown>, varKeys: Set<string>): string {
  return path.replace(/<(\w+)>/g, (m, k: string) => {
    if (!varKeys.has(k)) return m;
    const v = values[k];
    return typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : m;
  });
}

function expandProvides(node: BlockRFNode, source: string, out: VarItem[]) {
  const def = getBlock(node.data.blockType);
  if (!def?.provides) return;
  const values = node.data.values ?? {};
  const varKeys = new Set(def.fields.filter((f) => f.type === 'variable').map((f) => f.key));
  for (const p of def.provides) {
    if (p.path.startsWith('option.') && /<\w+>/.test(p.path)) {
      const options = Array.isArray(values.options) ? (values.options as Record<string, unknown>[]) : [];
      for (const o of options) {
        const name = typeof o?.name === 'string' ? o.name.trim() : '';
        if (!name) continue;
        const type = String(o.type ?? 'string');
        const desc = typeof o.description === 'string' && o.description ? o.description : `${type} option`;
        out.push({ path: `option.${name}`, description: desc, source });
        for (const [sub, d] of OBJECT_OPTION_PATHS[type] ?? []) out.push({ path: `option.${name}.${sub}`, description: d, source });
      }
      continue;
    }
    out.push({ path: substitute(p.path, values, varKeys), description: p.description, example: p.example, source });
  }
}

/**
 * Template variables available to `nodeId`: trigger context, slash options, upstream blocks' outputs
 * (with <outputVar> substituted), loop/error roots when reached through those branches, globals.
 */
export function computeVariables(nodes: EditorNode[], edges: EditorEdge[], nodeId: string | null): VarItem[] {
  const out: VarItem[] = [];
  const blocks = new Map(nodes.filter(isBlockNode).map((n) => [n.id, n]));
  const trigger = findTrigger(nodes);
  const triggerType = trigger?.data.blockType ?? '';
  const triggerDef = trigger ? getBlock(triggerType) : undefined;

  if (trigger) expandProvides(trigger, 'Trigger', out);

  // context roots relevant to this trigger
  const provided = new Set((triggerDef?.provides ?? []).map((p) => p.path.split('.')[0]));
  const roots = ['user', 'member', 'guild', 'channel'];
  if (!trigger || provided.has('message') || /message/.test(triggerType)) roots.push('message');
  if (!trigger || provided.has('interaction') || flowKindForTrigger(triggerType) === 'command' || /button|select|modal|interaction|component|autocomplete/.test(triggerType)) roots.push('interaction');
  for (const r of roots) for (const d of CONTEXT_DOCS[r]) out.push({ ...d, source: 'Context' });

  // upstream (ancestors) via backwards BFS; track which branches we came through
  let viaLoop = false;
  let viaError = false;
  if (nodeId) {
    const incoming = new Map<string, EditorEdge[]>();
    for (const e of edges) (incoming.get(e.target) ?? incoming.set(e.target, []).get(e.target)!).push(e);
    const seen = new Set<string>([nodeId]);
    const order: string[] = [];
    const queue = [nodeId];
    while (queue.length) {
      const id = queue.shift()!;
      for (const e of incoming.get(id) ?? []) {
        if (e.sourceHandle === 'error' || e.sourceHandle === 'catch') viaError = true;
        if (e.sourceHandle === 'each' || e.sourceHandle === 'loop' || e.sourceHandle === 'body') viaLoop = true;
        if (seen.has(e.source)) continue;
        seen.add(e.source);
        order.push(e.source);
        queue.push(e.source);
      }
    }
    for (const id of order) {
      const n = blocks.get(id);
      if (!n || n.id === trigger?.id) continue;
      expandProvides(n, nodeTitle(n), out);
    }
  }
  if (viaLoop) for (const d of CONTEXT_DOCS.loop) out.push({ ...d, source: 'Loop' });
  if (viaError) for (const d of CONTEXT_DOCS.error) out.push({ ...d, source: 'Error' });

  for (const g of GLOBAL_VARIABLES) out.push({ ...g, source: 'Global' });

  const seen = new Set<string>();
  return out.filter((v) => (seen.has(v.path) ? false : (seen.add(v.path), true)));
}

/** Static reference list (for the flow settings card). */
export function referenceRoots(): { root: string; items: VariableDoc[] }[] {
  return Object.entries(CONTEXT_DOCS).map(([root, items]) => ({ root, items }));
}
