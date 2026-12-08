# Genius — architecture

Visual Discord bot builder + bot hosting + command marketplace.

```
packages/shared   @genius/shared   Types & contracts: graph format, block catalog, REST DTOs, worker IPC
packages/runtime  @genius/runtime  Flow interpreter on discord.js; one worker process per hosted bot
apps/server       @genius/server   Fastify REST API + SQLite + hosting supervisor (forks runtime workers)
apps/web          @genius/web      React 19 + Tailwind v4 + React Flow editor (Vite, proxies /api → :3001)
```

Everything is TypeScript run directly from source (no build step for packages): the server and
workers run under `tsx`, the web app imports `@genius/shared` source through Vite.

## Contracts (read these first)

| File | What |
| --- | --- |
| `packages/shared/src/graph.ts` | `FlowGraph` — nodes, execution edges, notes |
| `packages/shared/src/blocks/types.ts` | `BlockDef` / `FieldDef` schema, structured field values (embed, components) |
| `packages/shared/src/blocks/index.ts` | `BLOCKS`, `getBlock()`, `CATEGORIES`, `GLOBAL_VARIABLES` |
| `packages/shared/src/api.ts` | Every REST route + request/response DTOs |
| `packages/shared/src/ipc.ts` | Supervisor ⇄ worker messages, `BotRuntimeConfig`, `KV_SCHEMA_SQL` |
| `apps/web/src/lib/api.ts` | Typed fetch client + react-query key factory (`qk`) |

Changing a contract affects other parts. Additive changes (new optional fields, new blocks) are fine;
renames/removals are not.

## Execution model

- A **flow** = one trigger node + action/condition/logic nodes connected by execution edges.
  Commands (slash / context menu) and events (message sent, member joined, button clicked, …) are both flows.
- Edges go from an output handle (`next`, `true`/`false`, `error`, `each`/`done`, …) to the next node.
  Several edges from one handle run in sequence. A node's `error` output, when connected, catches its failure;
  otherwise an error ends the run and is logged.
- Data moves through the **run context**, accessed with templates. Blocks that produce something write it
  to a variable named by a `variable` field (conventionally `outputVar`).

## Template language

Any templatable string field may contain `{…}` expressions, rendered by the runtime.

- `{path.to.value}` — dotted path into the context; numeric segments index arrays (`{var.items.0.name}`).
- `{path | filter | filter:arg}` — optional filters (list exported as `TEMPLATE_FILTERS` from shared),
  e.g. `upper`, `lower`, `length`, `json`, `round:2`, `default:"none"`, `join:", "`.
- If the *entire* string is one expression, the raw value is returned (object/number/array preserved);
  otherwise values are stringified into the text. Unresolved paths render as empty string.
- `\{` escapes a literal brace.

Context roots:

| Root | Contents |
| --- | --- |
| `user` | Acting user: `id, username, displayName, mention, avatarUrl, bot, createdAt` |
| `member` | Acting guild member: `id, nickname, displayName, roles (ids), joinedAt, permissions, mention` |
| `guild` (alias `server`) | `id, name, memberCount, ownerId, iconUrl` |
| `channel` | `id, name, type, mention, topic, parentId` |
| `message` | Triggering/target message: `id, content, url, authorId, attachments, mentions` |
| `interaction` | `id, customId, values, commandName, locale` |
| `option` | Slash-command options by name (`{option.amount}`); user/channel/role options resolve to objects |
| `modal` | Submitted modal fields by custom id |
| `var` | Variables set in this run (`{var.response.data.title}`) |
| `event` | Trigger-specific extras (e.g. `event.oldMessage`, `event.oldMember`, `event.reaction.emoji`) |
| `loop` | Inside loops: `index`, `item`, `count` |
| `error` | On an `error` branch: `message`, `code`, `nodeId` |
| `bot`, `time` | See `GLOBAL_VARIABLES` |

## Hosting

`apps/server` keeps one child process per running bot: `fork(WORKER_ENTRY, { execArgv: ['--import', 'tsx'] })`
where `WORKER_ENTRY` is exported by `@genius/runtime`. It sends `start` with a `BotRuntimeConfig`, streams
`log`/`status`/`stats` messages to SQLite + SSE subscribers, sends `update` when flows change (hot reload),
and restarts crashed workers with backoff when `autoRestart` is on. Bots with `autoStart` boot with the server.

Bot databases: the worker opens the same SQLite file (WAL) and reads/writes the `bot_kv` table directly.

## Security notes

- Bot tokens are encrypted at rest (AES-256-GCM, key from `GENIUS_SECRET` or generated into `data/secret.key`)
  and never returned by the API.
- Sessions: JWT in an httpOnly, SameSite=Lax cookie. Passwords: bcrypt.
- HTTP request blocks refuse loopback/private/link-local targets unless `GENIUS_ALLOW_PRIVATE_HTTP=1`.
- Runtime limits per run: max steps, max loop iterations, max wait duration, HTTP timeout and response size.

## Running

```bash
npm install
npm run dev        # server :3001 + web :5173
```

Data lives in `./data` (SQLite `genius.db`, secret key).

## UI direction

Monochrome, dense but calm, Vercel/Linear-like. Tokens in `apps/web/src/index.css` (`bg`, `surface`,
`surface-2/3`, `border`, `fg`, `muted`, `subtle`, `accent`, plus `success`/`danger`/`warning`/`info` used
only for meaning). Fonts: Geist / Geist Mono. Icons: lucide-react. Primitives in `apps/web/src/components/ui`.
