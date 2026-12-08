import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Bot, BotStats, BotStatusEvent, LogEntry } from '@genius/shared';
import { api, qk } from './api';

export const LOG_CAP = 2000;

export function useBots() {
  return useQuery({ queryKey: qk.bots, queryFn: api.bots.list, refetchInterval: 30_000 });
}

export function useBot(botId: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.bot(botId),
    queryFn: () => api.bots.get(botId),
    initialData: () => qc.getQueryData<Bot[]>(qk.bots)?.find((b) => b.id === botId),
    initialDataUpdatedAt: () => qc.getQueryState(qk.bots)?.dataUpdatedAt,
  });
}

/** Writes a fresh Bot into both the detail cache and the list cache. */
export function writeBot(qc: QueryClient, bot: Bot) {
  qc.setQueryData(qk.bot(bot.id), bot);
  qc.setQueryData<Bot[]>(qk.bots, (list) => (list ? list.map((b) => (b.id === bot.id ? bot : b)) : list));
}

function patchBot(qc: QueryClient, botId: string, patch: Partial<Bot>) {
  qc.setQueryData<Bot>(qk.bot(botId), (b) => (b ? { ...b, ...patch } : b));
  qc.setQueryData<Bot[]>(qk.bots, (list) => (list ? list.map((b) => (b.id === botId ? { ...b, ...patch } : b)) : list));
}

type BotAction = 'start' | 'stop' | 'restart';
const actionVerb: Record<BotAction, string> = { start: 'Starting', stop: 'Stopping', restart: 'Restarting' };

/** start / stop / restart with cache updates and toasts. */
export function useBotAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ botId, action }: { botId: string; action: BotAction; name?: string }) => api.bots[action](botId),
    onSuccess: (bot, { action }) => {
      writeBot(qc, bot);
      qc.invalidateQueries({ queryKey: qk.overview });
      qc.invalidateQueries({ queryKey: qk.botStats(bot.id) });
      toast.success(action === 'stop' ? `${bot.name} stopped` : `${actionVerb[action]} ${bot.name}…`);
    },
    onError: (err, { action, name }) => toast.error(`Couldn't ${action} ${name ?? 'bot'}`, { description: err.message }),
  });
}

export function useBotStats(botId: string, running: boolean) {
  return useQuery({
    queryKey: qk.botStats(botId),
    queryFn: () => api.bots.stats(botId),
    // SSE pushes stats; this is just a safety net.
    refetchInterval: running ? 30_000 : false,
  });
}

export function useBotLogs(botId: string) {
  return useQuery({
    queryKey: qk.botLogs(botId),
    queryFn: () => api.bots.logs(botId, { limit: 500 }),
    staleTime: Infinity, // kept fresh by SSE
  });
}

function appendLog(prev: LogEntry[], entry: LogEntry): LogEntry[] {
  if (entry.id !== undefined) {
    for (let i = prev.length - 1; i >= Math.max(0, prev.length - 50); i--) if (prev[i].id === entry.id) return prev;
  }
  const next = prev.length >= LOG_CAP ? prev.slice(prev.length - LOG_CAP + 1) : prev.slice();
  next.push(entry);
  return next;
}

function parse<T>(e: MessageEvent): T | null {
  try {
    return JSON.parse(e.data) as T;
  } catch {
    return null;
  }
}

/**
 * Subscribes to a bot's SSE stream and keeps react-query caches (bot, stats, logs) live.
 * Mount once per bot (the bot layout does this). Reconnects with exponential backoff.
 */
export function useBotEvents(botId: string | undefined) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!botId) return;
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let hadError = false;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      es = api.bots.events(botId);
      es.onopen = () => {
        setConnected(true);
        attempt = 0;
        if (hadError) {
          // We may have missed events while disconnected.
          qc.invalidateQueries({ queryKey: qk.botLogs(botId) });
          qc.invalidateQueries({ queryKey: qk.bot(botId) });
          qc.invalidateQueries({ queryKey: qk.botStats(botId) });
        }
      };
      es.addEventListener('log', (e) => {
        const entry = parse<LogEntry>(e as MessageEvent);
        if (entry) qc.setQueryData<LogEntry[]>(qk.botLogs(botId), (prev) => (prev ? appendLog(prev, entry) : prev));
      });
      es.addEventListener('status', (e) => {
        const s = parse<BotStatusEvent>(e as MessageEvent);
        if (!s) return;
        const prev = qc.getQueryData<Bot>(qk.bot(botId));
        const patch: Partial<Bot> = { status: s.status, statusMessage: s.statusMessage };
        if (s.status === 'running' && prev?.status !== 'running') patch.startedAt = new Date().toISOString();
        if (s.status === 'stopped' || s.status === 'error') patch.startedAt = null;
        patchBot(qc, botId, patch);
        qc.setQueryData<BotStats>(qk.botStats(botId), (st) => (st ? { ...st, status: s.status } : st));
        qc.invalidateQueries({ queryKey: qk.overview });
      });
      es.addEventListener('stats', (e) => {
        const st = parse<BotStats>(e as MessageEvent);
        if (st) qc.setQueryData(qk.botStats(botId), st);
      });
      es.onerror = () => {
        setConnected(false);
        hadError = true;
        es?.close();
        es = null;
        if (disposed) return;
        const delay = Math.min(30_000, 1000 * 2 ** attempt++) + Math.random() * 500;
        timer = setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      es?.close();
      setConnected(false);
    };
  }, [botId, qc]);

  return { connected };
}

export function inviteUrl(applicationId: string) {
  return `https://discord.com/oauth2/authorize?client_id=${applicationId}&scope=bot+applications.commands&permissions=8`;
}
