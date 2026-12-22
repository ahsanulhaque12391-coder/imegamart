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
    <div className="mb-5 flex items-center justify-between gap-3 sm:mb-6">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id={id} className="min-w-0 font-heading text-[17px] font-extrabold leading-tight tracking-[0.01em] text-gray-900 min-[380px]:text-xl sm:text-2xl">{title.split(' ').map((w,i)=><span key={i} className={i===0?'':'bg-gradient-to-r from-primary to-[#ff5a66] bg-clip-text text-transparent'}>{i?' ':''}{w}</span>)}</h2>
        {aside}
        {description && <p className="w-full text-sm text-muted-foreground">{description}</p>}
      </div>
      {(action || controls) && (
        <div className="flex shrink-0 items-center gap-2.5">
          {action && (
            <Link
              to={action.href}
              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg bg-primary/10 px-3 py-2 text-[11px] font-bold min-[380px]:px-3.5 min-[380px]:text-xs tracking-[0.02em] text-gray-900 transition-colors hover:bg-primary hover:text-white"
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
