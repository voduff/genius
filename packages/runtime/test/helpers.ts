/* eslint-disable @typescript-eslint/no-explicit-any */
import type { FlowEdge, FlowGraph, FlowNode, LogEntry } from '@genius/shared';
import { Run } from '../src/engine/run';
import { DEFAULT_LIMITS, type EngineServices, type RunInput, type RunResult } from '../src/engine/types';

export type TestServices = EngineServices & { logs: LogEntry[] };

export function makeServices(over: Partial<EngineServices> = {}): TestServices {
  const logs: LogEntry[] = [];
  return {
    botId: 'bot1',
    log: (level, message, meta) => logs.push({ ts: Date.now(), level, message, ...meta }),
    limits: { ...DEFAULT_LIMITS },
    kv: null,
    allowPrivateHttp: false,
    client: null,
    collectors: null,
    resolveFlow: null,
    ...over,
    logs,
  } as TestServices;
}

type NodeSpec = [id: string, type: string, data?: Record<string, unknown>, extra?: Partial<FlowNode>];
type EdgeSpec = [source: string, handle: string, target: string];

/** Build a graph; a `trigger.message_create` node "t" is added unless a trigger is given. */
export function graph(nodes: NodeSpec[], edges: EdgeSpec[]): FlowGraph {
  const list: FlowNode[] = nodes.map(([id, type, data = {}, extra = {}]) => ({ id, type, data, position: { x: 0, y: 0 }, ...extra }));
  if (!list.some((n) => n.type.startsWith('trigger.'))) list.unshift({ id: 't', type: 'trigger.message_create', data: {}, position: { x: 0, y: 0 } });
  const e: FlowEdge[] = edges.map(([source, sourceHandle, target], i) => ({ id: `e${i}`, source, sourceHandle, target }));
  return { nodes: list, edges: e };
}

/** Linear chain from the trigger "t" through the given nodes via 'next'. */
export function chain(...nodes: NodeSpec[]): FlowGraph {
  const edges: EdgeSpec[] = [];
  let prev = 't';
  for (const [id] of nodes) {
    edges.push([prev, 'next', id]);
    prev = id;
  }
  return graph(nodes, edges);
}

export async function runGraph(g: FlowGraph, opts: Partial<RunInput> & { services?: TestServices } = {}): Promise<RunResult & { run: Run; services: TestServices }> {
  const services = opts.services ?? makeServices();
  const run = new Run(services, { flowId: 'f1', flowName: 'Test flow', graph: g, ...opts });
  const res = await run.execute();
  return { ...res, run, services };
}

export function fakeInteraction(extra: Record<string, any> = {}) {
  const calls: [string, any?][] = [];
  const ix: any = {
    id: 'ix1',
    commandName: 'ping',
    user: { id: '100000000000000001', username: 'alice' },
    replied: false,
    deferred: false,
    calls,
    reply: async (p: any) => {
      calls.push(['reply', p]);
    },
    deferReply: async (p: any) => {
      calls.push(['deferReply', p]);
    },
    deferUpdate: async () => {
      calls.push(['deferUpdate']);
    },
    editReply: async (p: any) => {
      calls.push(['editReply', p]);
      return { id: 'edited1', channelId: 'c1' };
    },
    followUp: async (p: any) => {
      calls.push(['followUp', p]);
      return { id: `follow${calls.length}`, channelId: 'c1' };
    },
    fetchReply: async () => ({ id: 'reply1', channelId: 'c1', content: 'x' }),
    deleteReply: async () => {
      calls.push(['deleteReply']);
    },
    showModal: async (m: any) => {
      calls.push(['showModal', m]);
    },
    ...extra,
  };
  return ix;
}
