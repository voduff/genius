import ReactMarkdown, { type Components } from 'react-markdown';
import { cn } from '@/lib/cn';

const components: Components = {
  h1: ({ node: _n, ...p }) => <h1 className="mt-8 mb-3 text-xl font-semibold tracking-tight first:mt-0" {...p} />,
  h2: ({ node: _n, ...p }) => <h2 className="mt-8 mb-3 text-base font-semibold tracking-tight first:mt-0" {...p} />,
  h3: ({ node: _n, ...p }) => <h3 className="mt-6 mb-2 text-sm font-semibold first:mt-0" {...p} />,
  h4: ({ node: _n, ...p }) => <h4 className="mt-5 mb-2 text-sm font-semibold first:mt-0" {...p} />,
  p: ({ node: _n, ...p }) => <p className="my-3 leading-6 text-muted first:mt-0 last:mb-0" {...p} />,
  a: ({ node: _n, ...p }) => <a className="font-medium text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg" target="_blank" rel="noreferrer noopener" {...p} />,
  ul: ({ node: _n, ...p }) => <ul className="my-3 list-disc space-y-1.5 pl-5 text-muted marker:text-subtle" {...p} />,
  ol: ({ node: _n, ...p }) => <ol className="my-3 list-decimal space-y-1.5 pl-5 text-muted marker:text-subtle" {...p} />,
  li: ({ node: _n, ...p }) => <li className="pl-1 leading-6" {...p} />,
  blockquote: ({ node: _n, ...p }) => <blockquote className="my-4 border-l-2 border-border-strong pl-4 text-muted italic" {...p} />,
  hr: () => <hr className="my-6 border-border" />,
  strong: ({ node: _n, ...p }) => <strong className="font-semibold text-fg" {...p} />,
  img: ({ node: _n, alt, ...p }) => <img alt={alt ?? ''} className="my-4 max-w-full rounded-lg border border-border" loading="lazy" {...p} />,
  pre: ({ node: _n, ...p }) => <pre className="my-4 overflow-x-auto rounded-lg bg-surface-2 p-4 font-mono text-[13px] leading-6 text-fg [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0" {...p} />,
  code: ({ node: _n, className, ...p }) => <code className={cn('rounded-md bg-surface-2 px-1 py-0.5 font-mono text-[0.9em] text-fg', className)} {...p} />,
  table: ({ node: _n, ...p }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm" {...p} />
    </div>
  ),
  th: ({ node: _n, ...p }) => <th className="border-b border-border px-3 py-2 text-left text-[13px] font-medium text-muted" {...p} />,
  td: ({ node: _n, ...p }) => <td className="border-b border-border px-3 py-2 text-muted [tr:last-child>&]:border-0" {...p} />,
};

export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn('text-sm break-words', className)}>
      <ReactMarkdown components={components}>{children}</ReactMarkdown>
    </div>
  );
}
