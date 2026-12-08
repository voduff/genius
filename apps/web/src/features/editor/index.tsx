import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ReactFlowProvider } from '@xyflow/react';
import { ArrowLeft, FileQuestion, RotateCw, TriangleAlert } from 'lucide-react';
import type { Bot, Flow } from '@genius/shared';
import { Button, Skeleton, Spinner } from '@/components/ui';
import { api, ApiError, qk } from '@/lib/api';
import { Canvas } from './components/Canvas';
import { Inspector } from './components/Inspector';
import { Palette } from './components/Palette';
import { TopBar } from './components/TopBar';
import { DEMO_BOT, DEMO_FLOW } from './fixtures';
import { setPaletteOpen } from './lib/actions';
import { EditorEnvContext } from './lib/env';
import { useLocalStorage, useTestGuild } from './lib/hooks';
import { EditorStore, EditorStoreContext } from './lib/store';
import { useAutosave } from './lib/useAutosave';
import './styles';

/**
 * Flow editor page — routed at /app/bots/:botId/flows/:flowId (full-screen).
 * `/app/bots/demo/flows/demo` loads a local fixture (no API, saves simulated).
 */
export default function FlowEditorPage() {
  const { botId = '', flowId = '' } = useParams();
  const demo = flowId === 'demo';

  const flowQ = useQuery<Flow>({
    queryKey: qk.flow(flowId),
    queryFn: () => (demo ? Promise.resolve(structuredClone(DEMO_FLOW)) : api.flows.get(flowId)),
    enabled: !!flowId,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
  });
  const resolvedBotId = flowQ.data?.botId || botId;
  const botQ = useQuery<Bot>({
    queryKey: qk.bot(resolvedBotId),
    queryFn: () => (demo ? Promise.resolve(DEMO_BOT) : api.bots.get(resolvedBotId)),
    enabled: !!resolvedBotId,
    retry: false,
  });

  if (flowQ.isError) return <EditorError error={flowQ.error} botId={botId} onRetry={() => void flowQ.refetch()} />;
  if (!flowQ.data || (!flowQ.isFetchedAfterMount && !demo)) return <EditorSkeleton />;

  return <EditorShell key={flowQ.data.id} flow={flowQ.data} botId={resolvedBotId} botName={botQ.data?.name} demo={demo} />;
}

function EditorShell({ flow, botId, botName, demo }: { flow: Flow; botId: string; botName?: string; demo: boolean }) {
  const [store] = useState(() => new EditorStore(flow.graph, { name: flow.name, description: flow.description ?? '', enabled: flow.enabled }));
  return (
    <EditorStoreContext.Provider value={store}>
      <ReactFlowProvider>
        <EditorLayout store={store} flow={flow} botId={botId} botName={botName} demo={demo} />
      </ReactFlowProvider>
    </EditorStoreContext.Provider>
  );
}

function EditorLayout({ store, flow, botId, botName, demo }: { store: EditorStore; flow: Flow; botId: string; botName?: string; demo: boolean }) {
  const { status, error, save } = useAutosave(store, flow, demo);
  const [paletteOpen, setPaletteOpenState] = useLocalStorage('genius.editor.leftOpen', true);
  const { guilds, guildId, setGuildId } = useTestGuild(demo ? undefined : botId);
  const [initialViewport] = useState(() => flow.graph?.viewport);
  // canvas helpers (centre / fit / reveal) need to know how much of the canvas the palette covers
  setPaletteOpen(paletteOpen);

  return (
    <EditorEnvContext.Provider value={{ botId, guildId, demo }}>
      <div className="flex h-dvh w-full flex-col overflow-hidden bg-bg text-fg">
        <TopBar
          botId={botId}
          botName={botName}
          status={status}
          saveError={error}
          onSave={save}
          paletteOpen={paletteOpen}
          onTogglePalette={() => setPaletteOpenState((o) => !o)}
          guilds={guilds}
          guildId={guildId}
          onGuildChange={setGuildId}
          demo={demo}
        />
        {/* The canvas is full-bleed; palette and inspector float over it. */}
        <div className="relative min-h-0 flex-1">
          <main className="absolute inset-0">
            <Canvas initialViewport={initialViewport} />
          </main>
          {paletteOpen && (
            <div className="pointer-events-none absolute top-3 bottom-3 left-3 z-10 flex items-start">
              <Palette />
            </div>
          )}
          <div className="pointer-events-none absolute top-3 right-3 bottom-3 z-10 flex items-start">
            <Inspector />
          </div>
        </div>
      </div>
    </EditorEnvContext.Provider>
  );
}

function EditorSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-bg">
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
        <Skeleton className="size-7" />
        <Skeleton className="h-4 w-48" />
        <div className="ml-auto flex gap-2">
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-6 w-20" />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute top-3 left-3 w-[264px] space-y-2 rounded-xl border border-border bg-surface p-2">
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-7 w-full opacity-50" />
          ))}
        </div>
        <div className="flex h-full items-center justify-center">
          <Spinner className="size-5" />
        </div>
      </div>
    </div>
  );
}

function EditorError({ error, botId, onRetry }: { error: unknown; botId: string; onRetry: () => void }) {
  const notFound = error instanceof ApiError && (error.status === 404 || error.status === 403);
  return (
    <div className="flex h-dvh items-center justify-center bg-bg px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <div className="mb-4 flex size-12 items-center justify-center rounded-xl border border-border bg-surface-2 text-muted">
          {notFound ? <FileQuestion className="size-5" /> : <TriangleAlert className="size-5" />}
        </div>
        <h1 className="text-[15px] font-semibold">{notFound ? 'Flow not found' : "Couldn't load this flow"}</h1>
        <p className="mt-1.5 text-sm text-muted">
          {notFound ? 'It may have been deleted, or you might not have access to it.' : error instanceof Error ? error.message : 'Something went wrong while loading the editor.'}
        </p>
        <div className="mt-5 flex gap-2">
          <Link to={botId ? `/app/bots/${botId}/flows` : '/app'}>
            <Button variant="secondary" size="sm">
              <ArrowLeft /> Back to flows
            </Button>
          </Link>
          {!notFound && (
            <Button variant="primary" size="sm" onClick={onRetry}>
              <RotateCw /> Retry
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
