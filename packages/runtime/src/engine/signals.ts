/** Control-flow signals and error wrappers used by the interpreter. */

/** Base for signals that are NOT errors (never caught by `error` handles). */
export class FlowSignal {
  constructor(readonly kind: 'stop' | 'break') {}
}
export const STOP = new FlowSignal('stop');
export const BREAK = new FlowSignal('break');

/** Run limit exceeded / run cancelled: uncatchable, ends the run. */
export class LimitError extends Error {
  readonly code = 'LIMIT';
}

/** A block failed (and had no connected `error` handle). */
export class NodeFailure extends Error {
  constructor(
    message: string,
    readonly nodeId: string,
    readonly label: string,
    readonly code: string | number | undefined,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** A failure that happened inside a sub-branch (loop body / try). Passes through the parent block's own error handle. */
export class BranchFailure extends Error {
  constructor(readonly failure: NodeFailure) {
    super(failure.message);
  }
}

const DISCORD_HINTS: Record<number, string> = {
  10003: 'Unknown channel',
  10004: 'Unknown server',
  10007: 'Unknown member (the user is not in this server)',
  10008: 'Unknown message (deleted or wrong channel)',
  10011: 'Unknown role',
  10013: 'Unknown user',
  10014: 'Unknown emoji',
  10062: 'Unknown interaction (it expired — respond within 3 s or defer)',
  30005: 'Maximum number of roles reached',
  30007: 'Maximum number of webhooks reached',
  30013: 'Maximum number of channels reached',
  40060: 'Interaction has already been acknowledged',
  50001: "Missing Access — the bot can't see that channel/server",
  50007: 'Cannot send messages to this user (DMs closed or no shared server)',
  50013: "Missing Permissions — give the bot the required permission and move its role above the target's highest role",
  50034: 'Messages older than 14 days cannot be bulk deleted',
  50035: 'Invalid form body',
  160002: 'Cannot reply without permission to read message history',
};

export interface NormalizedError {
  message: string;
  code: string | number | undefined;
  status?: number;
}

export function normalizeError(e: unknown): NormalizedError {
  if (e instanceof Error) {
    const anyE = e as Error & { code?: string | number; status?: number; rawError?: { message?: string; errors?: unknown } };
    const code = anyE.code;
    let message = e.message || String(e);
    if (typeof code === 'number' && DISCORD_HINTS[code]) {
      message = DISCORD_HINTS[code] + (code === 50035 ? `: ${e.message}` : '');
    }
    return { message, code, status: typeof anyE.status === 'number' ? anyE.status : undefined };
  }
  if (typeof e === 'string') return { message: e, code: undefined };
  try {
    return { message: JSON.stringify(e), code: undefined };
  } catch {
    return { message: String(e), code: undefined };
  }
}
