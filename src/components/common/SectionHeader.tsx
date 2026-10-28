import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface SectionHeaderProps {
  title: string;
  id?: string;
  description?: string;
  action?: { href: string; label: string };
  /** Slider prev/next buttons, rendered after the action link (never over the cards). */
  controls?: ReactNode;
  /** Small inline note beside the title, e.g. the offer countdown. */
  aside?: ReactNode;
}

/**
 * Title on the left — 600 weight in the body stack (Hind Siliguri for Bangla),
 * 20px phone / 26px desktop. On the right: the "View all" link and the slider
 * arrows (FIX-01 §3.6).
 */
export default function SectionHeader({ title, id, description, action, controls, aside }: SectionHeaderProps) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4 md:mb-5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id={id} className="font-body text-xl font-semibold tracking-normal md:text-[26px]">{title}</h2>
        {aside}
        {description && <p className="w-full text-sm text-muted-foreground">{description}</p>}
      </div>
      {(action || controls) && (
        <div className="flex shrink-0 items-center gap-2.5">
          {action && (
            <Link
              to={action.href}
              className="tap-safe inline-flex items-center text-sm font-medium text-brand-ink transition-colors hover:text-primary-hover hover:underline hover:underline-offset-4"
            >
              {action.label}
            </Link>
          )}
          {controls}
        </div>
      )}
    </div>
  );
}
