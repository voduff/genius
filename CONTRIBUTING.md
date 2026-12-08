# Contributing to Genius

Thanks for wanting to help. Bug reports, block ideas, design feedback, docs and code are all welcome.

## Getting set up

You need Node.js 22+.

```bash
git clone https://github.com/voduff/genius.git
cd genius
npm install
npm run dev        # API on :3001, web on :5173
```

Before opening a pull request:

```bash
npm run typecheck
npm test
npm run build
```

## Where things live

| Path | What |
|---|---|
| `packages/shared` | Contracts shared by everything: graph format, block catalog, REST types, worker protocol |
| `packages/runtime` | The flow engine and the bot worker process (discord.js) |
| `apps/server` | REST API, SQLite, hosting supervisor, marketplace |
| `apps/web` | The React app; the editor is in `src/features/editor` |

[ARCHITECTURE.md](ARCHITECTURE.md) explains the execution model and the template language.

## Adding a block

Blocks are the most useful thing to contribute, and they take two small pieces:

1. **Describe it** in `packages/shared/src/blocks/catalog/` — its type id, label, icon, fields and
   outputs. The editor builds the palette entry and the settings form from this; there is no UI to write.
2. **Implement it** in `packages/runtime/src/executors/` — an executor with the same type id.

Then run `npm test -w @genius/runtime`. The catalog tests fail if a block has no executor, an
unknown icon, or a broken field reference. Add a test for the behaviour when the block has logic of
its own.

Guidelines:

- Give anything that can fail an `error` output, so people can handle it in their flow.
- Use sensible defaults (`{user.id}`, `{channel.id}`) so a freshly dropped block usually just works.
- Keep type ids and field keys stable: saved flows and marketplace listings depend on them.

## Changing contracts

`packages/shared/src/{graph,api,ipc}.ts` are used by several parts at once. Additive changes (new
optional fields, new blocks) are fine. Renames and removals break saved data — please open an issue
first.

## UI changes

The interface is deliberately quiet: monochrome, with colour only where it carries meaning (status,
errors, Discord previews). Use the design tokens in `apps/web/src/index.css` instead of hard-coded
colours, check both themes, and include a screenshot in your pull request.

## Reporting bugs

Please include what you did, what you expected, what happened, and — for bot problems — the relevant
lines from the bot's **Logs** tab. **Never paste a bot token**; if one leaks, reset it in the
Discord Developer Portal straight away.

## Licence

Genius is released under [0BSD](LICENSE). By contributing you agree that your contribution is
released under the same terms.
