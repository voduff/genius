import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Globe, GitBranch, MessageSquareReply, Play, SquareSlash, Sparkles } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Static, CSS/SVG-drawn mock of the flow editor for the landing hero. */

const W = 900;
const H = 392;
const NODE_W = 184;

interface MockNode {
  id: string;
  x: number;
  y: number;
  icon: ReactNode;
  title: string;
  kind: string;
  lines: [string, string][];
  outputs?: { id: string; label?: string; tone?: 'success' | 'error' }[];
  trigger?: boolean;
  active?: boolean;
}

const NODES: MockNode[] = [
  { id: 'a', x: 24, y: 134, icon: <SquareSlash />, title: 'Slash Command', kind: 'Trigger', trigger: true, lines: [['name', '/weather'], ['option', 'city · text']], outputs: [{ id: 'next' }] },
  { id: 'b', x: 250, y: 134, icon: <Globe />, title: 'HTTP Request', kind: 'Web', active: true, lines: [['GET', 'api.weather.dev/v1'], ['save to', 'var.forecast']], outputs: [{ id: 'next' }] },
  {
    id: 'c',
    x: 476,
    y: 134,
    icon: <GitBranch />,
    title: 'Condition',
    kind: 'Logic',
    lines: [['forecast.ok is true', ''], ['otherwise', '']],
    outputs: [
      { id: 'true', label: 'True', tone: 'success' },
      { id: 'false', label: 'False', tone: 'error' },
    ],
  },
  { id: 'd', x: 700, y: 30, icon: <Sparkles />, title: 'Send Embed', kind: 'Messages', lines: [['title', '{option.city}'], ['text', '{var.forecast.temp}°C']] },
  { id: 'e', x: 700, y: 252, icon: <MessageSquareReply />, title: 'Reply', kind: 'Interactions', lines: [['content', 'City not found'], ['ephemeral', 'yes']] },
];

const NODE_H = 104;
const EDGES: { from: string; handle: string; to: string; animated?: boolean }[] = [
  { from: 'a', handle: 'next', to: 'b', animated: true },
  { from: 'b', handle: 'next', to: 'c', animated: true },
  { from: 'c', handle: 'true', to: 'd', animated: true },
  { from: 'c', handle: 'false', to: 'e' },
];

function outPos(n: MockNode, handle: string) {
  const outs = n.outputs ?? [];
  if (outs.length > 1) {
    const i = Math.max(0, outs.findIndex((o) => o.id === handle));
    return { x: n.x + NODE_W, y: n.y + 58 + i * 20 };
  }
  return { x: n.x + NODE_W, y: n.y + NODE_H / 2 };
}
function inPos(n: MockNode) {
  return { x: n.x, y: n.y + NODE_H / 2 };
}

function useFitScale(base: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / base)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [base]);
  return { ref, scale };
}

function Node({ n }: { n: MockNode }) {
  return (
    <div
      className={cn('absolute rounded-xl border bg-surface shadow-md shadow-black/5 dark:shadow-black/40', n.active ? 'border-fg/30 ring-4 ring-fg/[0.04]' : 'border-border-strong')}
      style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
    >
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
        <span className={cn('flex size-6 items-center justify-center rounded-md border [&_svg]:size-3.5', n.trigger ? 'border-transparent bg-accent text-accent-fg' : 'border-border bg-surface-2 text-muted')}>{n.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs leading-4 font-medium">{n.title}</span>
          <span className="block text-[10px] leading-3 text-muted">{n.kind}</span>
        </span>
        {n.active && <span className="size-1.5 rounded-full bg-success shadow-[0_0_0_3px_color-mix(in_srgb,var(--success)_20%,transparent)]" />}
      </div>
      <div className="space-y-1 px-2.5 py-2">
        {n.lines.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-muted">{k}</span>
            <span className="truncate font-mono text-fg/80">{v}</span>
          </div>
        ))}
      </div>
      {!n.trigger && <span className="absolute top-1/2 -left-[5px] size-2.5 -translate-y-1/2 rounded-full border-2 border-bg bg-border-strong" />}
      {(n.outputs ?? []).map((o, i, arr) => {
        const top = arr.length > 1 ? 58 + i * 20 : NODE_H / 2;
        return (
          <span key={o.id} className="absolute -right-[5px] flex -translate-y-1/2 items-center" style={{ top }}>
            {o.label && <span className={cn('mr-2 text-[9.5px] font-medium', o.tone === 'success' ? 'text-success' : 'text-danger')}>{o.label}</span>}
            <span className={cn('size-2.5 rounded-full border-2 border-bg', o.tone === 'success' ? 'bg-success' : o.tone === 'error' ? 'bg-danger' : 'bg-fg/70')} />
          </span>
        );
      })}
    </div>
  );
}

export function EditorMock() {
  const { ref, scale } = useFitScale(W);
  const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));
  return (
    <div className="relative" aria-hidden>
      <div className="overflow-hidden rounded-xl border border-border-strong bg-surface shadow-2xl shadow-black/10 dark:shadow-black/60">
        {/* window chrome */}
        <div className="flex h-10 items-center gap-3 border-b border-border bg-surface-2/60 px-4">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-border-strong" />
            <span className="size-2.5 rounded-full bg-border-strong" />
            <span className="size-2.5 rounded-full bg-border-strong" />
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <span className="truncate">Atlas</span>
            <span>/</span>
            <span className="truncate font-medium text-fg">weather</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1 text-xs text-muted sm:flex">
              <CheckCircle2 className="size-3" /> Saved
            </span>
            <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-success/10 px-2 text-xs font-medium text-success">
              <span className="size-1.5 rounded-full bg-success" /> Online
            </span>
            <span className="hidden h-6 items-center gap-1 rounded-md bg-accent px-2 text-xs font-medium text-accent-fg sm:inline-flex">
              <Play className="size-3" /> Test
            </span>
          </div>
        </div>
        {/* canvas */}
        <div ref={ref} className="relative overflow-hidden bg-bg bg-dots" style={{ height: H * scale }}>
          {/* Centred in the frame and scaled down to fit narrow screens. */}
          <div className="absolute top-0 left-1/2" style={{ width: W, height: H, transform: `translateX(-50%) scale(${scale})`, transformOrigin: 'top center' }}>
            <svg className="absolute inset-0" width={W} height={H} aria-hidden>
              {EDGES.map((e) => {
                const a = outPos(byId[e.from], e.handle);
                const b = inPos(byId[e.to]);
                const dx = Math.max(40, (b.x - a.x) / 2);
                const d = `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
                return (
                  <g key={`${e.from}-${e.handle}-${e.to}`}>
                    <path d={d} fill="none" stroke="var(--border-strong)" strokeWidth={1.5} />
                    {e.animated && <path d={d} fill="none" stroke="var(--fg)" strokeOpacity={0.55} strokeWidth={1.5} className="animate-dash" />}
                  </g>
                );
              })}
            </svg>
            {NODES.map((n) => (
              <Node key={n.id} n={n} />
            ))}
          </div>
        </div>
      </div>

      {/* Discord result preview */}
      <div className="absolute -right-3 -bottom-6 hidden w-72 rounded-xl border border-black/20 bg-[#313338] p-3 text-left shadow-xl md:block lg:-right-6">
        <div className="flex gap-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#5865f2] text-[11px] font-semibold text-white">AT</div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[13px] font-medium text-[#f2f3f5]">
              Atlas <span className="rounded-[3px] bg-[#5865f2] px-1 text-[9px] leading-[14px] font-semibold text-white">APP</span>
              <span className="text-[10px] font-normal text-[#949ba4]">Today at 9:41</span>
            </p>
            <div className="mt-1.5 rounded border-l-4 border-[#3ecf8e] bg-[#2b2d31] px-3 py-2">
              <p className="text-[13px] font-semibold text-[#f2f3f5]">☀️ Paris</p>
              <p className="mt-0.5 text-[12px] text-[#dbdee1]">21°C · clear skies · wind 8 km/h</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
