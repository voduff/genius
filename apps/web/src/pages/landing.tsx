import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Blocks, Database, Globe, Moon, ServerCog, Store, Sun, Zap } from 'lucide-react';
import { buttonClasses } from '@/components/ui';
import { Logo } from '@/components/logo';
import { EditorMock } from './landing-mock';
import { useAuth } from '@/lib/auth';
import { toggleTheme, useTheme } from '@/lib/theme';
import { cn } from '@/lib/cn';

const MarketplaceTeaser = lazy(() => import('./landing-marketplace'));

/** Shared rhythm for every landing section: same gutters, same width, same vertical padding (mirrored in landing-marketplace.tsx). */
const LANDING_CONTAINER = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8';
const LANDING_SECTION = 'scroll-mt-14 border-t border-border py-16 sm:py-24';

function SectionHeading({ eyebrow, title, description, className }: { eyebrow: string; title: string; description?: string; className?: string }) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <p className="text-[13px] font-medium text-muted">{eyebrow}</p>
      <h2 className="mt-2 text-[28px] leading-9 font-semibold tracking-tight sm:text-[32px] sm:leading-10">{title}</h2>
      {description && <p className="mt-3 text-base leading-7 text-muted">{description}</p>}
    </div>
  );
}

function Nav() {
  const { isAuthenticated } = useAuth();
  const theme = useTheme();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <header className={cn('sticky top-0 z-40 border-b transition-colors duration-150', scrolled ? 'border-border bg-bg/85 backdrop-blur-md' : 'border-transparent')}>
      <div className={cn(LANDING_CONTAINER, 'flex h-14 items-center gap-8')}>
        <Logo />
        <nav className="hidden items-center gap-6 text-[13px] text-muted md:flex" aria-label="Sections">
          <a href="#features" className="rounded-sm transition-colors hover:text-fg">
            Features
          </a>
          <a href="#how" className="rounded-sm transition-colors hover:text-fg">
            How it works
          </a>
          <a href="#marketplace" className="rounded-sm transition-colors hover:text-fg">
            Marketplace
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={toggleTheme} className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg" aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          {isAuthenticated ? (
            <Link to="/app" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
              Open dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                Log in
              </Link>
              <Link to="/register" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
                Get started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const { isAuthenticated } = useAuth();
  return (
    <section className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-grid [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,black,transparent)]" aria-hidden />
      {/* Sized so the headline, both actions and the whole product mock sit above the fold at 1440×900. */}
      <div className={cn(LANDING_CONTAINER, 'relative pt-12 pb-20 sm:pt-16 sm:pb-24')}>
        <div className="mx-auto max-w-3xl animate-rise text-center">
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-[-0.03em] sm:text-5xl sm:leading-[1.05] lg:text-[56px]">
            Build Discord bots visually.
            <br />
            <span className="text-muted">Host them instantly.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-pretty text-muted">
            Drag blocks, connect them, ship. Slash commands, events, databases and web APIs — no code, no servers. Your bot stays online 24/7 with live logs.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to={isAuthenticated ? '/app' : '/register'} className={buttonClasses({ variant: 'primary', size: 'lg', className: 'w-full sm:w-auto' })}>
              {isAuthenticated ? 'Open dashboard' : 'Start building — it’s free'} <ArrowRight />
            </Link>
            <a href="#marketplace" className={buttonClasses({ variant: 'outline', size: 'lg', className: 'w-full sm:w-auto' })}>
              Browse marketplace
            </a>
          </div>
        </div>
        <div className="mx-auto mt-12 max-w-[960px] animate-rise [animation-delay:100ms]">
          <EditorMock />
        </div>
      </div>
    </section>
  );
}

const FEATURES = [
  { icon: <Blocks />, title: 'Visual block builder', body: 'Connect triggers, actions and conditions on an infinite canvas. Branch, loop, catch errors — logic you can see.' },
  { icon: <Zap />, title: 'The whole Discord API', body: 'Messages, embeds, buttons, modals, roles, threads, voice, moderation and every gateway event, as blocks.' },
  { icon: <Database />, title: 'Per-bot databases', body: 'Persist XP, settings or economies per server, user, member or channel. Browse and edit data from the dashboard.' },
  { icon: <Globe />, title: 'Web requests & APIs', body: 'Call any REST API, parse JSON, and drop results straight into messages with simple {templates}.' },
  { icon: <ServerCog />, title: '24/7 hosting, live logs', body: 'One click to go online. Auto-restart on crash, hot-reload on save, and a streaming console for every run.' },
  { icon: <Store />, title: 'Community marketplace', body: 'Install battle-tested commands in seconds, or publish your own and watch the installs roll in.' },
];

function Features() {
  return (
    <section id="features" className={LANDING_SECTION}>
      <div className={LANDING_CONTAINER}>
        <SectionHeading eyebrow="Features" title="Everything a real bot needs. Nothing you have to host." />
        <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <div className="text-fg [&_svg]:size-5" aria-hidden>
                {f.icon}
              </div>
              <h3 className="mt-4 text-base font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-muted">{f.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { title: 'Connect your bot', body: 'Create an application in the Discord Developer Portal and paste its token. It’s encrypted at rest.' },
  { title: 'Build with blocks', body: 'Pick a trigger, chain actions, use variables like {user.mention}. Or start from a marketplace template.' },
  { title: 'Go live', body: 'Hit Start. Genius hosts it around the clock, registers your commands and streams every log line.' },
];

const LOG_LINES: [string, string, string, string][] = [
  ['09:41:02.118', 'INF', 'text-muted', 'Logged in as Atlas#4821 · 12 servers'],
  ['09:41:02.301', 'INF', 'text-muted', 'Registered 6 application commands'],
  ['09:41:07.552', 'INF', 'text-muted', '/weather city:"Paris" by @mila → completed in 312ms'],
  ['09:41:19.004', 'WRN', 'text-warning', 'HTTP Request returned 404 — took "false" branch'],
];

function HowItWorks() {
  return (
    <section id="how" className={LANDING_SECTION}>
      <div className={LANDING_CONTAINER}>
        <SectionHeading eyebrow="How it works" title="From idea to online in three steps." />
        <ol className="mt-12 grid gap-x-8 gap-y-8 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="border-t border-border pt-5">
              <span className="text-[13px] font-medium text-muted tabular-nums">Step {i + 1}</span>
              <h3 className="mt-2 text-base font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12 overflow-hidden rounded-xl border border-border bg-surface" aria-hidden>
          <div className="flex h-10 items-center gap-2 border-b border-border px-4 text-[13px] text-muted">
            <span className="font-medium text-fg">Atlas</span> Logs
            <span className="ml-auto flex items-center gap-1.5 text-xs">
              <span className="size-1.5 rounded-full bg-success" /> Streaming
            </span>
          </div>
          <div className="space-y-1 overflow-x-auto bg-bg p-4 font-mono text-xs leading-5">
            {LOG_LINES.map(([t, l, c, m]) => (
              <div key={t} className="flex gap-3 whitespace-nowrap">
                <span className="shrink-0 text-subtle">{t}</span>
                <span className={cn('shrink-0 font-medium', c)}>{l}</span>
                <span className="text-fg">{m}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function CTA() {
  const { isAuthenticated } = useAuth();
  return (
    <section className={cn(LANDING_SECTION, 'relative overflow-hidden')}>
      <div className="pointer-events-none absolute inset-0 bg-dots [mask-image:radial-gradient(ellipse_50%_70%_at_50%_50%,black,transparent)]" aria-hidden />
      <div className={cn(LANDING_CONTAINER, 'relative text-center')}>
        <h2 className="mx-auto max-w-xl text-[28px] leading-9 font-semibold tracking-tight sm:text-[32px] sm:leading-10">Your bot could be online in five minutes.</h2>
        <p className="mx-auto mt-3 max-w-md text-base leading-7 text-muted">Free to start. No credit card, no servers, no code.</p>
        <Link to={isAuthenticated ? '/app' : '/register'} className={buttonClasses({ variant: 'primary', size: 'lg', className: 'mt-8' })}>
          {isAuthenticated ? 'Open dashboard' : 'Create your bot'} <ArrowRight />
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border">
      <div className={cn(LANDING_CONTAINER, 'flex flex-col gap-6 py-10 md:flex-row md:items-center md:justify-between')}>
        <div className="space-y-2">
          <Logo />
          <p className="text-[13px] text-muted">Visual Discord bot builder with built-in hosting.</p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-muted" aria-label="Footer">
          <a href="#features" className="rounded-sm transition-colors hover:text-fg">
            Features
          </a>
          <a href="#how" className="rounded-sm transition-colors hover:text-fg">
            How it works
          </a>
          <Link to="/app/marketplace" className="rounded-sm transition-colors hover:text-fg">
            Marketplace
          </Link>
          <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer" className="rounded-sm transition-colors hover:text-fg">
            Discord Developer Portal
          </a>
        </nav>
        <p className="text-xs text-muted">© {new Date().getFullYear()} Genius. Not affiliated with Discord.</p>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-bg">
      <Nav />
      <main>
        <Hero />
        <Features />
        <HowItWorks />
        <Suspense fallback={<section id="marketplace" className={cn(LANDING_SECTION, 'min-h-[480px]')} />}>
          <MarketplaceTeaser />
        </Suspense>
        <CTA />
      </main>
      <Footer />
    </div>
  );
}
