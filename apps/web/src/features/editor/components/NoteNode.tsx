import { memo, useContext, useEffect, useRef, useState } from 'react';
import { NodeResizer, type NodeProps } from '@xyflow/react';
import { cn } from '@/lib/cn';
import type { NoteRFNode } from '../lib/graph';
import { EditorStoreContext } from '../lib/store';

let autoEditId: string | null = null;
/** Ask the next mounted note with this id to open in edit mode. */
export function requestNoteEdit(id: string) {
  autoEditId = id;
}

/** Sticky note: a quiet sheet one surface step above the canvas. Double-click to edit; resizable when selected. */
export const NoteNode = memo(function NoteNode({ id, data, selected }: NodeProps<NoteRFNode>) {
  const store = useContext(EditorStoreContext);
  const [editing, setEditing] = useState(() => autoEditId === id);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoEditId === id) autoEditId = null;
  }, [id]);

  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      const len = ref.current.value.length;
      ref.current.setSelectionRange(len, len);
    }
  }, [editing]);

  const editable = !!store;

  return (
    <>
      {editable && <NodeResizer isVisible={selected} minWidth={160} minHeight={72} onResizeStart={() => store?.checkpoint()} lineClassName="ge-resize-line" handleClassName="ge-resize-handle" />}
      <div
        className={cn(
          'flex h-full w-full flex-col rounded-xl border bg-surface-2/90 transition-[border-color,box-shadow] duration-150',
          selected
            ? 'border-[color-mix(in_srgb,var(--accent)_72%,transparent)] shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_9%,transparent)]'
            : 'border-border hover:border-border-strong',
        )}
        onDoubleClick={(e) => {
          if (!editable) return;
          e.stopPropagation();
          setEditing(true);
        }}
      >
        {editing ? (
          <textarea
            ref={ref}
            className="nodrag nowheel nopan min-h-0 flex-1 resize-none bg-transparent px-3 py-3 text-[13px] leading-relaxed text-fg outline-none placeholder:text-subtle"
            value={data.text}
            placeholder="Write a note…"
            aria-label="Note text"
            onChange={(e) => store?.updateNote(id, e.target.value)}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) e.currentTarget.blur();
            }}
          />
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden px-3 py-3 text-[13px] leading-relaxed break-words whitespace-pre-wrap text-fg/85">
            {data.text || <span className="text-muted">{editable ? 'Double-click to write…' : ''}</span>}
          </div>
        )}
      </div>
    </>
  );
});
