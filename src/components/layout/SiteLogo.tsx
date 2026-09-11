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
}

/**
 * The bundled /logo.png is a 1920×1920 square with ~20% padding and a tagline,
 * which is illegible at header size. For that default asset we show the same
 * red "M" mark (public/logo-mark.*, cropped from logo.png) beside the site name.
 * Admin-uploaded logos are shown as uploaded, sized by the header-logo settings.
 */
const BUNDLED_LOGO = '/logo.png';

export default function SiteLogo({ alt, className, loading = 'eager', fetchPriority = 'high', variant = 'compact' }: SiteLogoProps) {
  const settings = useSiteSettings();
  const logoUrl = settings.logoUrl?.trim();
  const useLockup = !logoUrl || logoUrl === BUNDLED_LOGO || logoUrl.startsWith(`${BUNDLED_LOGO}?`);

  if (useLockup) {
    return (
      <span className={cn('flex items-center gap-2', className)}>
        <picture className="shrink-0">
          <source srcSet="/logo-mark.webp" type="image/webp" />
          <img
            src="/logo-mark.png"
            alt=""
            width={242}
            height={192}
            loading={loading}
            // @ts-expect-error — fetchpriority is valid HTML but not yet in React types
            fetchpriority={fetchPriority}
            className={cn('block w-auto', variant === 'header' ? 'h-8 md:h-9' : 'h-8')}
          />
        </picture>
        <span className={cn('whitespace-nowrap font-extrabold uppercase leading-none text-foreground', variant === 'header' ? 'text-lg md:text-xl' : 'text-lg')}>
          {settings.siteName || 'I Mega Mart'}
        </span>
      </span>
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
