import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { ActivityType, Bot, BotPresence, PresenceStatus, UpdateBotBody } from '@genius/shared';
import { Button, Field, Input, Select, Switch } from '@/components/ui';
import { DangerRow, SettingsList, SettingsSection } from '@/components/settings-card';
import { CopyButton } from '@/components/copy-button';
import { TokenForm } from '@/components/token-form';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Avatar } from '@/components/avatar';
import { useBotContext } from '@/app/bot-layout';
import { api, ApiError, qk } from '@/lib/api';
import { writeBot } from '@/lib/bots';
import { useDocumentTitle } from '@/lib/hooks';

function useUpdateBot(botId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: UpdateBotBody) => api.bots.update(botId, b),
    onSuccess: (bot) => {
      writeBot(qc, bot);
    },
    onError: (e) => {
      if (!(e instanceof ApiError && e.fields)) toast.error("Couldn't save", { description: e.message });
    },
  });
}

function fieldErr(m: { error: Error | null }, k: string) {
  return m.error instanceof ApiError ? m.error.fields?.[k] : undefined;
}

function GeneralCard({ bot }: { bot: Bot }) {
  const [name, setName] = useState(bot.name);
  useEffect(() => setName(bot.name), [bot.name]);
  const m = useUpdateBot(bot.id);
  const dirty = name.trim() !== bot.name && name.trim().length > 0;
  return (
    <SettingsSection
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) m.mutate({ name: name.trim() }, { onSuccess: () => toast.success('Name updated') });
      }}
      title="General"
      description="The name is shown in Genius only. Your bot’s Discord username is set in the Developer Portal."
      footer={
        <Button type="submit" size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} loading={m.isPending}>
          Save
        </Button>
      }
    >
      <Field label="Name" error={fieldErr(m, 'name')} className="max-w-sm">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} aria-invalid={!!fieldErr(m, 'name')} />
      </Field>
    </SettingsSection>
  );
}

function TokenCard({ bot }: { bot: Bot }) {
  return (
    <SettingsSection
      title="Discord token"
      description={
        <>
          Encrypted at rest and never displayed. Get one from the{' '}
          <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer" className="rounded-sm text-fg underline decoration-border-strong underline-offset-4 transition-colors hover:decoration-fg">
            Developer Portal
          </a>
          .
        </>
      }
    >
      {bot.hasToken ? (
        <div className="flex items-center gap-3">
          <Avatar src={bot.avatarUrl} name={bot.discordUsername ?? bot.name} size="md" round />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] leading-5 font-medium" title={bot.discordUsername ?? undefined}>
              Connected as @{bot.discordUsername ?? 'unknown'}
            </p>
            {bot.applicationId && (
              <p className="flex items-center gap-1 text-xs leading-5 text-muted">
                App ID <span className="truncate font-mono">{bot.applicationId}</span>
                <CopyButton value={bot.applicationId} label="Copy app ID" className="-my-1" />
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="text-[13px] leading-5 text-muted">No token connected. The bot can’t go online until you add one.</p>
      )}
      <Field label={bot.hasToken ? 'Replace token' : 'Bot token'}>
        <TokenForm bot={bot} submitLabel={bot.hasToken ? 'Replace' : 'Connect'} />
      </Field>
    </SettingsSection>
  );
}

const STATUS_COLORS: Record<PresenceStatus, string> = { online: '#23a55a', idle: '#f0b232', dnd: '#f23f43', invisible: '#80848e' };
const STATUS_LABEL: Record<PresenceStatus, string> = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', invisible: 'Invisible' };
const ACTIVITY_TYPES: ActivityType[] = ['Playing', 'Streaming', 'Listening', 'Watching', 'Competing', 'Custom'];

function activityLine(p: BotPresence) {
  if (!p.activityType || !p.activityText.trim()) return null;
  const t = p.activityText.trim();
  switch (p.activityType) {
    case 'Playing':
      return <>Playing <b className="font-semibold">{t}</b></>;
    case 'Streaming':
      return <>Streaming <b className="font-semibold">{t}</b></>;
    case 'Listening':
      return <>Listening to <b className="font-semibold">{t}</b></>;
    case 'Watching':
      return <>Watching <b className="font-semibold">{t}</b></>;
    case 'Competing':
      return <>Competing in <b className="font-semibold">{t}</b></>;
    default:
      return <>{t}</>;
  }
}

function PresencePreview({ bot, presence }: { bot: Bot; presence: BotPresence }) {
  const line = activityLine(presence);
  return (
    <figure className="max-w-sm">
      <figcaption className="mb-1.5 text-[13px] font-medium">Preview</figcaption>
      {/* Discord's own colours — intentionally not themed. */}
      <div className="flex items-center gap-3 rounded-lg bg-[#2b2d31] px-3 py-2.5 text-[#f2f3f5]">
        <div className="relative">
          {bot.avatarUrl ? (
            <img src={bot.avatarUrl} alt="" className="size-8 rounded-full object-cover" />
          ) : (
            <div className="flex size-8 items-center justify-center rounded-full bg-[#5865f2] text-xs font-semibold text-white">{(bot.discordUsername ?? bot.name).slice(0, 2).toUpperCase()}</div>
          )}
          <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-[3px] border-[#2b2d31]" style={{ background: STATUS_COLORS[presence.status] }} title={STATUS_LABEL[presence.status]} />
        </div>
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[15px] leading-5 font-medium" style={{ color: presence.status === 'invisible' ? '#80848e' : undefined }}>
            <span className="truncate">{bot.discordUsername ?? bot.name}</span>
            <span className="rounded-[3px] bg-[#5865f2] px-1 text-[10px] leading-[15px] font-semibold text-white">APP</span>
          </p>
          {line && presence.status !== 'invisible' && <p className="truncate text-xs text-[#b5bac1]">{line}</p>}
        </div>
      </div>
    </figure>
  );
}

function PresenceCard({ bot }: { bot: Bot }) {
  const [p, setP] = useState<BotPresence>(bot.presence);
  useEffect(() => setP(bot.presence), [bot.presence]);
  const m = useUpdateBot(bot.id);
  const dirty = JSON.stringify(p) !== JSON.stringify(bot.presence);
  const set = (patch: Partial<BotPresence>) => setP((x) => ({ ...x, ...patch }));
  return (
    <SettingsSection
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        const presence: BotPresence = { ...p, activityText: p.activityText.trim(), streamUrl: p.activityType === 'Streaming' ? p.streamUrl?.trim() || undefined : undefined };
        m.mutate({ presence }, { onSuccess: () => toast.success(bot.status === 'running' ? 'Presence updated live' : 'Presence saved') });
      }}
      title="Presence"
      description="Online status and activity shown under your bot’s name."
      hint="Applied immediately while the bot is running."
      footer={
        <>
          <Button type="submit" size="sm" variant={dirty ? 'primary' : 'secondary'} disabled={!dirty} loading={m.isPending}>
            Save
          </Button>
          {dirty && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setP(bot.presence)}>
              Reset
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status">
            <Select value={p.status} onChange={(e) => set({ status: e.target.value as PresenceStatus })}>
              {(Object.keys(STATUS_LABEL) as PresenceStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Activity">
            <Select value={p.activityType ?? ''} onChange={(e) => set({ activityType: (e.target.value || null) as ActivityType | null })}>
              <option value="">None</option>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'Custom' ? 'Custom status' : t}
                </option>
              ))}
            </Select>
          </Field>
          {p.activityType && (
            <Field label={p.activityType === 'Custom' ? 'Status text' : 'Activity text'} className="sm:col-span-2" help="Templates like {bot.guildCount} are supported." error={fieldErr(m, 'presence')}>
              <Input value={p.activityText} onChange={(e) => set({ activityText: e.target.value })} maxLength={128} placeholder={p.activityType === 'Listening' ? '/help' : 'with {bot.guildCount} servers'} />
            </Field>
          )}
          {p.activityType === 'Streaming' && (
            <Field label="Stream URL" className="sm:col-span-2" help="Must be a Twitch or YouTube URL for the purple streaming badge.">
              <Input value={p.streamUrl ?? ''} onChange={(e) => set({ streamUrl: e.target.value })} placeholder="https://twitch.tv/yourchannel" type="url" />
            </Field>
          )}
        </div>
        <PresencePreview bot={bot} presence={p} />
      </div>
    </SettingsSection>
  );
}

function DevGuildCard({ bot }: { bot: Bot }) {
  const [id, setId] = useState(bot.devGuildId ?? '');
  useEffect(() => setId(bot.devGuildId ?? ''), [bot.devGuildId]);
  const m = useUpdateBot(bot.id);
  const valid = !id.trim() || /^\d{15,22}$/.test(id.trim());
  const dirty = id.trim() !== (bot.devGuildId ?? '');
  return (
    <SettingsSection
      as="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && valid) m.mutate({ devGuildId: id.trim() || null }, { onSuccess: () => toast.success('Development server saved') });
      }}
      title="Development server"
      description="Slash commands register instantly in this server while you build. Global registration can take up to an hour."
      footer={
        <Button type="submit" size="sm" variant={dirty && valid ? 'primary' : 'secondary'} disabled={!dirty || !valid} loading={m.isPending}>
          Save
        </Button>
      }
    >
      <Field label="Server ID" className="max-w-sm" error={!valid ? 'Server IDs are 15–22 digits.' : fieldErr(m, 'devGuildId')} help="Optional. In Discord, enable Developer Mode, then right-click your server → Copy Server ID.">
        <Input value={id} onChange={(e) => setId(e.target.value)} placeholder="123456789012345678" className="font-mono text-[13px]" inputMode="numeric" aria-invalid={!valid} />
      </Field>
    </SettingsSection>
  );
}

function ToggleRow({ title, desc, checked, onChange }: { title: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-6">
      <span>
        <span className="block text-[13px] leading-5 font-medium">{title}</span>
        <span className="block text-[13px] leading-5 text-muted">{desc}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} className="mt-0.5" />
    </label>
  );
}

function HostingCard({ bot }: { bot: Bot }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (b: Pick<UpdateBotBody, 'autoStart' | 'autoRestart'>) => api.bots.update(bot.id, b),
    onMutate: (b) => {
      const prev = qc.getQueryData<Bot>(qk.bot(bot.id));
      if (prev) writeBot(qc, { ...prev, ...b });
      return { prev };
    },
    onError: (e, _b, ctx) => {
      if (ctx?.prev) writeBot(qc, ctx.prev);
      toast.error("Couldn't save", { description: e.message });
    },
    onSuccess: (b, vars) => {
      writeBot(qc, b);
      if (vars.autoStart !== undefined) toast.success(vars.autoStart ? 'Auto-start on' : 'Auto-start off');
      else if (vars.autoRestart !== undefined) toast.success(vars.autoRestart ? 'Restart on crash on' : 'Restart on crash off');
    },
  });
  return (
    <SettingsSection title="Hosting" description="How Genius keeps your bot online. Changes save immediately.">
      <div className="space-y-5">
        <ToggleRow title="Start automatically" desc="Boot this bot whenever the Genius server starts, so it stays online 24/7." checked={bot.autoStart} onChange={(v) => m.mutate({ autoStart: v })} />
        <ToggleRow title="Restart on crash" desc="If the bot process exits unexpectedly, restart it with exponential backoff." checked={bot.autoRestart} onChange={(v) => m.mutate({ autoRestart: v })} />
      </div>
    </SettingsSection>
  );
}

function DangerCard({ bot }: { bot: Bot }) {
  const [open, setOpen] = useState(false);
  const [removeToken, setRemoveToken] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const m = useUpdateBot(bot.id);
  return (
    <SettingsSection danger title="Danger zone" description="These actions can’t be undone.">
      <div className="divide-y divide-danger/20 rounded-xl border border-danger/25">
        {bot.hasToken && (
          <DangerRow
            title="Remove token"
            description="Disconnects the bot from Discord. It can’t start again until you add a new token."
            action={
              <Button size="sm" variant="danger" onClick={() => setRemoveToken(true)}>
                Remove token
              </Button>
            }
          />
        )}
        <DangerRow
          title="Delete bot"
          description="Permanently deletes this bot, its commands and events, logs and database. Marketplace listings you published remain."
          action={
            <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
              Delete bot
            </Button>
          }
        />
      </div>
      <ConfirmDialog
        open={removeToken}
        onOpenChange={setRemoveToken}
        title="Remove the bot token?"
        description="The bot will be unable to start until you add a new token."
        confirmLabel="Remove token"
        onConfirm={() =>
          m.mutateAsync({ token: '' }).then(() => {
            toast.success('Token removed');
          })
        }
      />
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${bot.name}?`}
        description="This stops the bot and permanently deletes all of its data. This cannot be undone."
        confirmLabel="Delete bot"
        confirmText={bot.name}
        onConfirm={async () => {
          try {
            await api.bots.remove(bot.id);
          } catch (e) {
            toast.error("Couldn't delete", { description: (e as Error).message });
            throw e;
          }
          qc.setQueryData<Bot[]>(qk.bots, (l) => l?.filter((b) => b.id !== bot.id));
          qc.removeQueries({ queryKey: qk.bot(bot.id) });
          qc.invalidateQueries({ queryKey: qk.overview });
          toast.success(`${bot.name} deleted`);
          navigate('/app', { replace: true });
        }}
      />
    </SettingsSection>
  );
}

export default function BotSettingsPage() {
  const { bot } = useBotContext();
  useDocumentTitle(`Settings · ${bot.name}`);
  return (
    <SettingsList>
      <GeneralCard bot={bot} />
      <TokenCard bot={bot} />
      <PresenceCard bot={bot} />
      <DevGuildCard bot={bot} />
      <HostingCard bot={bot} />
      <DangerCard bot={bot} />
    </SettingsList>
  );
}
