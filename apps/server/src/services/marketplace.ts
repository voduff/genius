import type { FlowGraph, FlowKind, MarketplaceItem, MarketplaceItemSummary } from '@genius/shared';
import { getBlock } from '@genius/shared';
import { parseJson, type DB } from '../db';
import { notFound } from '../errors';
import { deriveMeta } from './flows';

export interface MarketplaceRow {
  id: string;
  author_id: string;
  source_flow_id: string | null;
  name: string;
  description: string;
  readme: string;
  tags: string;
  kind: FlowKind;
  trigger_type: string | null;
  block_types: string;
  node_count: number;
  graph: string;
  version: number;
  installs: number;
  likes: number;
  created_at: string;
  updated_at: string;
  author_username: string;
  author_avatar: string | null;
  liked: number;
}

export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 24;

/** Lowercase, trim, strip '#', spaces → '-', max 24 chars, dedupe, max 5. */
export function normalizeTags(tags: string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = raw
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-')
      .slice(0, MAX_TAG_LENGTH)
      .replace(/-+$/, '');
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

const SNOWFLAKE_FIELDS = new Set(['channel', 'role', 'user', 'guild', 'message']);

/**
 * Graph snapshot for publishing: deep copy, drop the author's viewport, and blank raw Discord IDs
 * in channel/role/user/guild/message fields (they're server-specific; templates like {channel.id} stay).
 */
export function snapshotGraph(graph: FlowGraph): FlowGraph {
  const copy = structuredClone(graph);
  delete copy.viewport;
  for (const node of copy.nodes) {
    const def = getBlock(node.type);
    if (!def) continue;
    for (const f of def.fields) {
      const v = node.data?.[f.key];
      if (SNOWFLAKE_FIELDS.has(f.type) && typeof v === 'string' && /^\d{15,22}$/.test(v.trim())) node.data[f.key] = '';
    }
  }
  return copy;
}

export function graphListingMeta(graph: FlowGraph) {
  const meta = deriveMeta(graph);
  const blockTypes: string[] = [];
  for (const n of graph.nodes) if (!blockTypes.includes(n.type)) blockTypes.push(n.type);
  return { ...meta, blockTypes };
}

export const SELECT_ITEM = `
  SELECT m.*, u.username AS author_username, u.avatar_url AS author_avatar,
         EXISTS (SELECT 1 FROM marketplace_likes l WHERE l.item_id = m.id AND l.user_id = @viewer) AS liked
  FROM marketplace_items m JOIN users u ON u.id = m.author_id`;

export function toItemSummary(r: MarketplaceRow): MarketplaceItemSummary {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    tags: parseJson<string[]>(r.tags, []),
    kind: r.kind,
    triggerType: r.trigger_type,
    blockTypes: parseJson<string[]>(r.block_types, []),
    nodeCount: r.node_count,
    author: { id: r.author_id, username: r.author_username, avatarUrl: r.author_avatar },
    installs: r.installs,
    likes: r.likes,
    likedByMe: !!r.liked,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toItem(r: MarketplaceRow): MarketplaceItem {
  return { ...toItemSummary(r), readme: r.readme, graph: parseJson<FlowGraph>(r.graph, { nodes: [], edges: [] }) };
}

export function getItemRow(db: DB, itemId: string, viewerId: string | null): MarketplaceRow {
  const row = db.prepare(`${SELECT_ITEM} WHERE m.id = @id`).get({ id: itemId, viewer: viewerId ?? '' }) as MarketplaceRow | undefined;
  if (!row) throw notFound('Listing');
  return row;
}
