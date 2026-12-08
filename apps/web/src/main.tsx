import { StrictMode, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui';
import { queryClient } from '@/lib/query';
import { useTheme } from '@/lib/theme';
import App from './App';
import './index.css';

function ThemedToaster() {
  const theme = useTheme();
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      gap={8}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-border': 'var(--border)',
          '--normal-text': 'var(--fg)',
          '--border-radius': '12px',
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: '!shadow-lg',
          actionButton: '!h-7 !rounded-md !bg-accent !px-2.5 !text-xs !font-medium !text-accent-fg',
          cancelButton: '!h-7 !rounded-md !bg-surface-2 !px-2.5 !text-xs !font-medium !text-fg',
        },
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <App />
        <ThemedToaster />
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
