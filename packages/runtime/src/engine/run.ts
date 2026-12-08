/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from 'node:crypto';
import { getBlock, parseDuration, type BlockDef, type FieldDef, type FlowEdge, type FlowGraph, type FlowNode, type RuntimeFlow } from '@genius/shared';
import { EXECUTORS } from '../executors';
import { formatDate } from './dates';
import { InteractionResponder, type AutoDeferOptions } from './respond';
import { serializeInteraction } from './serialize';
import { BranchFailure, FlowSignal, LimitError, NodeFailure, STOP, normalizeError } from './signals';
import { renderDeep, renderTemplate } from './template';
import type { DiscordRefs, EngineServices, ExecContext, RunInput, RunResult } from './types';
import { isEmptyValue, stringify, toBool, toId, toList, toNumber } from './values';

const TEMPLATABLE_DEFAULT = new Set(['text', 'textarea', 'code', 'number', 'duration', 'color', 'emoji', 'channel', 'role', 'user', 'guild', 'message', 'list', 'keyvalue', 'embed', 'components']);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function timeRoot() {
  const d = new Date();
  return {
    now: d.toISOString(),
    unix: Math.floor(d.getTime() / 1000),
    ms: d.getTime(),
    date: formatDate(d, 'YYYY-MM-DD'),
    time: formatDate(d, 'HH:mm'),
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: WEEKDAYS[d.getUTCDay()],
    hour: d.getUTCHours(),
  };
}

function botRoot(client: any) {
  const u = client?.user;
  if (!u) return { id: '', username: '', mention: '', avatarUrl: null, guildCount: 0, ping: null };
  return {
    id: u.id,
    username: u.username,
    mention: `<@${u.id}>`,
    avatarUrl: typeof u.displayAvatarURL === 'function' ? u.displayAvatarURL() : null,
    guildCount: client.guilds?.cache?.size ?? 0,
    ping: typeof client.ws?.ping === 'number' && client.ws.ping >= 0 ? client.ws.ping : null,
  };
}

interface GraphIndex {
  nodes: Map<string, FlowNode>;
  out: Map<string, FlowEdge[]>;
  trigger: FlowNode | undefined;
}

function indexGraph(graph: FlowGraph): GraphIndex {
  const nodes = new Map<string, FlowNode>();
  for (const n of graph.nodes ?? []) nodes.set(n.id, n);
  const out = new Map<string, FlowEdge[]>();
  for (const e of graph.edges ?? []) {
    const k = `${e.source}\u0000${e.sourceHandle}`;
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(e);
  }
  const trigger = (graph.nodes ?? []).find((n) => getBlock(n.type)?.kind === 'trigger');
  return { nodes, out, trigger };
}

/** One execution of a flow graph. */
export class Run {
  readonly id = randomUUID().slice(0, 8);
  readonly flowId: string;
  readonly flowName: string;
  readonly scope: Record<string, unknown>;
  discord: DiscordRefs;
  /** Responder of the current interaction (null when the trigger is not an interaction). */
  responder: InteractionResponder | null = null;
  readonly responders: InteractionResponder[] = [];
  private readonly index: GraphIndex;
  private readonly root: Run;
  private stepCount = 0;
  readonly depth: number;
  readonly deadline: number;
  readonly controller: AbortController;
  /** Cleanup callbacks (timers etc.) run when the root run ends. */
  readonly cleanups: (() => void)[] = [];
  private loopDepth = 0;

  constructor(
    readonly services: EngineServices,
    readonly input: RunInput,
    parent?: Run,
    sharedScope?: Record<string, unknown>,
  ) {
    this.flowId = input.flowId;
    this.flowName = input.flowName ?? input.flowId;
    this.index = indexGraph(input.graph);
    this.root = parent ? parent.root : this;
    this.depth = parent ? parent.depth + 1 : 0;
    this.deadline = parent ? parent.deadline : Date.now() + services.limits.runTimeoutMs;
    this.controller = parent ? parent.controller : new AbortController();
    if (!parent && services.signal) {
      if (services.signal.aborted) this.controller.abort();
      else services.signal.addEventListener('abort', () => this.controller.abort(), { once: true });
    }
    this.discord = parent ? parent.discord : { ...(input.discord ?? {}) };
    if (sharedScope) this.scope = sharedScope;
    else {
      const s: Record<string, unknown> = {
        user: {},
        member: {},
        guild: {},
        channel: {},
        message: {},
        interaction: {},
        option: {},
        modal: {},
        event: {},
        loop: {},
        error: {},
        ...(input.scope ?? {}),
      };
      s.var = { ...((input.scope?.var as Record<string, unknown>) ?? {}) };
      Object.defineProperty(s, 'time', { get: timeRoot, enumerable: true, configurable: true });
      Object.defineProperty(s, 'bot', { get: () => botRoot(services.client), enumerable: true, configurable: true });
      this.scope = s;
    }
    if (parent) {
      this.responder = parent.responder;
    } else if (this.discord.interaction) {
      this.setInteraction(this.discord.interaction, input.autoDefer || undefined);
    }
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get vars(): Record<string, unknown> {
    return this.scope.var as Record<string, unknown>;
  }

  get steps(): number {
    return this.root.stepCount;
  }

  /** Make `ix` the current interaction (e.g. after a collector caught a click or a modal submit). */
  setInteraction(ix: any, autoDefer?: AutoDeferOptions): InteractionResponder {
    const responder = new InteractionResponder(ix);
    this.discord.interaction = ix;
    this.responder = responder;
    this.root.responders.push(responder);
    if (this !== this.root) this.root.responder = responder;
    if (autoDefer) responder.startAutoDefer(autoDefer);
    this.scope.interaction = serializeInteraction(ix);
    return responder;
  }

  log(level: 'debug' | 'info' | 'warn' | 'error', message: string, nodeId?: string) {
    this.services.log(level, message, { flowId: this.flowId, nodeId });
  }

  private tick(nodeId: string) {
    const root = this.root;
    root.stepCount++;
    if (root.stepCount > this.services.limits.maxSteps) throw new LimitError(`Run stopped: more than ${this.services.limits.maxSteps} blocks executed (infinite loop?)`);
    if (Date.now() > this.deadline) throw new LimitError(`Run stopped: exceeded the maximum run time of ${Math.round(this.services.limits.runTimeoutMs / 60000)} minutes`);
    if (this.signal.aborted) throw new LimitError('Run cancelled (bot stopping)');
    void nodeId;
  }

  hasEdges(nodeId: string, handle: string): boolean {
    return (this.index.out.get(`${nodeId}\u0000${handle}`)?.length ?? 0) > 0;
  }

  async runEdges(nodeId: string, handle: string): Promise<void> {
    const edges = this.index.out.get(`${nodeId}\u0000${handle}`);
    if (!edges) return;
    for (const e of edges) await this.runNode(e.target);
  }

  async runNode(nodeId: string): Promise<void> {
    const node = this.index.nodes.get(nodeId);
    if (!node) return;
    this.tick(nodeId);
    const def = getBlock(node.type);
    if (!def) throw new NodeFailure(`Unknown block type "${node.type}"`, node.id, node.type, 'UNKNOWN_BLOCK');
    if (node.disabled || def.kind === 'trigger') {
      if (def.outputs.some((o) => o.id === 'next') || def.kind === 'trigger') await this.runEdges(node.id, 'next');
      return;
    }
    const exec = EXECUTORS[node.type];
    const label = node.label || def.label;
    if (!exec) throw new NodeFailure(`No executor for block "${def.label}"`, node.id, label, 'NO_EXECUTOR');
    let handle: string;
    try {
      handle = (await exec(this.context(node, def))) || 'next';
    } catch (e) {
      if (e instanceof FlowSignal || e instanceof LimitError || e instanceof BranchFailure) throw e;
      if (e instanceof NodeFailure) throw e; // from a nested run (sub-flow) – already attributed
      const err = normalizeError(e);
      if (this.signal.aborted) throw new LimitError('Run cancelled (bot stopping)');
      if (this.hasEdges(node.id, 'error')) {
        this.scope.error = { message: err.message, code: err.code ?? '', status: err.status ?? null, nodeId: node.id, block: label };
        await this.runEdges(node.id, 'error');
        return;
      }
      throw new NodeFailure(err.message, node.id, label, err.code, err.status);
    }
    await this.runEdges(node.id, handle);
  }

  /** Run a handle's sub-branch; failures inside become BranchFailure so they skip this block's own error handle. */
  async runBranch(nodeId: string, handle: string): Promise<void> {
    try {
      await this.runEdges(nodeId, handle);
    } catch (e) {
      if (e instanceof NodeFailure) throw new BranchFailure(e);
      throw e;
    }
  }

  enterLoop() {
    this.loopDepth++;
  }
  exitLoop() {
    this.loopDepth--;
  }
  get inLoop(): boolean {
    return this.loopDepth > 0;
  }

  /** Execute another flow inline (logic.run_flow). */
  async runSubFlow(flow: RuntimeFlow, shareVariables: boolean): Promise<void> {
    if (this.depth + 1 > this.services.limits.maxFlowDepth) throw new Error(`Too many nested "Run Another Flow" calls (max ${this.services.limits.maxFlowDepth})`);
    const scope = shareVariables ? this.scope : cloneScope(this.scope);
    const child = new Run(this.services, { flowId: flow.id, flowName: flow.name, graph: flow.graph }, this, scope);
    const trigger = child.index.trigger;
    if (!trigger) throw new Error(`Flow "${flow.name}" has no trigger block to start from`);
    try {
      await child.runEdges(trigger.id, 'next');
    } catch (e) {
      if (e instanceof FlowSignal) return; // Stop / Exit Loop inside the sub-flow end only the sub-flow
      if (e instanceof BranchFailure) throw e.failure;
      throw e;
    }
  }

  /** Run the whole flow from its trigger (or input.startNodeId). Never throws. */
  async execute(): Promise<RunResult> {
    const start = this.input.startNodeId ?? this.index.trigger?.id;
    const result: RunResult = { ok: true, stopped: false, steps: 0, vars: this.vars };
    try {
      if (!start) throw new LimitError('Flow has no trigger block');
      await this.runEdges(start, 'next');
    } catch (e) {
      if (e instanceof FlowSignal) {
        result.stopped = e === STOP;
      } else {
        const failure = e instanceof BranchFailure ? e.failure : e;
        result.ok = false;
        if (failure instanceof NodeFailure) result.error = { message: failure.message, nodeId: failure.nodeId, label: failure.label };
        else result.error = { message: normalizeError(failure).message };
      }
    } finally {
      for (const fn of this.cleanups.splice(0)) {
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
      for (const r of this.responders) {
        const warning = await r.finalize().catch(() => null);
        if (warning && result.ok) this.log('warn', warning);
      }
    }
    result.steps = this.stepCount;
    return result;
  }

  /* ───────────── executor context ───────────── */

  private context(node: FlowNode, def: BlockDef): ExecContext {
    const run = this;
    const data = (node.data ?? {}) as Record<string, unknown>;
    const fieldOf = (key: string): FieldDef | undefined => def.fields.find((f) => f.key === key);
    const raw = (key: string) => {
      const v = data[key];
      if (v !== undefined) return v;
      const f = fieldOf(key);
      return f?.default !== undefined ? JSON.parse(JSON.stringify(f.default)) : undefined;
    };
    const value = (key: string) => {
      const v = raw(key);
      const f = fieldOf(key);
      const templatable = f ? (f.templatable ?? TEMPLATABLE_DEFAULT.has(f.type)) : true;
      if (!templatable) return v;
      return typeof v === 'string' ? renderTemplate(v, run.scope) : renderDeep(v, run.scope);
    };
    const ctx: ExecContext = {
      run,
      node,
      def,
      raw,
      value,
      str: (key) => stringify(value(key)),
      num: (key, fallback = 0) => toNumber(value(key), fallback),
      optNum: (key) => {
        const v = value(key);
        if (isEmptyValue(v)) return undefined;
        const n = toNumber(v);
        return Number.isNaN(n) ? undefined : n;
      },
      int: (key, fallback = 0) => Math.trunc(toNumber(value(key), fallback)),
      bool: (key) => toBool(value(key)),
      duration: (key) => {
        const v = value(key);
        if (isEmptyValue(v)) return null;
        const d = parseDuration(typeof v === 'number' ? v : stringify(v));
        if (d === null) throw new Error(`Invalid duration "${stringify(v)}" (use e.g. 30s, 10m, 1h30m)`);
        return d;
      },
      id: (key) => toId(value(key)),
      list: <T>(key: string) => toList(value(key)) as T[],
      render: (v) => (typeof v === 'string' ? renderTemplate(v, run.scope) : renderDeep(v, run.scope)),
      renderText: (v) => stringify(typeof v === 'string' ? renderTemplate(v, run.scope) : v),
      varName: (key = 'outputVar') => {
        const v = raw(key);
        return typeof v === 'string' ? v.trim() : '';
      },
      setVar: (name, v) => {
        if (!name) return;
        if (name === '__proto__' || name === 'constructor' || name === 'prototype') throw new Error(`Invalid variable name "${name}"`);
        run.vars[name] = v;
      },
      output: (v, key = 'outputVar') => {
        const name = ctx.varName(key);
        if (name) ctx.setVar(name, v);
      },
      branch: (handle) => run.runBranch(node.id, handle),
      hasBranch: (handle) => run.hasEdges(node.id, handle),
    };
    return ctx;
  }
}

function cloneScope(scope: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(scope)) {
    const d = Object.getOwnPropertyDescriptor(scope, k);
    if (d?.get) Object.defineProperty(out, k, d);
    else out[k] = scope[k];
  }
  out.var = JSON.parse(JSON.stringify(scope.var ?? {}));
  return out;
}

/** Execute a flow graph once. Never throws; errors are returned (and logged by the caller). */
export function executeFlow(services: EngineServices, input: RunInput): Promise<RunResult> {
  return new Run(services, input).execute();
}
