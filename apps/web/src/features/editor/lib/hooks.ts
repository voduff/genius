import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/lib/api';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD = isMac ? '⌘' : 'Ctrl';

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'range', 'color'].includes(type);
  }
  return false;
}

export function useLocalStorage<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (v: T | ((p: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key],
  );
  return [value, set];
}

/** Guild used by channel/role pickers ("Test server"), persisted per bot. */
export function useTestGuild(botId: string | undefined) {
  const enabled = !!botId && botId !== 'demo';
  const guilds = useQuery({
    queryKey: qk.guilds(botId ?? ''),
    queryFn: () => api.bots.discord.guilds(botId!),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const [stored, setStored] = useLocalStorage<string | null>(`genius.editor.testGuild.${botId ?? ''}`, null);
  const list = Array.isArray(guilds.data) ? guilds.data : [];
  const guildId = stored && list.some((g) => g.id === stored) ? stored : (list[0]?.id ?? null);
  useEffect(() => {
    if (!stored && list[0]) setStored(list[0].id);
  }, [stored, list, setStored]);
  return { guilds: list, guildId, setGuildId: setStored, loading: guilds.isLoading };
}

export function useGuildChannels(botId: string | undefined, guildId: string | null) {
  return useQuery({
    queryKey: qk.channels(botId ?? '', guildId ?? ''),
    queryFn: () => api.bots.discord.channels(botId!, guildId!),
    enabled: !!botId && !!guildId && botId !== 'demo',
    retry: false,
    staleTime: 60_000,
  });
}

export function useGuildRoles(botId: string | undefined, guildId: string | null) {
  return useQuery({
    queryKey: qk.roles(botId ?? '', guildId ?? ''),
    queryFn: () => api.bots.discord.roles(botId!, guildId!),
    enabled: !!botId && !!guildId && botId !== 'demo',
    retry: false,
    staleTime: 60_000,
  });
}
