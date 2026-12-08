import { getBlock } from '@genius/shared';
import { isBlockNode, isTriggerType, nodeSize, NODE_WIDTH, type BlockRFNode, type EditorEdge, type EditorNode } from './graph';

const COL_GAP = 96;
const ROW_GAP = 36;
const COMPONENT_GAP = 96;

interface XY {
  x: number;
  y: number;
}

/**
 * Simple layered ("Sugiyama-lite") layout, left → right:
 *  1. split into weakly-connected components (trigger's component first)
 *  2. longest-path layering along execution edges (back-edges ignored)
 *  3. per layer, order by barycenter of parents (respecting output handle order) and push down to avoid overlap
 *  4. stack components vertically; keep the first root anchored where it was
 */
export function layeredLayout(nodes: EditorNode[], edges: EditorEdge[]): Map<string, XY> {
  const blocks = nodes.filter(isBlockNode);
  const byId = new Map(blocks.map((n) => [n.id, n]));
  const handleIndex = (n: BlockRFNode, handle: string | null | undefined) => {
    const outs = getBlock(n.data.blockType)?.outputs ?? [];
    const i = outs.findIndex((o) => o.id === handle);
    return i < 0 ? outs.length : i;
  };

  const out = new Map<string, { to: string; h: number; order: number }[]>();
  const inc = new Map<string, { from: string; h: number }[]>();
  edges.forEach((e, order) => {
    const s = byId.get(e.source);
    if (!s || !byId.has(e.target) || e.source === e.target) return;
    const h = handleIndex(s, e.sourceHandle);
    (out.get(e.source) ?? out.set(e.source, []).get(e.source)!).push({ to: e.target, h, order });
    (inc.get(e.target) ?? inc.set(e.target, []).get(e.target)!).push({ from: e.source, h });
  });
  for (const list of out.values()) list.sort((a, b) => a.h - b.h || a.order - b.order);

  // components
  const comp = new Map<string, number>();
  const comps: string[][] = [];
  const sortedBlocks = [...blocks].sort((a, b) => {
    const ta = isTriggerType(a.data.blockType) ? 0 : 1;
    const tb = isTriggerType(b.data.blockType) ? 0 : 1;
    return ta - tb || a.position.y - b.position.y || a.position.x - b.position.x;
  });
  for (const n of sortedBlocks) {
    if (comp.has(n.id)) continue;
    const idx = comps.length;
    const members: string[] = [];
    const stack = [n.id];
    comp.set(n.id, idx);
    while (stack.length) {
      const id = stack.pop()!;
      members.push(id);
      for (const e of out.get(id) ?? []) if (!comp.has(e.to)) comp.set(e.to, idx), stack.push(e.to);
      for (const e of inc.get(id) ?? []) if (!comp.has(e.from)) comp.set(e.from, idx), stack.push(e.from);
    }
    comps.push(members);
  }

  const result = new Map<string, XY>();
  let offsetY = 0;
  let anchor: { id: string; pos: XY } | null = null;

  for (const members of comps) {
    const set = new Set(members);
    const roots = members
      .filter((id) => !(inc.get(id)?.length))
      .sort((a, b) => {
        const na = byId.get(a)!, nb = byId.get(b)!;
        const ta = isTriggerType(na.data.blockType) ? 0 : 1;
        const tb = isTriggerType(nb.data.blockType) ? 0 : 1;
        return ta - tb || na.position.y - nb.position.y;
      });
    if (!roots.length) roots.push(members.sort((a, b) => byId.get(a)!.position.x - byId.get(b)!.position.x)[0]);
    if (!anchor) anchor = { id: roots[0], pos: { ...byId.get(roots[0])!.position } };

    // DFS to find back edges + topo order
    const state = new Map<string, 1 | 2>();
    const back = new Set<string>();
    const topo: string[] = [];
    const visit = (id: string) => {
      state.set(id, 1);
      for (const e of out.get(id) ?? []) {
        if (!set.has(e.to)) continue;
        const s = state.get(e.to);
        if (s === 1) back.add(`${id}>${e.to}`);
        else if (!s) visit(e.to);
      }
      state.set(id, 2);
      topo.push(id);
    };
    for (const r of roots) if (!state.has(r)) visit(r);
    for (const id of members) if (!state.has(id)) visit(id);
    topo.reverse();

    const layer = new Map<string, number>();
    for (const id of topo) {
      if (!layer.has(id)) layer.set(id, 0);
      for (const e of out.get(id) ?? []) {
        if (back.has(`${id}>${e.to}`)) continue;
        layer.set(e.to, Math.max(layer.get(e.to) ?? 0, layer.get(id)! + 1));
      }
    }

    const layers: string[][] = [];
    for (const id of topo) (layers[layer.get(id)!] ??= []).push(id);

    const centerY = new Map<string, number>();
    const pos = new Map<string, XY>();
    let compBottom = 0;
    layers.forEach((ids, li) => {
      const desired = ids.map((id, i) => {
        const parents = (inc.get(id) ?? []).filter((p) => centerY.has(p.from) && !back.has(`${p.from}>${id}`));
        if (!parents.length) return { id, y: li === 0 ? i * 1e6 : Number.POSITIVE_INFINITY, tie: i };
        const y = parents.reduce((s, p) => s + centerY.get(p.from)! + (p.h - 0.5) * 40, 0) / parents.length;
        return { id, y, tie: i };
      });
      desired.sort((a, b) => a.y - b.y || a.tie - b.tie);
      let cursor = Number.NEGATIVE_INFINITY;
      for (const d of desired) {
        const n = byId.get(d.id)!;
        const { height } = nodeSize(n);
        const want = Number.isFinite(d.y) && d.y < 1e5 ? d.y - height / 2 : cursor === Number.NEGATIVE_INFINITY ? 0 : cursor;
        const top = Math.max(want, cursor === Number.NEGATIVE_INFINITY ? want : cursor);
        pos.set(d.id, { x: li * (NODE_WIDTH + COL_GAP), y: top });
        centerY.set(d.id, top + height / 2);
        cursor = top + height + ROW_GAP;
        compBottom = Math.max(compBottom, top + height);
      }
    });

    // normalise component to start at offsetY
    let minY = Infinity;
    for (const p of pos.values()) minY = Math.min(minY, p.y);
    for (const [id, p] of pos) result.set(id, { x: p.x, y: p.y - minY + offsetY });
    offsetY += compBottom - minY + COMPONENT_GAP;
  }

  if (anchor) {
    const placed = result.get(anchor.id);
    if (placed) {
      const dx = anchor.pos.x - placed.x;
      const dy = anchor.pos.y - placed.y;
      for (const [id, p] of result) result.set(id, { x: Math.round((p.x + dx) / 4) * 4, y: Math.round((p.y + dy) / 4) * 4 });
    }
  }
  return result;
}
