import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

export interface ConfirmRequest {
  title: string;
  body?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

/**
 * In-app confirm dialog. Replaces window.confirm in admin: native dialogs
 * are auto-dismissed by browser automation (the Send test Purchase and
 * Cancel buttons appeared dead) and cannot be styled or translated.
 */
export default function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!request) return;
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [request, onClose]);

  if (!request) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby={request.body ? 'confirm-body' : undefined}>
      <div className="absolute inset-0 bg-foreground/50" onClick={onClose} aria-hidden="true" />
      <div className="relative w-full max-w-sm rounded-xl bg-background p-5 shadow-xl">
        <h3 id="confirm-title" className="font-heading text-base font-bold">{request.title}</h3>
        {request.body && <p id="confirm-body" className="mt-2 text-sm text-muted-foreground">{request.body}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            ref={confirmRef}
            type="button"
            size="sm"
            variant={request.destructive ? 'destructive' : 'default'}
            onClick={() => { onClose(); request.onConfirm(); }}
          >
            {request.confirmLabel || 'Confirm'}
          </Button>
        </div>
      </div>
    </div>
  );
}
