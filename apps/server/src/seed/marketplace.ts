import type { FlowEdge, FlowGraph, FlowNode } from '@genius/shared';
import { nanoid } from 'nanoid';
import { nowIso, type DB } from '../db';
import { blockDefaults } from '../services/flows';
import { graphListingMeta, normalizeTags } from '../services/marketplace';

/**
 * First-boot marketplace content, authored by the built-in "genius" system user.
 * Uses only blocks guaranteed by the seed catalog (see packages/shared/src/blocks/catalog/seed.ts).
 */

const SPACING = 300;

function node(id: string, type: string, col: number, row: number, data: Record<string, unknown> = {}, label?: string): FlowNode {
  const n: FlowNode = { id, type, position: { x: col * SPACING, y: row * 160 }, data: { ...blockDefaults(type), ...data } };
  if (label) n.label = label;
  return n;
}

function edge(source: string, sourceHandle: string, target: string): FlowEdge {
  return { id: `e-${source}-${sourceHandle}-${target}`, source, sourceHandle, target, targetHandle: 'in' };
}

const opt = (name: string, description: string, type = 'string', required = false) => ({ name, description, type, required });

interface SeedListing {
  name: string;
  description: string;
  tags: string[];
  readme: string;
  graph: FlowGraph;
}

export const SEED_LISTINGS: SeedListing[] = [
  {
    name: '/ping',
    description: 'The classic health check — replies with a friendly pong so you know your bot is alive.',
    tags: ['utility', 'starter'],
    readme: `# /ping

The simplest possible command, and the best first thing to install on a new bot.

## What it does
When someone runs \`/ping\`, the bot replies with an embed saying **Pong!** and mentions the user.

## Setup
Nothing to configure. Install it, start your bot, and type \`/ping\` in any server the bot is in.

> **Tip:** set a *Dev guild* in your bot settings so new commands appear instantly while you're building.

## Customize
- Change the reply text or embed colour in the **Send Message** block.
- Turn on **Only visible to user** to make the reply ephemeral.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, { name: 'ping', description: 'Check that the bot is online' }),
        node('reply', 'action.send_message', 1, 0, {
          content: '',
          embeds: [{ embed: { title: '🏓 Pong!', description: 'I\'m online and listening, {user.mention}.', color: '#22c55e', timestamp: true } }],
        }),
      ],
      edges: [edge('trigger', 'next', 'reply')],
    },
  },
  {
    name: '/8ball',
    description: 'Ask the magic 8-ball a yes/no question and get a randomly chosen answer.',
    tags: ['fun', 'games'],
    readme: `# /8ball

A tiny fortune teller for your server.

## Usage
\`/8ball question: Will it rain tomorrow?\`

## How it works
1. **Set Variable** stores the possible answers as a \`;\`-separated list.
2. **Send Message** picks one at random with the template \`{var.answers | split:";" | random}\` and replies with an embed that repeats the question.

## Customize
Edit the list in the **Set Variable** block — add as many answers as you like, separated by \`;\`.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, {
          name: '8ball',
          description: 'Ask the magic 8-ball a question',
          options: [opt('question', 'Your yes/no question', 'string', true)],
        }),
        node('answers', 'data.set_variable', 1, 0, {
          outputVar: 'answers',
          value:
            'It is certain.;Without a doubt.;You may rely on it.;Yes, definitely.;Most likely.;Outlook good.;Signs point to yes.;Reply hazy, try again.;Ask again later.;Better not tell you now.;Cannot predict now.;Don\'t count on it.;My reply is no.;My sources say no.;Very doubtful.',
        }, 'Possible answers'),
        node('reply', 'action.send_message', 2, 0, {
          content: '',
          embeds: [
            {
              embed: {
                title: '🎱 The magic 8-ball says…',
                color: '#6366f1',
                fields: [
                  { name: 'Question', value: '{option.question}', inline: false },
                  { name: 'Answer', value: '{var.answers | split:";" | random}', inline: false },
                ],
                footer: { text: 'Asked by {user.username}' },
              },
            },
          ],
        }),
      ],
      edges: [edge('trigger', 'next', 'answers'), edge('answers', 'next', 'reply')],
    },
  },
  {
    name: '/avatar',
    description: "Show anyone's avatar in a big embed — defaults to your own when no user is given.",
    tags: ['utility', 'embed'],
    readme: `# /avatar

Displays a user's avatar at full size in an embed.

## Usage
- \`/avatar\` — shows your own avatar
- \`/avatar user: @someone\` — shows theirs

## How it works
An **If / Else** block checks whether the \`user\` option was filled in, then one of two **Send Message** blocks
replies with an embed whose image is \`{option.user.avatarUrl}\` or \`{user.avatarUrl}\`.

A good example of branching on optional command options.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, {
          name: 'avatar',
          description: "Show a user's avatar",
          options: [opt('user', 'Whose avatar to show (defaults to you)', 'user', false)],
        }),
        node('check', 'condition.compare', 1, 0, {
          match: 'all',
          conditions: [{ left: '{option.user.id}', operator: 'empty', right: '' }],
        }, 'No user given?'),
        node('own', 'action.send_message', 2, -1, {
          content: '',
          embeds: [{ embed: { title: 'Your avatar', imageUrl: '{user.avatarUrl}', color: '#0ea5e9' } }],
        }),
        node('other', 'action.send_message', 2, 1, {
          content: '',
          embeds: [{ embed: { title: "{option.user.username}'s avatar", imageUrl: '{option.user.avatarUrl}', color: '#0ea5e9' } }],
        }),
      ],
      edges: [edge('trigger', 'next', 'check'), edge('check', 'true', 'own'), edge('check', 'false', 'other')],
    },
  },
  {
    name: 'Keyword auto-responder',
    description: 'Waves back when someone says "hello" in chat — a template for any keyword-triggered reply.',
    tags: ['automation', 'chat', 'starter'],
    readme: `# Keyword auto-responder

Reacts and replies whenever a message contains a keyword.

## What it does
When a (non-bot) member sends a message containing **hello**, the bot reacts with 👋 and replies with a greeting.

## Setup
- Requires the **Message Content** privileged intent: enable it for your bot in the
  [Discord Developer Portal](https://discord.com/developers/applications) → *Bot* → *Privileged Gateway Intents*.
- Optionally restrict it to one channel in the **Message Sent** trigger.

## Customize
Change the keyword in the **If / Else** block. The comparison uses \`{message.content | lower}\`, so matching is case-insensitive —
keep your keyword lowercase.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.message_create', 0, 0, { ignoreBots: true, channel: '' }),
        node('check', 'condition.compare', 1, 0, {
          match: 'any',
          conditions: [{ left: '{message.content | lower}', operator: 'contains', right: 'hello' }],
        }, 'Contains "hello"?'),
        node('wave', 'action.react', 2, 0, { emoji: '👋' }),
        node('reply', 'action.send_message', 3, 0, { target: 'reply', content: 'Hey {user.mention}, welcome in! 👋' }),
      ],
      edges: [edge('trigger', 'next', 'check'), edge('check', 'true', 'wave'), edge('wave', 'next', 'reply')],
    },
  },
  {
    name: '/mute',
    description: 'Moderator command that times a member out for a chosen duration, with an audit-log reason.',
    tags: ['moderation'],
    readme: `# /mute

Temporarily timeout a member using Discord's native timeout feature.

## Usage
\`/mute member: @spammer duration: 30m reason: Spamming links\`

- **duration** accepts values like \`10m\`, \`1h\`, \`1h30m\`, \`2d\` (Discord's max is 28 days). Defaults to 10 minutes.
- **reason** is shown in the audit log.

## Permissions
The command is restricted to members with **Moderate Members**. The bot itself also needs **Moderate Members** and a role
above the target member.

## Error handling
If the timeout fails (missing permissions, target is an admin, …) the bot replies privately with the error message.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, {
          name: 'mute',
          description: 'Timeout a member',
          options: [
            opt('member', 'Member to timeout', 'user', true),
            opt('duration', 'How long, e.g. 10m, 1h, 1d', 'string', false),
            opt('reason', 'Reason (shown in the audit log)', 'string', false),
          ],
          defaultPermissions: ['ModerateMembers'],
        }),
        node('timeout', 'action.timeout_member', 1, 0, {
          user: '{option.member.id}',
          duration: '{option.duration | default:"10m"}',
          reason: '{option.reason | default:"No reason provided"} (by {user.username})',
        }),
        node('ok', 'action.send_message', 2, -1, {
          content: '',
          embeds: [
            {
              embed: {
                title: '🔇 Member muted',
                description: '{option.member.mention} was timed out for **{option.duration | default:"10m"}**.',
                color: '#f59e0b',
                fields: [{ name: 'Reason', value: '{option.reason | default:"No reason provided"}', inline: false }],
              },
            },
          ],
        }),
        node('fail', 'action.send_message', 2, 1, { content: "⚠️ Couldn't mute {option.member.mention}: {error.message}", ephemeral: true }),
      ],
      edges: [edge('trigger', 'next', 'timeout'), edge('timeout', 'next', 'ok'), edge('timeout', 'error', 'fail')],
    },
  },
  {
    name: '/cat-fact',
    description: 'Fetches a random cat fact from a public API — a minimal example of the HTTP Request block.',
    tags: ['fun', 'api', 'http'],
    readme: `# /cat-fact

Replies with a random cat fact from [catfact.ninja](https://catfact.ninja).

## How it works
1. **HTTP Request** calls \`GET https://catfact.ninja/fact\` and saves the response as \`response\`.
2. **Send Message** reads the parsed JSON with \`{var.response.data.fact}\`.
3. If the API is down, the request's **Error** output sends a private apology instead.

## Make it your own
Swap the URL for any JSON API — jokes, weather, game stats — and reference fields with \`{var.response.data.<field>}\`.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, { name: 'cat-fact', description: 'Get a random cat fact' }),
        node('fetch', 'action.http_request', 1, 0, { method: 'GET', url: 'https://catfact.ninja/fact', outputVar: 'response' }),
        node('reply', 'action.send_message', 2, -1, {
          content: '',
          embeds: [{ embed: { title: '🐱 Cat fact', description: '{var.response.data.fact}', color: '#f97316' } }],
        }),
        node('fail', 'action.send_message', 2, 1, { content: 'The cats are napping right now 😿 — try again in a bit.', ephemeral: true }),
      ],
      edges: [edge('trigger', 'next', 'fetch'), edge('fetch', 'next', 'reply'), edge('fetch', 'error', 'fail')],
    },
  },
  {
    name: '/verify',
    description: 'Self-service role command: members run /verify to receive a role (e.g. "Verified" or "Member").',
    tags: ['roles', 'onboarding'],
    readme: `# /verify

Lets members give themselves a role — perfect for a simple verification gate or opt-in pings.

## Setup
1. After installing, open the flow and pick the role to give in the **Add Role** block.
2. Make sure the bot has **Manage Roles** and that its highest role is *above* the role it hands out.

## What it does
\`/verify\` adds the role to the member who ran it and confirms privately. If something goes wrong (missing permission,
role too high) the member gets a private error message instead.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, { name: 'verify', description: 'Get verified and unlock the server' }),
        node('role', 'action.add_role', 1, 0, { user: '{user.id}', role: '', reason: 'Self-verified with /verify' }, 'Give role'),
        node('ok', 'action.send_message', 2, -1, { content: '✅ You are verified — welcome aboard, {user.mention}!', ephemeral: true }),
        node('fail', 'action.send_message', 2, 1, { content: "⚠️ I couldn't give you the role: {error.message}", ephemeral: true }),
      ],
      edges: [edge('trigger', 'next', 'role'), edge('role', 'next', 'ok'), edge('role', 'error', 'fail')],
    },
  },
  {
    name: '/set-status',
    description: "Admin command to change the bot's status and activity text from inside Discord.",
    tags: ['admin', 'utility'],
    readme: `# /set-status

Change what your bot is "Playing" without opening the dashboard.

## Usage
\`/set-status text: with 1,000 members\`

## Permissions
Restricted to members with **Manage Server**.

## Notes
The presence set here lasts until the bot restarts; the default presence comes from your bot's settings.`,
    graph: {
      nodes: [
        node('trigger', 'trigger.slash_command', 0, 0, {
          name: 'set-status',
          description: "Change the bot's activity",
          options: [opt('text', 'Activity text', 'string', true)],
          defaultPermissions: ['ManageGuild'],
        }),
        node('presence', 'action.set_presence', 1, 0, { status: 'online', activities: 'Playing', text: '{option.text}' }),
        node('reply', 'action.send_message', 2, 0, { content: '✨ Status updated to **Playing {option.text}**.', ephemeral: true }),
      ],
      edges: [edge('trigger', 'next', 'presence'), edge('presence', 'next', 'reply')],
    },
  },
];

export const SYSTEM_USER = { username: 'genius', email: 'system@genius.local' };

/** Seeds the marketplace once (tracked in `meta`), only if it's empty. */
export function seedMarketplace(db: DB): void {
  const done = db.prepare(`SELECT value FROM meta WHERE key = 'seeded_marketplace'`).get();
  if (done) return;
  const count = (db.prepare('SELECT COUNT(*) AS n FROM marketplace_items').get() as { n: number }).n;
  db.transaction(() => {
    if (count === 0) {
      const now = nowIso();
      let system = db.prepare('SELECT id FROM users WHERE is_system = 1 LIMIT 1').get() as { id: string } | undefined;
      if (!system) {
        const id = nanoid(16);
        db.prepare(
          'INSERT INTO users (id, email, username, password_hash, avatar_url, is_system, created_at, updated_at) VALUES (?, ?, ?, NULL, NULL, 1, ?, ?)',
        ).run(id, SYSTEM_USER.email, SYSTEM_USER.username, now, now);
        system = { id };
      }
      const insert = db.prepare(
        `INSERT INTO marketplace_items (id, author_id, name, description, readme, tags, kind, trigger_type, block_types, node_count, graph, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      // Stagger timestamps so "new" ordering matches the list order.
      const base = Date.now();
      SEED_LISTINGS.forEach((l, i) => {
        const meta = graphListingMeta(l.graph);
        const ts = new Date(base - i * 60_000).toISOString();
        insert.run(
          nanoid(16),
          system!.id,
          l.name,
          l.description,
          l.readme,
          JSON.stringify(normalizeTags(l.tags)),
          meta.kind,
          meta.triggerType,
          JSON.stringify(meta.blockTypes),
          meta.nodeCount,
          JSON.stringify(l.graph),
          ts,
          ts,
        );
      });
    }
    db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_marketplace', ?)`).run(nowIso());
  })();
}
