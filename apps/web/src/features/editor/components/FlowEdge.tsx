import { memo, useContext, useRef, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, useNodesData, type EdgeProps } from '@xyflow/react';
import { X } from 'lucide-react';
import { getBlock } from '@genius/shared';
import { EditorStoreContext, useEditorOptional } from '../lib/store';

const DANGER_TINT = 'color-mix(in srgb, var(--danger) 55%, var(--border-strong))';

/** SVG marker defs used by FlowEdge — render once per canvas. */
export function EdgeMarkers() {
  return (
    <svg aria-hidden style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <defs>
        {(
          [
            ['ge-arrow', 'var(--border-strong)'],
            ['ge-arrow-muted', 'var(--muted)'],
            ['ge-arrow-active', 'var(--fg)'],
            ['ge-arrow-error', DANGER_TINT],
          ] as const
        ).map(([id, color]) => (
          <marker key={id} id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" style={{ fill: color }} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

export const FlowEdge = memo(function FlowEdge(props: EdgeProps) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, sourceHandleId } = props;
  const store = useContext(EditorStoreContext);
  const [hover, setHover] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nodeSelected = useEditorOptional((s) => {
    for (const n of s.nodes) if (n.selected && (n.id === source || n.id === target)) return true;
    return false;
  });
  // edges leaving an error-tone output read as the "failure path": dashed + slightly danger-tinted
  const sourceData = useNodesData(source);
  const blockType = (sourceData?.data as { blockType?: string } | undefined)?.blockType;
  const tone = blockType ? getBlock(blockType)?.outputs.find((o) => o.id === sourceHandleId)?.tone : undefined;
  const isError = tone === 'error' || (!tone && sourceHandleId === 'error');

  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX: targetX - 2, targetY, sourcePosition, targetPosition, curvature: 0.3 });
  const active = selected || hover;
  const related = nodeSelected && !active;

  const enter = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    setHover(true);
  };
  const leave = () => {
    leaveTimer.current = setTimeout(() => setHover(false), 120);
  };

  const stroke = active ? 'var(--fg)' : isError ? DANGER_TINT : related ? 'var(--muted)' : 'var(--border-strong)';
  const marker = active ? 'ge-arrow-active' : isError ? 'ge-arrow-error' : related ? 'ge-arrow-muted' : 'ge-arrow';

  return (
    <>
      <g onMouseEnter={enter} onMouseLeave={leave}>
        <BaseEdge
          id={id}
          path={path}
          interactionWidth={22}
          markerEnd={`url(#${marker})`}
          style={{
            stroke,
            strokeWidth: 1.5,
            strokeDasharray: isError ? '5 4' : undefined,
            transition: 'stroke 150ms ease-out',
          }}
        />
      </g>
      {store && active && (
        <EdgeLabelRenderer>
          <button
            type="button"
            title="Remove connection"
            aria-label="Remove connection"
            onMouseEnter={enter}
            onMouseLeave={leave}
            onClick={(e) => {
              e.stopPropagation();
              store.deleteEdge(id);
            }}
            className="group/x nodrag nopan ge-fade absolute flex size-7 items-center justify-center"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: 'all' }}
          >
            <span className="flex size-5 items-center justify-center rounded-full border border-border-strong bg-surface text-muted shadow-sm transition-colors duration-150 group-hover/x:border-danger/50 group-hover/x:bg-danger/10 group-hover/x:text-danger">
              <X className="size-3" />
            </span>
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
