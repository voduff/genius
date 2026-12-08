import { useEffect, useMemo, useRef, useState } from 'react';
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, useStore } from '@xyflow/react';
import type { FlowGraph } from '@genius/shared';
import { cn } from '@/lib/cn';
import { edgeTypes, nodeTypes } from './components/Canvas';
import { EdgeMarkers } from './components/FlowEdge';
import { fromFlowGraph, nodeSize, type EditorEdge, type EditorNode } from './lib/graph';
import './styles';

/**
 * Read-only render of a flow graph (marketplace pages, cards).
 * Panning allowed; zoom with ctrl/⌘ + scroll or pinch. No border/background frame of its own beyond bg-bg.
 * Height adapts to the graph's aspect ratio (200–520px) unless `height` is given or the className sets one
 * (h-*, size-*, min-h-*); pass height="auto" to let CSS decide.
 */
export function FlowPreview({ graph, className, height }: { graph: FlowGraph; className?: string; height?: number | 'auto' }) {
  const { nodes, edges } = useMemo(() => {
    const g = fromFlowGraph(graph);
    return {
      nodes: g.nodes.map((n) => ({ ...n, draggable: false, selectable: false, connectable: false, focusable: false })) as EditorNode[],
      edges: g.edges.map((e) => ({ ...e, selectable: false, focusable: false })) as EditorEdge[],
    };
  }, [graph]);

  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || height !== undefined) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const autoHeight = useMemo(() => {
    if (!nodes.length) return 200;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of nodes) {
      const s = nodeSize(n);
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + s.width);
      maxY = Math.max(maxY, n.position.y + s.height);
    }
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const containerW = width || 640;
    const scale = Math.min(1, (containerW - 48) / w);
    return Math.round(Math.max(200, Math.min(520, h * scale + 64)));
  }, [nodes, width]);

  // A height set via className (h-*, size-*) wins over the auto height.
  const classSetsHeight = !!className && /(^|\s)!?(h|size|min-h)-/.test(className);
  const style = height === 'auto' || (height === undefined && classSetsHeight) ? undefined : { height: height ?? autoHeight };

  return (
    <div ref={ref} className={cn('relative w-full overflow-hidden bg-bg', className)} style={style}>
      <ReactFlowProvider>
        <EdgeMarkers />
        {nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-subtle">Empty flow</div>
        ) : (
          <ReactFlow<EditorNode, EditorEdge>
            className="genius-flow ge-preview"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            panOnDrag
            zoomOnScroll={false}
            zoomOnPinch
            zoomOnDoubleClick={false}
            preventScrolling={false}
            fitView
            fitViewOptions={{ padding: 0.14, maxZoom: 1 }}
            minZoom={0.1}
            maxZoom={1.5}
            proOptions={{ hideAttribution: false }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <FitOnResize />
          </ReactFlow>
        )}
      </ReactFlowProvider>
    </div>
  );
}

/** Keep the graph framed when the container size changes. */
function FitOnResize() {
  const { fitView } = useReactFlow();
  const w = useStore((s) => s.width);
  const h = useStore((s) => s.height);
  const first = useRef(true);
  useEffect(() => {
    if (!w || !h) return;
    if (first.current) {
      first.current = false;
      return;
    }
    const raf = requestAnimationFrame(() => void fitView({ padding: 0.14, maxZoom: 1 }));
    return () => cancelAnimationFrame(raf);
  }, [w, h, fitView]);
  return null;
}
