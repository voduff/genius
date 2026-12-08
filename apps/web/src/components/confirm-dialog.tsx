import { useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, DialogContent, Field, Input } from '@/components/ui';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  /** Destructive styling (default true). */
  danger?: boolean;
  /** If set, the user must type this exact text to enable the confirm button. */
  confirmText?: string;
  onConfirm: () => unknown | Promise<unknown>;
  children?: ReactNode;
}

export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Delete', danger = true, confirmText, onConfirm, children }: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) setTyped('');
  }, [open]);
  const blocked = confirmText !== undefined && typed.trim() !== confirmText;

  async function run() {
    if (blocked) return;
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      /* caller toasts */
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        title={title}
        description={description}
        className="max-w-md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={danger ? 'danger' : 'primary'} size="sm" onClick={run} loading={busy} disabled={blocked}>
              {confirmLabel}
            </Button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
          className="space-y-4"
        >
          {children}
          {confirmText !== undefined && (
            <Field
              label={
                <span className="font-normal text-muted">
                  Type <span className="font-mono font-medium text-fg">{confirmText}</span> to confirm
                </span>
              }
            >
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" spellCheck={false} />
            </Field>
          )}
          {confirmText === undefined && !children && <p className="text-[13px] text-muted">This action cannot be undone.</p>}
          <button type="submit" hidden />
        </form>
      </DialogContent>
    </Dialog>
  );
}
