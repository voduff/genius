import type {
  ApiErrorBody,
  Bot,
  BotStats,
  CreateBotBody,
  CreateFlowBody,
  DiscordChannelLite,
  DiscordGuildLite,
  DiscordRoleLite,
  Flow,
  FlowSummary,
  InstallBody,
  KvEntry,
  KvScope,
  LogEntry,
  LoginBody,
  MarketplaceItem,
  MarketplaceItemSummary,
  Overview,
  PublishBody,
  PutKvBody,
  RegisterBody,
  UpdateBotBody,
  UpdateFlowBody,
  UpdateListingBody,
  UpdateMeBody,
  User,
} from '@genius/shared';

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(status: number, body: Partial<ApiErrorBody>) {
    super(body.error || `Request failed (${status})`);
    this.status = status;
    this.fields = body.fields;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data ?? {});
  return data as T;
}

const get = <T>(p: string) => request<T>('GET', p);
const post = <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {});
const patch = <T>(p: string, b: unknown) => request<T>('PATCH', p, b);
const put = <T>(p: string, b: unknown) => request<T>('PUT', p, b);
const del = <T>(p: string) => request<T>('DELETE', p);

function qs(params: Record<string, string | number | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : '';
}

type Ok = { ok: true };

export const api = {
  auth: {
    me: () => get<{ user: User }>('/auth/me'),
    login: (b: LoginBody) => post<{ user: User }>('/auth/login', b),
    register: (b: RegisterBody) => post<{ user: User }>('/auth/register', b),
    logout: () => post<Ok>('/auth/logout'),
    update: (b: UpdateMeBody) => patch<{ user: User }>('/auth/me', b),
  },
  overview: () => get<Overview>('/overview'),
  bots: {
    list: () => get<Bot[]>('/bots'),
    get: (id: string) => get<Bot>(`/bots/${id}`),
    create: (b: CreateBotBody) => post<Bot>('/bots', b),
    update: (id: string, b: UpdateBotBody) => patch<Bot>(`/bots/${id}`, b),
    remove: (id: string) => del<Ok>(`/bots/${id}`),
    start: (id: string) => post<Bot>(`/bots/${id}/start`),
    stop: (id: string) => post<Bot>(`/bots/${id}/stop`),
    restart: (id: string) => post<Bot>(`/bots/${id}/restart`),
    stats: (id: string) => get<BotStats>(`/bots/${id}/stats`),
    logs: (id: string, opts: { limit?: number; level?: string } = {}) => get<LogEntry[]>(`/bots/${id}/logs${qs(opts)}`),
    clearLogs: (id: string) => del<Ok>(`/bots/${id}/logs`),
    /** Server-Sent Events: "log" | "status" | "stats". Caller must close(). */
    events: (id: string) => new EventSource(`/api/bots/${id}/events`, { withCredentials: true }),
    discord: {
      guilds: (id: string) => get<DiscordGuildLite[]>(`/bots/${id}/discord/guilds`),
      channels: (id: string, guildId: string) => get<DiscordChannelLite[]>(`/bots/${id}/discord/guilds/${guildId}/channels`),
      roles: (id: string, guildId: string) => get<DiscordRoleLite[]>(`/bots/${id}/discord/guilds/${guildId}/roles`),
    },
  },
  flows: {
    list: (botId: string) => get<FlowSummary[]>(`/bots/${botId}/flows`),
    create: (botId: string, b: CreateFlowBody) => post<Flow>(`/bots/${botId}/flows`, b),
    get: (id: string) => get<Flow>(`/flows/${id}`),
    update: (id: string, b: UpdateFlowBody) => patch<Flow>(`/flows/${id}`, b),
    remove: (id: string) => del<Ok>(`/flows/${id}`),
    duplicate: (id: string) => post<Flow>(`/flows/${id}/duplicate`),
  },
  data: {
    list: (botId: string, opts: { scope?: KvScope; q?: string; limit?: number; offset?: number } = {}) =>
      get<{ entries: KvEntry[]; total: number }>(`/bots/${botId}/data${qs(opts)}`),
    put: (botId: string, b: PutKvBody) => put<KvEntry>(`/bots/${botId}/data`, b),
    remove: (botId: string, entryId: number) => del<Ok>(`/bots/${botId}/data/${entryId}`),
    clear: (botId: string) => del<Ok>(`/bots/${botId}/data`),
  },
  marketplace: {
    list: (opts: { q?: string; tag?: string; kind?: string; sort?: 'popular' | 'new' | 'installs'; limit?: number; offset?: number } = {}) =>
      get<{ items: MarketplaceItemSummary[]; total: number }>(`/marketplace${qs(opts)}`),
    tags: () => get<{ tag: string; count: number }[]>('/marketplace/tags'),
    mine: () => get<MarketplaceItemSummary[]>('/marketplace/mine'),
    get: (id: string) => get<MarketplaceItem>(`/marketplace/${id}`),
    publish: (b: PublishBody) => post<MarketplaceItem>('/marketplace', b),
    update: (id: string, b: UpdateListingBody) => patch<MarketplaceItem>(`/marketplace/${id}`, b),
    remove: (id: string) => del<Ok>(`/marketplace/${id}`),
    like: (id: string) => post<{ liked: boolean; likes: number }>(`/marketplace/${id}/like`),
    install: (id: string, b: InstallBody) => post<Flow>(`/marketplace/${id}/install`, b),
  },
};

/** Query-key factory so invalidation stays consistent across features. */
export const qk = {
  me: ['me'] as const,
  overview: ['overview'] as const,
  bots: ['bots'] as const,
  bot: (id: string) => ['bots', id] as const,
  botStats: (id: string) => ['bots', id, 'stats'] as const,
  botLogs: (id: string) => ['bots', id, 'logs'] as const,
  flows: (botId: string) => ['bots', botId, 'flows'] as const,
  flow: (id: string) => ['flows', id] as const,
  data: (botId: string, params?: object) => ['bots', botId, 'data', params ?? {}] as const,
  guilds: (botId: string) => ['bots', botId, 'discord', 'guilds'] as const,
  channels: (botId: string, guildId: string) => ['bots', botId, 'discord', guildId, 'channels'] as const,
  roles: (botId: string, guildId: string) => ['bots', botId, 'discord', guildId, 'roles'] as const,
  marketplace: (params?: object) => ['marketplace', params ?? {}] as const,
  marketplaceTags: ['marketplace', 'tags'] as const,
  marketplaceMine: ['marketplace', 'mine'] as const,
  marketplaceItem: (id: string) => ['marketplace', 'item', id] as const,
};
