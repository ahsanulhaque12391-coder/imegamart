import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

/** Shared reading layout for policy/help pages: breadcrumb, H1, comfortable Bangla measure. */
export default function PolicyLayout({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="container max-w-3xl py-6 md:py-10">
      <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link to="/" className="tap-safe tap-safe-x inline-flex min-h-6 min-w-6 items-center justify-center hover:text-foreground">{t('nav.home')}</Link>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
        <span aria-current="page" className="text-foreground">{title}</span>
      </nav>
      <h1 className="mb-6">{title}</h1>
      {/* Prose list styles apply only to plain (class-less) content lists, never to component lists. */}
      <div className="space-y-6 text-base leading-[1.8] text-foreground/90 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_ol:not([class])]:list-decimal [&_ol:not([class])]:space-y-1 [&_ol:not([class])]:pl-6 [&_ul:not([class])]:list-disc [&_ul:not([class])]:space-y-1 [&_ul:not([class])]:pl-6">
        {children}
      </div>
    </div>
  );
}
