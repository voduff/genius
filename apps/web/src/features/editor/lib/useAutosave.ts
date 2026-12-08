import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useReactFlow } from '@xyflow/react';
import type { Flow } from '@genius/shared';
import { api, qk } from '@/lib/api';
import type { SaveStatus } from '../components/TopBar';
import { flowKindForTrigger } from '@genius/shared';
import type { EditorStore } from './store';

const DEBOUNCE_MS = 1200;

/** Debounced autosave + ⌘S + unload guard. Saves graph (with viewport), name, description, enabled. */
export function useAutosave(store: EditorStore, flow: Flow, demo: boolean) {
  const rf = useReactFlow();
  const qc = useQueryClient();
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState<string | null>(null);
  const savedVersion = useRef(store.getState().version);
  const inFlight = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flowRef = useRef(flow);

  const save = useCallback(async (): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inFlight.current) {
      await inFlight.current;
      return save();
    }
    const { version, meta } = store.getState();
    if (version === savedVersion.current) {
      setStatus('saved');
      return;
    }
    let viewport: { x: number; y: number; zoom: number } | undefined;
    try {
      viewport = rf.getViewport();
    } catch {
      viewport = undefined;
    }
    const graph = store.getGraph(viewport);
    const body = { graph, name: meta.name.trim() || 'Untitled flow', description: meta.description, enabled: meta.enabled };
    setStatus('saving');
    setError(null);
    const run = async () => {
      try {
        let updated: Flow;
        if (demo) {
          await new Promise((r) => setTimeout(r, 350));
          const trig = graph.nodes.find((n) => n.type.startsWith('trigger.'))?.type ?? null;
          updated = { ...flowRef.current, ...body, kind: flowKindForTrigger(trig), triggerType: trig, nodeCount: graph.nodes.length, updatedAt: new Date().toISOString() };
        } else {
          updated = await api.flows.update(flowRef.current.id, body);
        }
        flowRef.current = updated;
        savedVersion.current = version;
        qc.setQueryData(qk.flow(updated.id), updated);
        if (!demo) void qc.invalidateQueries({ queryKey: qk.flows(updated.botId) });
        const dirty = store.getState().version !== version;
        setStatus(dirty ? 'dirty' : 'saved');
        if (dirty) timer.current = setTimeout(() => void save(), DEBOUNCE_MS);
      } catch (err) {
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Could not save');
      }
    };
    inFlight.current = run().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [demo, qc, rf, store]);

  // schedule on change
  useEffect(() => {
    let last = store.getState().version;
    return store.subscribe(() => {
      const v = store.getState().version;
      if (v === last) return;
      last = v;
      if (v === savedVersion.current) return;
      setStatus((s) => (s === 'saving' ? s : 'dirty'));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), DEBOUNCE_MS);
    });
  }, [store, save]);

  // ⌘S / Ctrl+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [save]);

  // unload guard
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (store.getState().version !== savedVersion.current || inFlight.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [store]);

  // flush pending changes when leaving the editor inside the SPA
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
      if (store.getState().version !== savedVersion.current && !demo) {
        const { meta } = store.getState();
        const graph = store.getGraph(flowRef.current.graph.viewport);
        void api.flows
          .update(flowRef.current.id, { graph, name: meta.name.trim() || 'Untitled flow', description: meta.description, enabled: meta.enabled })
          .then((updated) => {
            qc.setQueryData(qk.flow(updated.id), updated);
            void qc.invalidateQueries({ queryKey: qk.flows(updated.botId) });
          })
          .catch(() => undefined);
      }
    };
  }, [demo, qc, store]);

  return { status, error, save: () => void save() };
}
