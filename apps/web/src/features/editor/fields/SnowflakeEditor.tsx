import { useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { AtSign, Check, ChevronsUpDown, Folder, Hash, Megaphone, MessageSquare, MessagesSquare, Radio, Search, Shield, Volume2, type LucideIcon } from 'lucide-react';
import type { DiscordChannelLite, DiscordRoleLite } from '@genius/shared';
import { cn } from '@/lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from '../components/Popover';
import { useGuildChannels, useGuildRoles } from '../lib/hooks';
import type { EditorProps } from './basic';
import { useFieldEnv } from './context';
import { cmdkGroupCls, hintCls, popEmptyCls, popRowCls, popSearchCls, popSearchInputCls } from './parts';
import { TemplateInput } from './TemplateInput';

const CHANNEL_ICONS: Record<string, LucideIcon> = {
  GuildText: Hash,
  GuildVoice: Volume2,
  GuildAnnouncement: Megaphone,
  GuildForum: MessagesSquare,
  GuildMedia: MessagesSquare,
  GuildStageVoice: Radio,
  GuildCategory: Folder,
  PublicThread: MessageSquare,
  PrivateThread: MessageSquare,
  AnnouncementThread: MessageSquare,
};

const PLACEHOLDERS: Record<string, string> = {
  channel: 'Channel ID or {channel.id}',
  role: 'Role ID or {var.role.id}',
  user: 'User ID or {user.id}',
  guild: 'Server ID or {guild.id}',
  message: 'Message ID or {message.id}',
};

export function SnowflakeEditor({ field, value, onChange, invalid, id }: EditorProps) {
  const env = useFieldEnv();
  const v = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  const isChannel = field.type === 'channel';
  const isRole = field.type === 'role';
  const channelsQ = useGuildChannels(isChannel ? env.botId : undefined, env.guildId);
  const rolesQ = useGuildRoles(isRole ? env.botId : undefined, env.guildId);

  const channels = useMemo(() => {
    const list = Array.isArray(channelsQ.data) ? channelsQ.data : [];
    const allowed = field.channelTypes?.length ? new Set(field.channelTypes) : null;
    return list.filter((c) => (allowed ? allowed.has(c.type) : c.type !== 'GuildCategory'));
  }, [channelsQ.data, field.channelTypes]);
  const categories = useMemo(() => new Map((Array.isArray(channelsQ.data) ? channelsQ.data : []).filter((c) => c.type === 'GuildCategory').map((c) => [c.id, c])), [channelsQ.data]);
  const roles = useMemo(() => (Array.isArray(rolesQ.data) ? [...rolesQ.data].sort((a, b) => b.position - a.position) : []), [rolesQ.data]);

  const hasPicker = (isChannel && channels.length > 0) || (isRole && roles.length > 0);
  const resolvedChannel = isChannel ? channels.find((c) => c.id === v) : undefined;
  const resolvedRole = isRole ? roles.find((r) => r.id === v) : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <TemplateInput
          id={id}
          value={v}
          onChange={(x) => onChange(x || undefined)}
          placeholder={field.placeholder ?? PLACEHOLDERS[field.type] ?? 'ID'}
          templatable={field.templatable !== false}
          invalid={invalid}
          className="min-w-0 flex-1"
          inputClassName={/^\d{15,22}$/.test(v) ? 'font-mono text-[12.5px]' : undefined}
        />
        {hasPicker && isChannel && <ChannelPicker channels={channels} categories={categories} value={v} onPick={(cid) => onChange(cid)} />}
        {hasPicker && isRole && <RolePicker roles={roles} value={v} onPick={(rid) => onChange(rid)} />}
      </div>
      {resolvedChannel && (
        <p className={cn(hintCls, 'flex min-w-0 items-center gap-1')}>
          {(() => {
            const Icon = CHANNEL_ICONS[resolvedChannel.type] ?? Hash;
            return <Icon className="size-3 shrink-0" />;
          })()}
          <span className="truncate text-fg" title={resolvedChannel.name}>
            {resolvedChannel.name}
          </span>
          {resolvedChannel.parentId && categories.get(resolvedChannel.parentId) && <span className="shrink-0">in {categories.get(resolvedChannel.parentId)!.name}</span>}
        </p>
      )}
      {resolvedRole && (
        <p className={cn(hintCls, 'flex min-w-0 items-center gap-1.5')}>
          <span className="size-2 shrink-0 rounded-full" style={{ background: resolvedRole.color && resolvedRole.color !== '#000000' ? resolvedRole.color : 'var(--subtle)' }} />
          <span className="truncate text-fg" title={resolvedRole.name}>
            @{resolvedRole.name}
          </span>
        </p>
      )}
    </div>
  );
}

function PickerButton({ label }: { label: string }) {
  return (
    <PopoverTrigger asChild>
      <button
        type="button"
        title={label}
        aria-label={label}
        className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted transition-colors duration-150 hover:border-border-strong hover:text-fg data-[state=open]:border-ring data-[state=open]:text-fg"
      >
        <ChevronsUpDown className="size-3.5" />
      </button>
    </PopoverTrigger>
  );
}

function PickerShell({ children, placeholder }: { children: React.ReactNode; placeholder: string }) {
  return (
    <PopoverContent align="end" className="w-[280px] p-0">
      <Command loop className="flex max-h-[min(360px,var(--radix-popover-content-available-height))] flex-col">
        <div className={popSearchCls}>
          <Search />
          <Command.Input autoFocus placeholder={placeholder} className={popSearchInputCls} />
        </div>
        <Command.List className="min-h-0 flex-1 overflow-y-auto p-1">
          <Command.Empty className={popEmptyCls}>Nothing found.</Command.Empty>
          {children}
        </Command.List>
      </Command>
    </PopoverContent>
  );
}

const groupCls = cmdkGroupCls;
const itemCls = cn(popRowCls, 'data-[selected=true]:bg-surface-2');
const selectedTagCls = 'ml-auto shrink-0 pl-2 text-[11px] text-muted';

function ChannelPicker({ channels, categories, value, onPick }: { channels: DiscordChannelLite[]; categories: Map<string, DiscordChannelLite>; value: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => {
    const m = new Map<string, DiscordChannelLite[]>();
    for (const c of [...channels].sort((a, b) => a.position - b.position)) {
      const k = c.parentId && categories.has(c.parentId) ? c.parentId : '';
      (m.get(k) ?? m.set(k, []).get(k)!).push(c);
    }
    return [...m.entries()].sort(([a], [b]) => (a ? categories.get(a)!.position : -1) - (b ? categories.get(b)!.position : -1));
  }, [channels, categories]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PickerButton label="Pick channel" />
      <PickerShell placeholder="Search channels…">
        {groups.map(([parent, list]) => (
          <Command.Group key={parent || 'none'} heading={parent ? categories.get(parent)!.name : 'No category'} className={groupCls}>
            {list.map((c) => {
              const Icon = CHANNEL_ICONS[c.type] ?? Hash;
              return (
                <Command.Item
                  key={c.id}
                  value={`${c.name} ${c.id}`}
                  onSelect={() => {
                    onPick(c.id);
                    setOpen(false);
                  }}
                  className={itemCls}
                >
                  <Icon className="size-3.5 shrink-0 text-muted" />
                  <span className="min-w-0 truncate" title={c.name}>
                    {c.name}
                  </span>
                  {c.id === value && <Check className="ml-auto size-3.5 shrink-0 text-fg" aria-label="Selected" />}
                </Command.Item>
              );
            })}
          </Command.Group>
        ))}
      </PickerShell>
    </Popover>
  );
}

function RolePicker({ roles, value, onPick }: { roles: DiscordRoleLite[]; value: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PickerButton label="Pick role" />
      <PickerShell placeholder="Search roles…">
        {roles.map((r) => (
          <Command.Item
            key={r.id}
            value={`${r.name} ${r.id}`}
            onSelect={() => {
              onPick(r.id);
              setOpen(false);
            }}
            className={itemCls}
          >
            {r.name === '@everyone' ? (
              <AtSign className="size-3.5 shrink-0 text-muted" />
            ) : (
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                <span className="size-2.5 rounded-full" style={{ background: r.color && r.color !== '#000000' ? r.color : 'var(--subtle)' }} />
              </span>
            )}
            <span className="min-w-0 truncate" title={r.name}>
              {r.name}
            </span>
            {r.id === value ? (
              <Check className="ml-auto size-3.5 shrink-0 text-fg" aria-label="Selected" />
            ) : (
              r.managed && (
                <span className={selectedTagCls} title="Managed by an integration">
                  <Shield className="size-3" aria-label="Managed" />
                </span>
              )
            )}
          </Command.Item>
        ))}
      </PickerShell>
    </Popover>
  );
}
