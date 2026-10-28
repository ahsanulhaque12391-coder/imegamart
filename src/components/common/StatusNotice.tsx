import type { ReactNode } from 'react';
import { AlertTriangle, PackageSearch } from 'lucide-react';
import { cn } from '@/lib/utils';

interface StatusNoticeProps {
  title: string;
  description?: string;
  action?: ReactNode;
  tone?: 'neutral' | 'error';
  className?: string;
}

/** Empty and unavailable states: plain language, one clear next step. */
export default function StatusNotice({ title, description, action, tone = 'neutral', className }: StatusNoticeProps) {
  const Icon = tone === 'error' ? AlertTriangle : PackageSearch;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('mx-auto flex max-w-md flex-col items-center px-4 py-12 text-center md:py-16', className)}
    >
      {tone === 'error' ? (
        <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
      ) : (
        <img src="/brand/imm-logo-stacked.svg" alt="" width={96} height={40} loading="lazy" className="mb-4 h-10 w-auto opacity-40" />
      )}
      <p className="text-lg font-semibold text-foreground">{title}</p>
      {description && <p className="mt-1.5 text-base text-muted-foreground">{description}</p>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
