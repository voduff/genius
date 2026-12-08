import type { FieldDef, FieldOption, HandleDef, VariableDoc } from '../types';

/* ───────────── outputs ───────────── */

export const NEXT: HandleDef[] = [{ id: 'next' }];
export const ERROR_HANDLE: HandleDef = { id: 'error', label: 'Error', tone: 'error' };
export const NEXT_ERROR: HandleDef[] = [{ id: 'next', label: 'Done', tone: 'success' }, ERROR_HANDLE];
export const TRUE_FALSE: HandleDef[] = [
  { id: 'true', label: 'True', tone: 'success' },
  { id: 'false', label: 'False', tone: 'error' },
];

/* ───────────── option helpers ───────────── */

export const opts = (...values: (string | [string, string])[]): FieldOption[] =>
  values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v }));

/* ───────────── common fields ───────────── */

export const memberField = (key = 'user', label = 'Member', extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'user',
  default: '{user.id}',
  placeholder: '{user.id}',
  help: 'User ID, mention or template. Defaults to the acting user.',
  ...extra,
});

export const targetMemberField = (key = 'user', label = 'Member', extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'user',
  required: true,
  placeholder: '{option.user.id}',
  help: 'User ID, mention or template (e.g. {option.user.id}).',
  ...extra,
});

export const channelField = (key = 'channel', label = 'Channel', extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'channel',
  default: '{channel.id}',
  placeholder: '{channel.id}',
  ...extra,
});

export const messageField = (key = 'message', label = 'Message', extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'message',
  default: '{message.id}',
  placeholder: '{message.id}',
  help: 'Message ID or link.',
  ...extra,
});

export const roleField = (key = 'role', label = 'Role', extra: Partial<FieldDef> = {}): FieldDef => ({
  key,
  label,
  type: 'role',
  required: true,
  help: 'Role ID, mention or exact role name.',
  ...extra,
});

export const guildField = (extra: Partial<FieldDef> = {}): FieldDef => ({
  key: 'guild',
  label: 'Server',
  type: 'guild',
  default: '',
  placeholder: '{guild.id}',
  help: 'Leave empty to use the current server.',
  advanced: true,
  ...extra,
});

export const reasonField = (extra: Partial<FieldDef> = {}): FieldDef => ({
  key: 'reason',
  label: 'Audit log reason',
  type: 'text',
  placeholder: 'Requested by {user.username}',
  advanced: true,
  ...extra,
});

export const outputVarField = (def: string, label = 'Save result as', extra: Partial<FieldDef> = {}): FieldDef => ({
  key: 'outputVar',
  label,
  type: 'variable',
  default: def,
  help: 'Variable name (no braces). Read it later with {var.' + def + '}.',
  ...extra,
});

/** Fields shared by blocks that compose a message (send, reply, edit, DM, follow-up, webhook). */
export function messagePayloadFields(o: { files?: boolean; tts?: boolean; mentions?: boolean; components?: boolean } = {}): FieldDef[] {
  const { files = true, tts = true, mentions = true, components = true } = o;
  const fields: FieldDef[] = [
    { key: 'content', label: 'Content', type: 'textarea', placeholder: 'Hello {user.mention}!', help: 'Up to 2000 characters.' },
    {
      key: 'embeds',
      label: 'Embeds',
      type: 'list',
      itemLabel: 'Add embed',
      maxItems: 10,
      itemFields: [{ key: 'embed', label: 'Embed', type: 'embed' }],
    },
  ];
  if (components) fields.push({ key: 'components', label: 'Buttons & menus', type: 'components' });
  if (files)
    fields.push({
      key: 'files',
      label: 'Attachments',
      type: 'list',
      itemLabel: 'Add file',
      maxItems: 10,
      group: 'Attachments',
      itemFields: [
        { key: 'url', label: 'File URL', type: 'text', required: true, placeholder: 'https://example.com/image.png' },
        { key: 'name', label: 'File name', type: 'text', placeholder: 'image.png' },
        { key: 'spoiler', label: 'Spoiler', type: 'boolean', default: false },
      ],
    });
  if (mentions)
    fields.push({
      key: 'allowedMentions',
      label: 'Allowed mentions',
      type: 'multiselect',
      default: ['users', 'roles'],
      options: opts(['users', 'Users'], ['roles', 'Roles'], ['everyone', '@everyone / @here'], ['repliedUser', 'Ping replied user']),
      help: 'Which mentions in the content actually ping.',
      advanced: true,
    });
  if (tts) fields.push({ key: 'tts', label: 'Text-to-speech', type: 'boolean', default: false, advanced: true });
  fields.push(
    { key: 'suppressEmbeds', label: 'Suppress link embeds', type: 'boolean', default: false, advanced: true },
    { key: 'silent', label: 'Silent (no notification)', type: 'boolean', default: false, advanced: true },
  );
  return fields;
}

export const SCOPE_OPTIONS = opts(
  ['global', 'Global (whole bot)'],
  ['guild', 'Server'],
  ['user', 'User (across servers)'],
  ['member', 'Member (user in this server)'],
  ['channel', 'Channel'],
);

/** Database scope + optional scope id override. */
export function scopeFields(defaultScope = 'member', extra: { scopes?: FieldOption[] } = {}): FieldDef[] {
  return [
    { key: 'scope', label: 'Scope', type: 'select', default: defaultScope, options: extra.scopes ?? SCOPE_OPTIONS },
    {
      key: 'scopeId',
      label: 'Scope target',
      type: 'text',
      default: '',
      placeholder: 'empty = current',
      help: 'Override the server/user/channel the value belongs to. For member scope give a user ID (current server is used). Leave empty for the acting user/server/channel.',
      showIf: { field: 'scope', notEquals: 'global' },
      advanced: true,
    },
  ];
}

/* ───────────── context variable docs ───────────── */

export const USER_VARS: VariableDoc[] = [
  { path: 'user.id', description: 'Acting user ID' },
  { path: 'user.username', description: 'Username', example: 'wumpus' },
  { path: 'user.displayName', description: 'Global display name' },
  { path: 'user.mention', description: 'Mention string', example: '<@123>' },
  { path: 'user.avatarUrl', description: 'Avatar URL' },
  { path: 'user.bot', description: 'Whether the user is a bot' },
  { path: 'user.createdAt', description: 'Account creation date (ISO)' },
];

export const MEMBER_VARS: VariableDoc[] = [
  { path: 'member.id', description: 'Member (user) ID' },
  { path: 'member.nickname', description: 'Server nickname (may be empty)' },
  { path: 'member.displayName', description: 'Name shown in the server' },
  { path: 'member.roles', description: 'List of role IDs' },
  { path: 'member.joinedAt', description: 'When they joined (ISO)' },
  { path: 'member.permissions', description: 'List of permission names' },
  { path: 'member.mention', description: 'Mention string' },
];

export const GUILD_VARS: VariableDoc[] = [
  { path: 'guild.id', description: 'Server ID (alias: server.id)' },
  { path: 'guild.name', description: 'Server name' },
  { path: 'guild.memberCount', description: 'Member count' },
  { path: 'guild.ownerId', description: 'Owner user ID' },
  { path: 'guild.iconUrl', description: 'Server icon URL' },
];

export const CHANNEL_VARS: VariableDoc[] = [
  { path: 'channel.id', description: 'Channel ID' },
  { path: 'channel.name', description: 'Channel name' },
  { path: 'channel.type', description: 'Channel type name, e.g. GuildText' },
  { path: 'channel.mention', description: 'Channel mention', example: '<#123>' },
  { path: 'channel.topic', description: 'Channel topic' },
  { path: 'channel.parentId', description: 'Category / parent channel ID' },
];

export const MESSAGE_VARS: VariableDoc[] = [
  { path: 'message.id', description: 'Message ID' },
  { path: 'message.content', description: 'Message text' },
  { path: 'message.url', description: 'Jump link' },
  { path: 'message.authorId', description: 'Author user ID' },
  { path: 'message.attachments', description: 'List of attachments ({url, name, size, contentType})' },
  { path: 'message.mentions', description: 'Mentioned users/roles/channels ({users, roles, channels} ID lists)' },
];

export const INTERACTION_VARS: VariableDoc[] = [
  { path: 'interaction.id', description: 'Interaction ID' },
  { path: 'interaction.customId', description: 'Custom ID of the clicked component / modal' },
  { path: 'interaction.values', description: 'Selected values (select menus)' },
  { path: 'interaction.commandName', description: 'Invoked command name' },
  { path: 'interaction.locale', description: "User's locale, e.g. en-US" },
];

export const BASE_CTX = [...USER_VARS, ...MEMBER_VARS, ...GUILD_VARS, ...CHANNEL_VARS];

export const DURATION_HELP = 'Seconds, or e.g. "30s", "10m", "1h30m", "2d".';
