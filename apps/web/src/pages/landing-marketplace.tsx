import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { buttonClasses } from '@/components/ui';
import { MarketplaceCard, MarketplaceCardSkeleton } from '@/components/marketplace-card';
import { api, qk } from '@/lib/api';
import { useAuth } from '@/lib/auth';

// Same rhythm as the other landing sections (see landing.tsx).
const CONTAINER = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8';
const SECTION = 'scroll-mt-14 border-t border-border py-16 sm:py-24';

function Heading({ title, description }: { title: string; description: string }) {
  return (
    <div className="max-w-2xl">
      <p className="text-[13px] font-medium text-muted">Marketplace</p>
      <h2 className="mt-2 text-[28px] leading-9 font-semibold tracking-tight sm:text-[32px] sm:leading-10">{title}</h2>
      <p className="mt-3 text-base leading-7 text-muted">{description}</p>
    </div>
  );
}

export default function MarketplaceTeaser() {
  const { isAuthenticated } = useAuth();
  const params = { sort: 'popular' as const, limit: 6 };
  const q = useQuery({ queryKey: qk.marketplace(params), queryFn: () => api.marketplace.list(params), retry: false, staleTime: 60_000 });
  const items = q.data?.items ?? [];
  if (q.isError || (q.isSuccess && items.length === 0)) {
    return (
      <section id="marketplace" className={SECTION}>
        <div className={CONTAINER}>
          <Heading title="Share what you build." description="Publish any command or event to the community marketplace — or install one from someone else in a click." />
        </div>
      </section>
    );
  }
  return (
    <section id="marketplace" className={SECTION}>
      <div className={CONTAINER}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Heading title="Don’t start from scratch." description="Popular commands and events from the community, ready to install." />
          <Link to="/app/marketplace" className={buttonClasses({ variant: 'outline', size: 'sm', className: 'self-start sm:self-auto' })}>
            View all <ArrowRight />
          </Link>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.isPending
            ? Array.from({ length: 6 }).map((_, i) => <MarketplaceCardSkeleton key={i} />)
            : items.map((it) => <MarketplaceCard key={it.id} item={it} to={isAuthenticated ? `/app/marketplace/${it.id}` : `/login?next=${encodeURIComponent(`/app/marketplace/${it.id}`)}`} />)}
        </div>
      </div>
    </section>
  );
}
