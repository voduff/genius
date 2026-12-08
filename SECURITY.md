# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report them privately through GitHub: on the repository's **Security** tab, choose
**Report a vulnerability**. Include what you found, how to reproduce it, and the impact you expect.

You should get a first response within a week. Once a fix is available it will be released and the
report credited to you, unless you prefer otherwise.

## Scope

Things we especially want to hear about:

- Reading or decrypting another user's bot token
- Reaching another user's bots, flows, data or logs
- Escaping the HTTP block's private-network protection
- A flow that can run arbitrary code on the host, or break out of its bot's process
- Session or authentication bypasses

## If a bot token leaks

Reset it immediately in the [Discord Developer Portal](https://discord.com/developers/applications)
(Bot → Reset Token) and paste the new one into the bot's settings in Genius.
