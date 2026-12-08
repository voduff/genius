import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import { Bot as BotIcon, Database, LayoutDashboard, LogOut, Moon, Plus, ScrollText, Search, Settings, Store, Sun, Workflow } from 'lucide-react';
import { useBots } from '@/lib/bots';
import { toggleTheme, useTheme } from '@/lib/theme';
import { useLogout } from '@/lib/auth';
import { StatusDot } from '@/components/status';
import { Kbd } from '@/components/ui';

function Item({ children, onSelect, value, keywords }: { children: ReactNode; onSelect: () => void; value: string; keywords?: string[] }) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px] text-fg select-none data-[selected=true]:bg-surface-3 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted"
    >
      {children}
    </Command.Item>
  );
}

export function CommandPalette({ open, onOpenChange, onNewBot }: { open: boolean; onOpenChange: (o: boolean) => void; onNewBot: () => void }) {
  const navigate = useNavigate();
  const { data: bots } = useBots();
  const theme = useTheme();
  const logout = useLogout();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Command palette"
      overlayClassName="fixed inset-0 z-50 animate-fade bg-black/30 dark:bg-black/60"
      contentClassName="fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 animate-pop overflow-hidden rounded-xl border border-border bg-popover shadow-xl focus:outline-none"
    >
      <div className="flex items-center gap-2.5 border-b border-border px-3.5">
        <Search className="size-4 shrink-0 text-subtle" aria-hidden />
        <Command.Input placeholder="Jump to a bot, page or action…" className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle" />
        <Kbd>Esc</Kbd>
      </div>
      <Command.List className="max-h-[min(60dvh,420px)] overflow-y-auto p-1.5">
        <Command.Empty className="py-10 text-center text-[13px] text-muted">No results.</Command.Empty>
        {bots && bots.length > 0 && (
          <Command.Group heading="Bots">
            {bots.map((b) => (
              <Item key={b.id} value={`bot ${b.name} ${b.id}`} onSelect={() => go(`/app/bots/${b.id}`)}>
                <BotIcon />
                <span className="flex-1 truncate">{b.name}</span>
                <StatusDot status={b.status} />
              </Item>
            ))}
          </Command.Group>
        )}
        {bots && bots.length > 0 && (
          <Command.Group heading="Bot pages">
            {bots.slice(0, 8).flatMap((b) => [
              <Item key={`${b.id}-c`} value={`${b.name} commands events flows`} onSelect={() => go(`/app/bots/${b.id}/commands`)}>
                <Workflow /> <span className="truncate">{b.name}</span> <span className="shrink-0 text-muted">Commands &amp; Events</span>
              </Item>,
              <Item key={`${b.id}-l`} value={`${b.name} logs console`} onSelect={() => go(`/app/bots/${b.id}/logs`)}>
                <ScrollText /> <span className="truncate">{b.name}</span> <span className="shrink-0 text-muted">Logs</span>
              </Item>,
              <Item key={`${b.id}-d`} value={`${b.name} database data kv`} onSelect={() => go(`/app/bots/${b.id}/database`)}>
                <Database /> <span className="truncate">{b.name}</span> <span className="shrink-0 text-muted">Database</span>
              </Item>,
              <Item key={`${b.id}-s`} value={`${b.name} bot settings token presence`} onSelect={() => go(`/app/bots/${b.id}/settings`)}>
                <Settings /> <span className="truncate">{b.name}</span> <span className="shrink-0 text-muted">Settings</span>
              </Item>,
            ])}
          </Command.Group>
        )}
        <Command.Group heading="Navigation">
          <Item value="dashboard home" onSelect={() => go('/app')}>
            <LayoutDashboard /> Dashboard
          </Item>
          <Item value="marketplace browse community" onSelect={() => go('/app/marketplace')}>
            <Store /> Marketplace
          </Item>
          <Item value="my listings marketplace" onSelect={() => go('/app/marketplace?tab=mine')}>
            <Store /> My listings
          </Item>
          <Item value="account settings profile password" onSelect={() => go('/app/settings')}>
            <Settings /> Account settings
          </Item>
        </Command.Group>
        <Command.Group heading="Actions">
          <Item
            value="new bot create"
            onSelect={() => {
              onOpenChange(false);
              onNewBot();
            }}
          >
            <Plus /> Create a new bot
          </Item>
          <Item
            value="toggle theme dark light"
            onSelect={() => {
              toggleTheme();
              onOpenChange(false);
            }}
          >
            {theme === 'dark' ? <Sun /> : <Moon />} Switch to {theme === 'dark' ? 'light' : 'dark'} theme
          </Item>
          <Item
            value="log out sign out"
            onSelect={() => {
              onOpenChange(false);
              logout();
            }}
          >
            <LogOut /> Log out
          </Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
