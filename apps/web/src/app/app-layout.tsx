import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ChevronsUpDown, LayoutDashboard, LogOut, Menu as MenuIcon, Moon, Plus, Search, Settings, Store, Sun } from 'lucide-react';
import { Kbd, Menu, Spinner, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Sheet, Skeleton, Tooltip } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { LogoMark } from '@/components/logo';
import { StatusDot } from '@/components/status';
import { NewBotDialog } from '@/components/new-bot-dialog';
import { CommandPalette } from './command-palette';
import { useLogout, useUser } from '@/lib/auth';
import { useBots } from '@/lib/bots';
import { toggleTheme, useTheme } from '@/lib/theme';
import { cn } from '@/lib/cn';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const navItem = 'flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors duration-150 ease-out [&_svg]:size-4 [&_svg]:shrink-0';
const navIdle = 'text-muted hover:bg-surface-2 hover:text-fg';
const navActive = 'bg-surface-3 font-medium text-fg';

function NavItem({ to, icon, children, end }: { to: string; icon: React.ReactNode; children: React.ReactNode; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn(navItem, isActive ? navActive : navIdle)}>
      {icon}
      {children}
    </NavLink>
  );
}

function SidebarContent({ onSearch, onNewBot }: { onSearch: () => void; onNewBot: () => void }) {
  const user = useUser();
  const logout = useLogout();
  const theme = useTheme();
  const { data: bots, isPending } = useBots();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link to="/app" className="flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight">
          <LogoMark />
          Genius
        </Link>
      </div>

      <div className="px-3">
        <button
          onClick={onSearch}
          className="flex h-8 w-full items-center gap-2 rounded-lg border border-border bg-surface px-2 text-[13px] text-muted transition-colors duration-150 ease-out hover:border-border-strong hover:text-fg"
        >
          <Search className="size-4 text-subtle" aria-hidden />
          <span className="flex-1 text-left">Search</span>
          <Kbd>{isMac ? '⌘' : 'Ctrl'} K</Kbd>
        </button>
      </div>

      <nav className="mt-4 flex flex-col gap-0.5 px-3" aria-label="Main">
        <NavItem to="/app" end icon={<LayoutDashboard />}>
          Dashboard
        </NavItem>
        <NavItem to="/app/marketplace" icon={<Store />}>
          Marketplace
        </NavItem>
        <NavItem to="/app/settings" icon={<Settings />}>
          Settings
        </NavItem>
      </nav>

      <div className="mt-6 flex min-h-0 flex-1 flex-col">
        <div className="flex h-7 items-center justify-between pr-2.5 pl-5">
          <span className="text-xs font-medium text-muted">Bots</span>
          <Tooltip content="New bot" side="right">
            <button onClick={onNewBot} className="relative flex size-7 items-center justify-center rounded-md text-muted transition-colors duration-150 hit-area hover:bg-surface-2 hover:text-fg" aria-label="New bot">
              <Plus className="size-4" />
            </button>
          </Tooltip>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3 pt-1 pb-3" aria-label="Bots">
          {isPending &&
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex h-8 items-center gap-2.5 px-2">
                <Skeleton className="size-5" />
                <Skeleton className="h-3 flex-1" />
              </div>
            ))}
          {bots?.length === 0 && <p className="px-2 py-1.5 text-[13px] text-muted">No bots yet.</p>}
          {bots?.map((b) => {
            const active = pathname.startsWith(`/app/bots/${b.id}`);
            return (
              <Link key={b.id} to={`/app/bots/${b.id}`} aria-current={active ? 'page' : undefined} className={cn(navItem, active ? navActive : navIdle)}>
                <Avatar src={b.avatarUrl} name={b.name} size="xs" />
                <span className="min-w-0 flex-1 truncate" title={b.name}>
                  {b.name}
                </span>
                <StatusDot status={b.status} className="size-1.5" />
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="shrink-0 border-t border-border p-2">
        <Menu>
          <MenuTrigger asChild>
            <button className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors duration-150 ease-out hover:bg-surface-2 data-[state=open]:bg-surface-2">
              <Avatar src={user.avatarUrl} name={user.username} size="sm" round />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-4 font-medium">{user.username}</span>
                <span className="block truncate text-xs leading-4 text-muted">{user.email}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-subtle" aria-hidden />
            </button>
          </MenuTrigger>
          <MenuContent align="start" className="w-56">
            <MenuLabel>{user.email}</MenuLabel>
            <MenuSeparator />
            <MenuItem onSelect={() => navigate('/app/settings')}>
              <Settings /> Account settings
            </MenuItem>
            <MenuItem onSelect={toggleTheme}>
              {theme === 'dark' ? <Sun /> : <Moon />} {theme === 'dark' ? 'Light' : 'Dark'} theme
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={logout}>
              <LogOut /> Log out
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}

export function AppLayout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newBotOpen, setNewBotOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => setMobileOpen(false), [pathname]);

  const sidebar = <SidebarContent onSearch={() => setPaletteOpen(true)} onNewBot={() => setNewBotOpen(true)} />;

  return (
    <div className="flex min-h-dvh bg-bg">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-border bg-surface/40 md:block">{sidebar}</aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        {sidebar}
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-bg/85 px-2 backdrop-blur md:hidden">
          <button onClick={() => setMobileOpen(true)} className="flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg" aria-label="Open navigation">
            <MenuIcon className="size-5" />
          </button>
          <Link to="/app" className="flex items-center gap-2 rounded-md text-sm font-semibold tracking-tight">
            <LogoMark className="size-5" /> Genius
          </Link>
          <button onClick={() => setPaletteOpen(true)} className="ml-auto flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-fg" aria-label="Search">
            <Search className="size-[18px]" />
          </button>
        </header>
        {/* A flex column so pages that want to fill the viewport (logs) can grow. */}
        <main className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onNewBot={() => setNewBotOpen(true)} />
      <NewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} />
    </div>
  );
}

/**
 * Standard padded content container for app pages. One width everywhere (1088px of content)
 * so nothing shifts when navigating between pages or bot tabs.
 */
export const PAGE_GUTTER = 'mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8';

export function PageContainer({ children, className }: { children: React.ReactNode; className?: string; wide?: boolean }) {
  return <div className={cn(PAGE_GUTTER, 'py-6 md:py-8', className)}>{children}</div>;
}

export function RouteFallback() {
  return (
    <div className="flex justify-center py-24">
      <Spinner className="size-5" />
    </div>
  );
}
