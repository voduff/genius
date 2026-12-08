import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Tooltip } from '@/components/ui';
import { cn } from '@/lib/cn';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    toast.error('Copy failed');
    return false;
  }
}

export function CopyButton({ value, label = 'Copy', className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tooltip content={done ? 'Copied' : label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        className={cn('[&_svg]:size-3.5', className)}
        onClick={async (e) => {
          e.stopPropagation();
          if (await copyText(value)) {
            setDone(true);
            setTimeout(() => setDone(false), 1400);
          }
        }}
      >
        {done ? <Check className="text-success" /> : <Copy />}
      </Button>
    </Tooltip>
  );
}
