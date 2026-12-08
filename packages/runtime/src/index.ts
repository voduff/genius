import { fileURLToPath } from 'node:url';

/** Absolute path of the worker entry; the server forks it with execArgv ['--import', 'tsx']. */
export const WORKER_ENTRY = fileURLToPath(new URL('./worker.ts', import.meta.url));

/* In-process engine (used by tests; also usable for "test run" features). */
export { BotRuntime, FatalStartError, tokenUserId, type BotRuntimeHooks } from './bot';
export { Run, executeFlow } from './engine/run';
export { renderTemplate, renderText, renderDeep, evaluateExpression, lookup, FILTERS } from './engine/template';
export { InteractionResponder } from './engine/respond';
export { DEFAULT_LIMITS, type EngineServices, type RunInput, type RunResult, type RunLimits, type CollectorHub, type DiscordRefs, type ExecContext, type Executor } from './engine/types';
export { EXECUTORS } from './executors';
export { compareValues } from './executors/logic';
export { KvStore } from './services/kv';
export { safeRequest, isPrivateAddress, HttpBlockedError } from './services/http';
export { evaluateMath } from './services/math';
export { buildCommands, commandsHash } from './services/commands';
export { requiredIntentNames } from './services/intents';
export { RateLimitedLogger } from './services/logger';
export * from './engine/serialize';
