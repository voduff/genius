import type { Bot, Flow, FlowGraph } from '@genius/shared';

/**
 * Local fixtures so the editor can be developed without the API.
 * Open /app/bots/demo/flows/demo to load DEMO_FLOW (saves are simulated, nothing hits the network).
 */
export const DEMO_GRAPH: FlowGraph = {
  nodes: [
    {
      id: 'trigger',
      type: 'trigger.slash_command',
      position: { x: 0, y: 40 },
      data: {
        name: 'warn',
        description: 'Warn and time out a member',
        options: [
          { name: 'member', description: 'Who to warn', type: 'user', required: true },
          { name: 'reason', description: 'Why', type: 'string', required: false },
        ],
        defaultPermissions: ['ModerateMembers'],
        dmPermission: false,
        ephemeral: false,
      },
    },
    {
      id: 'check',
      type: 'condition.compare',
      position: { x: 344, y: 40 },
      label: 'Reason given?',
      data: { match: 'all', conditions: [{ left: '{option.reason}', operator: 'empty', right: '' }] },
    },
    {
      id: 'default_reason',
      type: 'data.set_variable',
      position: { x: 688, y: -60 },
      data: { outputVar: 'reason', value: 'No reason provided' },
    },
    {
      id: 'given_reason',
      type: 'data.set_variable',
      position: { x: 688, y: 140 },
      data: { outputVar: 'reason', value: '{option.reason}' },
    },
    {
      id: 'timeout',
      type: 'action.timeout_member',
      position: { x: 1032, y: 40 },
      data: { user: '{option.member.id}', duration: '10m', reason: '{var.reason}' },
    },
    {
      id: 'reply',
      type: 'action.send_message',
      position: { x: 1376, y: -40 },
      data: {
        target: 'reply',
        content: '⚠️ {option.member.mention} has been warned.',
        embeds: [
          {
            embed: {
              title: 'Member warned',
              description: '**Reason:** {var.reason}\nModerator: {user.mention}',
              color: '#F5A524',
              fields: [
                { name: 'Duration', value: '10 minutes', inline: true },
                { name: 'Server', value: '{guild.name}', inline: true },
              ],
              footer: { text: 'Genius moderation' },
              timestamp: true,
            },
          },
        ],
        components: [
          {
            components: [
              { kind: 'button', style: 'danger', label: 'Undo', customId: 'warn_undo', emoji: '↩️' },
              { kind: 'button', style: 'link', label: 'Rules', url: 'https://example.com/rules' },
            ],
          },
        ],
        ephemeral: false,
        outputVar: 'sent',
      },
    },
    {
      id: 'log',
      type: 'action.http_request',
      position: { x: 1376, y: 260 },
      label: 'Report failure',
      data: {
        method: 'POST',
        url: 'https://hooks.example.com/mod-log',
        headers: [{ key: 'Content-Type', value: 'application/json' }],
        body: '{\n  "error": "{error.message}",\n  "user": "{option.member.id}"\n}',
        outputVar: 'response',
      },
    },
    {
      id: 'react',
      type: 'action.react',
      position: { x: 1720, y: -40 },
      disabled: true,
      data: { channel: '{channel.id}', message: '{var.sent.id}', emoji: '✅' },
    },
  ],
  edges: [
    { id: 'e1', source: 'trigger', sourceHandle: 'next', target: 'check', targetHandle: 'in' },
    { id: 'e2', source: 'check', sourceHandle: 'true', target: 'default_reason', targetHandle: 'in' },
    { id: 'e3', source: 'check', sourceHandle: 'false', target: 'given_reason', targetHandle: 'in' },
    { id: 'e4', source: 'default_reason', sourceHandle: 'next', target: 'timeout', targetHandle: 'in' },
    { id: 'e5', source: 'given_reason', sourceHandle: 'next', target: 'timeout', targetHandle: 'in' },
    { id: 'e6', source: 'timeout', sourceHandle: 'next', target: 'reply', targetHandle: 'in' },
    { id: 'e7', source: 'timeout', sourceHandle: 'error', target: 'log', targetHandle: 'in' },
    { id: 'e8', source: 'reply', sourceHandle: 'next', target: 'react', targetHandle: 'in' },
  ],
  notes: [{ id: 'note1', position: { x: 340, y: -150 }, text: 'Moderators only — the command requires the Moderate Members permission.', width: 280, height: 104 }],
};

const now = new Date().toISOString();

export const DEMO_FLOW: Flow = {
  id: 'demo',
  botId: 'demo',
  name: 'Warn member',
  description: 'Warns a member, times them out for 10 minutes and posts a summary.',
  kind: 'command',
  triggerType: 'trigger.slash_command',
  enabled: true,
  nodeCount: DEMO_GRAPH.nodes.length,
  marketplaceItemId: null,
  createdAt: now,
  updatedAt: now,
  graph: DEMO_GRAPH,
};

export const DEMO_BOT: Bot = {
  id: 'demo',
  name: 'Demo Bot',
  applicationId: null,
  discordUsername: null,
  avatarUrl: null,
  hasToken: false,
  status: 'stopped',
  statusMessage: null,
  presence: { status: 'online', activityType: null, activityText: '' },
  autoRestart: true,
  autoStart: false,
  devGuildId: null,
  flowCount: 1,
  startedAt: null,
  createdAt: now,
  updatedAt: now,
};
