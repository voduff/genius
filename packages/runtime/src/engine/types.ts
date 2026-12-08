/* eslint-disable @typescript-eslint/no-explicit-any */
import type { BlockDef, FlowGraph, FlowNode, RuntimeFlow } from '@genius/shared';
import type { KvStore } from '../services/kv';
import type { LogFn } from '../services/logger';
import type { AutoDeferOptions } from './respond';
import type { Run } from './run';

export interface RunLimits {
  /** Max node executions per run (including nested branches / sub-flows). */
  maxSteps: number;
  /** Max iterations of a single loop block. */
  maxLoopIterations: number;
  /** Max duration of one Wait block / collector timeout (seconds). */
  maxWaitSeconds: number;
  /** Hard deadline for a whole run (ms). */
  runTimeoutMs: number;
  /** Default / max timeout for HTTP blocks (ms). */
  httpDefaultTimeoutMs: number;
  httpMaxTimeoutMs: number;
  /** Max HTTP response size (bytes). */
  httpMaxBytes: number;
  /** Max nested "Run Another Flow" depth. */
  maxFlowDepth: number;
}

export const DEFAULT_LIMITS: RunLimits = {
  maxSteps: 5000,
  maxLoopIterations: 1000,
  maxWaitSeconds: 15 * 60,
  runTimeoutMs: 20 * 60 * 1000,
  httpDefaultTimeoutMs: 10_000,
  httpMaxTimeoutMs: 30_000,
  httpMaxBytes: 1024 * 1024,
  maxFlowDepth: 8,
};

/** In-flow collectors (implemented by BotRuntime; tests may fake them). */
export interface CollectorHub {
  waitForComponent(opts: { messageId: string; customIds: string[]; userId: string; timeoutMs: number; signal: AbortSignal }): Promise<any | null>;
  waitForModal(opts: { customId: string; userId: string; timeoutMs: number; signal: AbortSignal }): Promise<any | null>;
  waitForMessage(opts: { channelId: string; userId: string; contains: string; timeoutMs: number; signal: AbortSignal }): Promise<any | null>;
}

/** Services shared by all runs of a bot. Everything Discord-related is optional so the engine runs in tests. */
export interface EngineServices {
  botId: string;
  log: LogFn;
  limits: RunLimits;
  kv: KvStore | null;
  allowPrivateHttp: boolean;
  /** discord.js Client (or a fake). */
  client: any | null;
  collectors: CollectorHub | null;
  /** Look up another flow by id or name (for logic.run_flow). */
  resolveFlow: ((ref: string) => RuntimeFlow | undefined) | null;
  /** Aborted when the bot stops; cancels waits/collectors of every run. */
  signal?: AbortSignal;
}

/** Live discord.js objects of the run (raw, for executors). Template data lives in Run.scope. */
export interface DiscordRefs {
  guild?: any;
  channel?: any;
  message?: any;
  user?: any;
  member?: any;
  interaction?: any;
}

export interface RunInput {
  flowId: string;
  flowName?: string;
  graph: FlowGraph;
  /** Initial template roots (user, member, guild, channel, message, interaction, option, modal, event, var). */
  scope?: Record<string, unknown>;
  discord?: DiscordRefs;
  /** Auto-defer the interaction if nothing responded within ~2.2 s. */
  autoDefer?: AutoDeferOptions | false;
  /** Start after this node (default: the trigger). */
  startNodeId?: string;
}

export interface RunResult {
  ok: boolean;
  /** Ended by a Stop Flow block. */
  stopped: boolean;
  error?: { message: string; nodeId?: string; label?: string };
  steps: number;
  vars: Record<string, unknown>;
}

export interface ExecContext {
  run: Run;
  node: FlowNode;
  def: BlockDef;
  /** Field value with the catalog default applied, NOT rendered. */
  raw(key: string): unknown;
  /** Rendered value (whole-string expressions keep their type). Lists/objects are rendered deeply. */
  value(key: string): unknown;
  str(key: string): string;
  /** Rendered number; `fallback` when empty/NaN. */
  num(key: string, fallback?: number): number;
  /** Optional number: undefined when empty. */
  optNum(key: string): number | undefined;
  int(key: string, fallback?: number): number;
  bool(key: string): boolean;
  /** Seconds, or null when empty. Throws on invalid input. */
  duration(key: string): number | null;
  /** Snowflake extracted from an ID/mention/link/object; '' when empty. */
  id(key: string): string;
  /** Rendered list (each item rendered deeply). */
  list<T = Record<string, unknown>>(key: string): T[];
  render(value: unknown): unknown;
  renderText(value: unknown): string;
  /** Name of a variable field (default key 'outputVar'). */
  varName(key?: string): string;
  setVar(name: string, value: unknown): void;
  /** Store into the variable named by field `key` if set. */
  output(value: unknown, key?: string): void;
  /** Run the sub-branch connected to `handle` and wait for it. */
  branch(handle: string): Promise<void>;
  hasBranch(handle: string): boolean;
}

/** Return a handle id ('next' by default). */
export type ExecResult = string | void | undefined;
export type Executor = (ctx: ExecContext) => Promise<ExecResult> | ExecResult;
