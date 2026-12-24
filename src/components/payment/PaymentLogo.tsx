import bkashLogo from '@/assets/payment/bkash-logo-white.svg';
import nagadLogo from '@/assets/payment/nagad-logo.webp';
import rocketLogo from '@/assets/payment/rocket-logo.webp';
import upayLogo from '@/assets/payment/upay-logo.png';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  isWalletMethod, paymentMethodLabel, walletLabel,
  type PaymentMethodId, type WalletMethodId,
} from '@/lib/paymentMethods';

/**
 * The one place provider logos come from. Every file is the provider's own
 * asset — see docs/PAYMENT_LOGO_SOURCES.md for the URL and hash of each. They
 * are only ever scaled proportionally: no cropping, stretching, tinting or
 * filters. bKash publishes its site logo in white; it is shown the way
 * bkash.com shows it, on the bKash brand pink.
 */
const LOGOS: Record<WalletMethodId, { src: string; width: number; height: number; tile?: string }> = {
  bkash: { src: bkashLogo, width: 122, height: 54, tile: '#E2136E' },
  nagad: { src: nagadLogo, width: 2400, height: 1086 }, // source proportions; the served file is its 160px copy
  rocket: { src: rocketLogo, width: 278, height: 86 }, // source proportions; the served file is its 152px copy
  upay: { src: upayLogo, width: 94, height: 94 },
};

export type PaymentLogoSize = 'sm' | 'md';
/**
 * Every logo is fitted into the same slot, so a square mark (upay), a wide
 * lockup (Rocket) and a tile (bKash) read at a similar visual weight — each
 * scaled uniformly until it touches the slot's width or height, never cropped.
 */
const SLOT: Record<PaymentLogoSize, { w: number; h: number }> = {
  sm: { w: 60, h: 24 },
  md: { w: 76, h: 32 },
};

interface PaymentLogoProps {
  method: WalletMethodId;
  size?: PaymentLogoSize;
  className?: string;
}

export function PaymentLogo({ method, size = 'md', className }: PaymentLogoProps) {
  const { t } = useI18n();
  const logo = LOGOS[method];
  const slot = SLOT[size];
  const alt = t('payment.logoAlt', { label: walletLabel(method) });
  const ratio = logo.width / logo.height;

  if (logo.tile) {
    // Clear space around the mark comes from the tile's padding.
    const padY = Math.round(slot.h * 0.2);
    const innerH = slot.h - padY * 2;
    const innerW = Math.round(innerH * ratio);
    return (
      <span
        className={cn('inline-flex shrink-0 items-center justify-center rounded-md', className)}
        style={{ backgroundColor: logo.tile, height: slot.h, paddingInline: Math.round(padY * 1.4) }}
      >
        <img src={logo.src} alt={alt} width={innerW} height={innerH} style={{ width: innerW, height: innerH }} loading="lazy" decoding="async" />
      </span>
    );
  }

  // A near-square mark filling only the slot height reads much smaller than a
  // wide lockup filling its width, so it may use a little more height.
  const slotH = ratio < 1.5 ? Math.round(slot.h * 1.25) : slot.h;
  const scale = Math.min(slot.w / logo.width, slotH / logo.height);
  // Exact (sub-pixel) CSS size: rounding both sides at 24–40 px would skew the ratio.
  const width = +(logo.width * scale).toFixed(2);
  const height = +(logo.height * scale).toFixed(2);
  return (
    <img src={logo.src} alt={alt} width={Math.round(width)} height={Math.round(height)}
      className={cn('shrink-0', className)} style={{ width, height }} loading="lazy" decoding="async" />
  );
}

interface PaymentMethodNameProps {
  /** A method as stored on an order; unknown values are shown as text only. */
  method: string;
  /** Label to show; defaults to the standard provider name. */
  label?: string;
  codLabel?: string;
  size?: PaymentLogoSize;
  className?: string;
}

/** Provider logo (wallets only) followed by the readable provider name. */
export function PaymentMethodName({ method, label, codLabel = 'COD', size = 'sm', className }: PaymentMethodNameProps) {
  const wallet = isWalletMethod(method as PaymentMethodId) ? (method as WalletMethodId) : null;
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      {wallet && <PaymentLogo method={wallet} size={size} />}
      <span>{label ?? paymentMethodLabel(method, codLabel)}</span>
    </span>
  );
}
