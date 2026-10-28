import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { useSiteSettings } from '@/lib/siteSettings';

interface SiteLogoProps {
  alt?: string;
  className?: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  /** `header` applies the admin "Header logo" size settings. */
  variant?: 'header' | 'compact';
  /** Ink/red surfaces (footer, ink bands) get the on-dark lockup. */
  onDark?: boolean;
}

/** The brand lockup (public/brand). Old bundled logos count as "not set" so the new lockup shows. */
export const BRAND_LOGO = '/brand/imm-logo-horizontal.svg';
export const BRAND_LOGO_ON_DARK = '/brand/imm-logo-horizontal-on-dark.svg';
const LEGACY_LOGOS = ['/logo.png', '/logo-mark.png', '/logo-mark.webp', BRAND_LOGO, BRAND_LOGO_ON_DARK];
// imm-logo-horizontal.svg viewBox is 919.16 x 152 (ratio 6.047).
const LOCKUP_RATIO = 919.16 / 152;

function isBrandDefault(url: string): boolean {
  const path = url.split('?')[0];
  return LEGACY_LOGOS.includes(path);
}

export default function SiteLogo({ alt, className, loading = 'eager', fetchPriority = 'high', variant = 'compact', onDark = false }: SiteLogoProps) {
  const settings = useSiteSettings();
  const logoUrl = settings.logoUrl?.trim();
  const useLockup = !logoUrl || isBrandDefault(logoUrl);

  if (useLockup) {
    const h = variant === 'header' ? 32 : 28;
    return (
      <img
        src={onDark ? BRAND_LOGO_ON_DARK : BRAND_LOGO}
        alt={alt ?? settings.siteName ?? 'I Mega Mart'}
        width={Math.round(h * LOCKUP_RATIO)}
        height={h}
        loading={loading}
        // @ts-expect-error — fetchpriority is valid HTML but not yet in React types
        fetchpriority={fetchPriority}
        decoding="async"
        className={cn('block w-auto', variant === 'header' ? 'h-7 md:h-9' : 'h-7', className)}
      />
    );
  }

  const { heightMobile, heightDesktop, maxWidthMobile, maxWidthDesktop } = settings.headerLogo;
  const style = variant === 'header'
    ? ({
        '--logo-h': `${heightMobile}px`, '--logo-h-md': `${heightDesktop}px`,
        '--logo-w': `${maxWidthMobile}px`, '--logo-w-md': `${maxWidthDesktop}px`,
      } as CSSProperties)
    : undefined;

  return (
    <img
      src={logoUrl}
      alt={alt ?? settings.siteName}
      loading={loading}
      // @ts-expect-error — fetchpriority is valid HTML but not yet in React types
      fetchpriority={fetchPriority}
      decoding="async"
      style={style}
      className={cn(
        'block w-auto object-contain object-left',
        variant === 'header'
          ? 'h-[var(--logo-h)] max-w-[var(--logo-w)] md:h-[var(--logo-h-md)] md:max-w-[var(--logo-w-md)]'
          : 'h-10 max-w-[180px]',
        className,
      )}
    />
  );
}
