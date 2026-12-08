<div align="center">

<img src="apps/web/public/logo.svg" width="72" height="72" alt="Genius logo" />

# Genius

**Build Discord bots visually. Host them in one click. Share what you make.**

An open-source, self-hostable alternative to hosted bot builders:<br />
a block-based editor, a bot host with live logs, and a community marketplace — in one app.

[![CI](https://github.com/voduff/genius/actions/workflows/ci.yml/badge.svg)](https://github.com/voduff/genius/actions/workflows/ci.yml)
[![License: 0BSD](https://img.shields.io/badge/license-0BSD-blue.svg)](LICENSE)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Quick start](#quick-start) · [Features](#features) · [Blocks](#the-block-catalog) · [How it works](#how-it-works) · [Self-hosting](#self-hosting) · [Contributing](#contributing)

<br />

<img src="docs/screenshots/editor.png" alt="The Genius flow editor: a /warn command built from connected blocks, with the block list on the left and the Send Message settings and a live Discord embed preview on the right" />

</div>

<br />

> [!NOTE]
> **Status: alpha.** The editor, server, hosting supervisor and marketplace are covered by
> automated tests, and the flow engine is tested against simulated Discord objects. The blocks that
> change a real server (moderation, channels, roles and so on) have not yet been battle-tested
> against live guilds — expect rough edges, and please [report them](https://github.com/voduff/genius/issues).

## Features

**🧩 Visual builder**

- Drag blocks onto a canvas and connect them — no code.
- Slash commands (with options, subcommands and permissions), context menus, prefix commands and
  around 30 event triggers.
- Embed builder with a live Discord-style preview, a buttons & select-menu builder, modals.
- Type `{` anywhere to insert a variable — `{user.mention}`, `{option.amount}`,
  `{var.weather.temp | round:1}` — with autocomplete for everything earlier blocks produce.
- Inline validation, undo/redo, copy/paste, sticky notes, auto-layout, autosave.

**🚀 Built-in hosting**

- Every bot runs in its own isolated process. Start, stop and restart from the dashboard.
- Live status, stats (servers, ping, runs, memory) and a streaming log console.
- Edits **hot-reload** into the running bot — no restart, no downtime.
- Crashed bots restart automatically with backoff; bad tokens and missing intents are explained in
  plain language instead of looping.

**🗄️ Data and the outside world**

- A per-bot database with global / server / user / member / channel scopes — counters, lists,
  leaderboards, cooldowns — and a built-in data browser.
- HTTP request blocks for calling any API, with private-network (SSRF) protection.
- Text, math, time and list utilities; loops, branches, waits, error handling.

**🛒 Marketplace**

- Publish any command or event with a readme and tags.
- Browse, search, like, and install other people's flows into your bot in one click, then edit them
  freely.

**🎨 Thoughtful UI**

- Calm, monochrome interface with dark and light themes, a command palette (<kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd>),
  and layouts that work down to a phone.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/marketplace.png" alt="Marketplace browse page with search, tags and listing cards" /></td>
    <td width="50%"><img src="docs/screenshots/listing.png" alt="A marketplace listing with a read-only flow preview, readme and install button" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Marketplace</sub></td>
    <td align="center"><sub>A listing, with a live preview of its flow</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/commands.png" alt="A bot's Commands and Events page listing its flows with enable switches" /></td>
    <td width="50%"><img src="docs/screenshots/landing.png" alt="The Genius landing page" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Commands &amp; events for a bot</sub></td>
    <td align="center"><sub>Landing page</sub></td>
  </tr>
</table>

## Quick start

You need [Node.js 22+](https://nodejs.org).

```bash
git clone https://github.com/voduff/genius.git
cd genius
npm install
npm run dev
```

Open **http://localhost:5173** and create an account. Then:

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications),
   open its **Bot** tab and press **Reset Token**.
2. In Genius, create a bot and paste the token (it is encrypted at rest and never shown again).
3. Build a command — or install one from the marketplace — invite the bot to your server, and press **Start**.

If your flows read message content or react to members joining, also enable the matching
**Privileged Gateway Intents** on the Bot tab. Genius tells you which one is missing if you forget.

> [!TIP]
> Set a **development server ID** in the bot's settings while you build: slash commands register
> there instantly, instead of taking up to an hour to appear globally.

## The block catalog

188 blocks across 23 categories, all defined in one place and rendered generically by the editor.

| | Category | Blocks | Examples |
|---|---|---:|---|
| ⚡ | Triggers | 33 | Slash command, context menus, prefix command, message sent/edited/deleted, reactions, member joined/left, button clicked, modal submitted, voice joined, timed interval |
| 💬 | Messages | 13 | Send, reply, edit, delete, purge, pin, react, fetch, publish |
| 🖱️ | Interactions | 9 | Show modal, defer, follow up, wait for button, wait for reply |
| 👥 | Members · Moderation · Voice | 18 | Kick, ban, timeout, set nickname, DM, move / mute / disconnect |
| 🛡️ | Roles | 9 | Add, remove, toggle, create, edit, list |
| #️⃣ | Channels · Threads | 15 | Create, edit, lock, slowmode, permissions, threads and forum posts |
| 🏠 | Server · Invites · Events · Emojis · Webhooks · Bot | 24 | Audit log, invites, scheduled events, emojis, webhooks, presence |
| 🔀 | Conditions · Logic | 19 | If / else, has role, has permission, chance, cooldown, switch, loops, wait, run another flow |
| 📦 | Variables · Database | 20 | Set, increment, lists, JSON, get / save data, leaderboards |
| 🌐 | Web requests | 1 | HTTP request with headers, auth, JSON / form bodies |
| 🔤 | Text · Math · Time | 27 | Replace, regex, split, random choice, calculate, format date |

### Templates

Any text field accepts `{expressions}`:

```text
Welcome {user.mention} — you are member #{guild.memberCount}!
{var.response.data.items.0.title | upper}
{option.reason | default:"No reason given"}
```

Values flow through the run context (`user`, `member`, `guild`, `channel`, `message`, `option`,
`var`, `loop`, `error`, …) and can be piped through 57 filters. The full reference lives behind the
**?** button in the editor.

## How it works

```mermaid
flowchart LR
    subgraph Browser
        W["Web app<br/>React · Tailwind · React Flow"]
    end
    subgraph Server["Genius server"]
        A["REST API + SSE<br/>Fastify"]
        S["Hosting supervisor"]
        D[("SQLite")]
    end
    subgraph Workers["One process per bot"]
        B1["Bot worker<br/>discord.js + flow engine"]
        B2["Bot worker"]
    end
    W -- "flows, bots, marketplace" --> A
    A --- D
    A --> S
    S -- "start · update · stop" --> B1
    S --> B2
    B1 -- "status · logs · stats" --> S
    B1 <--> DC(["Discord"])
    B2 <--> DC
    B1 --- D
```

A **flow** is one trigger plus the blocks connected to it. The editor saves it as a small JSON
graph. When a bot is running, the supervisor hands its flows to that bot's worker process, which
registers the slash commands with Discord and interprets the graph whenever a trigger fires.

```
packages/shared    Contracts: graph format, block catalog, REST types, worker protocol
packages/runtime   Flow engine on discord.js — one worker process per hosted bot
apps/server        Fastify API, SQLite, hosting supervisor, marketplace
apps/web           React 19 + Tailwind v4 + React Flow editor
```

Everything is TypeScript, and the block catalog in `packages/shared` is the single source of truth:
the editor builds its palette and settings forms from it, and the runtime has one executor per
block. More detail in [ARCHITECTURE.md](ARCHITECTURE.md).

## Self-hosting

### Docker

```bash
docker compose up --build
```

Genius is then on **http://localhost:3001**, with its data in a volume.

### Node

```bash
npm install
npm run build      # builds the web app
npm start          # serves the API and the web app on :3001
```

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `HOST` | `0.0.0.0` in production | Interface to listen on |
| `GENIUS_DATA_DIR` | `./data` | SQLite database and the generated secret key |
| `GENIUS_SECRET` | generated on first run | Signs sessions and encrypts bot tokens — **back this up** |
| `GENIUS_COOKIE_SECURE` | on in production | Set to `0` to serve over plain HTTP on a trusted network |
| `GENIUS_ALLOW_PRIVATE_HTTP` | off | Let HTTP blocks reach private and loopback addresses |
| `GENIUS_AUTH_RATE_LIMIT` | `20` | Login / signup attempts per minute per IP |

Put Genius behind HTTPS (a reverse proxy such as Caddy or nginx) if it is reachable from the
internet.

### Security at a glance

- Bot tokens are encrypted with AES-256-GCM and never sent back to the browser.
- Passwords are hashed with bcrypt; sessions are httpOnly cookies.
- Each bot runs in a separate process and never sees the server's secret key.
- HTTP blocks refuse loopback, private, link-local and cloud-metadata addresses by default.
- Flows are interpreted, not compiled to code: there is no user-supplied JavaScript to sandbox.

Found a vulnerability? Please see [SECURITY.md](SECURITY.md).

## Development

```bash
npm run dev         # API on :3001 + web on :5173, both with reload
npm run typecheck   # all four workspaces
npm test            # 101 tests: flow engine, catalog integrity, API, supervisor
npm run build       # production build of the web app
```

Adding a block takes two steps: describe it in `packages/shared/src/blocks/catalog/` and add its
executor in `packages/runtime/src/executors/`. The editor picks it up automatically, and a test
fails if either half is missing. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Roadmap

- [ ] Verify every Discord action block against a live test server
- [ ] Flow test-runner: simulate a command in the editor without touching Discord
- [ ] Sign in with Discord
- [ ] Autocomplete for slash-command options
- [ ] Voice playback blocks
- [ ] Marketplace bundles (several flows published as one pack)
- [ ] Resource limits per bot for multi-tenant hosting

Ideas and pull requests are welcome.

## Contributing

Bug reports, block ideas, design feedback and code are all welcome — start with
[CONTRIBUTING.md](CONTRIBUTING.md). Please be kind: see the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[0BSD](LICENSE) — do anything you like with it. No attribution required, no strings attached.

## Acknowledgements

Genius stands on [discord.js](https://discord.js.org), [React Flow](https://reactflow.dev),
[Fastify](https://fastify.dev), [Tailwind CSS](https://tailwindcss.com),
[Radix UI](https://www.radix-ui.com), [Lucide](https://lucide.dev) and
[better-sqlite3](https://github.com/WiseLibs/better-sqlite3).

<sub>Genius is an independent project and is not affiliated with, endorsed by, or sponsored by Discord Inc.</sub>
