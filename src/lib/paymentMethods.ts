/**
 * Single source of truth for how the shop takes money.
 *
 * Cash on delivery needs nothing up front. The four mobile wallets (bKash,
 * Nagad, Rocket, upay) are all "send money, then tell us the transaction ID" —
 * the shop verifies the TxnID in admin before confirming the order, and a
 * submitted TxnID never marks an order paid. bKash additionally supports a
 * real gateway (merchant mode); that path bypasses Send Money entirely.
 *
 * Availability is decided in one place (paymentOptions), mirrored on the
 * server in public/api/utils/payment_availability.php.
 */
import type { PaymentSettings } from './siteSettings';

export type PaymentMethodId = 'cod' | 'bkash' | 'nagad' | 'rocket' | 'upay';

/** Wallets paid by send-money and reconciled against a transaction ID. */
export const WALLET_METHODS = ['bkash', 'nagad', 'rocket', 'upay'] as const;
export type WalletMethodId = (typeof WALLET_METHODS)[number];

export const ALL_PAYMENT_METHODS: PaymentMethodId[] = ['cod', ...WALLET_METHODS];

/** Official spellings. */
const WALLET_LABELS: Record<WalletMethodId, string> = {
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  upay: 'upay',
};

export function isWalletMethod(method: PaymentMethodId | string): method is WalletMethodId {
  return (WALLET_METHODS as readonly string[]).includes(method);
}

export function walletLabel(method: WalletMethodId): string {
  return WALLET_LABELS[method];
}

/** The shop's receiving number, or '' when no number has been saved for that wallet. */
export function walletNumber(method: WalletMethodId, payment: PaymentSettings): string {
  const raw =
    method === 'bkash' ? payment.bkashNumber
    : method === 'nagad' ? payment.nagadNumber
    : method === 'rocket' ? payment.rocketNumber
    : payment.upayNumber;
  return (raw || '').trim();
}

/**
 * What the customer actually sends: the order total plus that wallet's transfer
 * charge, rounded up so the shop is never left short by the rounding.
 */
export function walletSendAmount(method: WalletMethodId, orderTotal: number, payment: PaymentSettings): number {
  if (method === 'nagad') return Math.ceil(orderTotal + payment.nagadChargeFlat);
  const percent =
    method === 'bkash' ? payment.bkashChargePercent
    : method === 'rocket' ? payment.rocketChargePercent
    : payment.upayChargePercent || 0;
  return Math.ceil(orderTotal + (orderTotal * percent) / 100);
}

/** Public gateway rows from admin (courier/payment.php?public=1): one per method. */
export type GatewayConfig = Record<string, { enabled?: boolean; payment_type?: string }> | null | undefined;

export type PaymentMode = 'cod' | 'manual' | 'gateway';
/** Why a method cannot be used right now. Shown to customers only as "not available". */
export type PaymentUnavailableReason = 'disabled' | 'no_number';

export interface PaymentOption {
  id: PaymentMethodId;
  mode: PaymentMode;
  available: boolean;
  reason?: PaymentUnavailableReason;
}

/**
 * Every payment brand the shop supports, each marked available or not:
 *  - a method whose admin row is switched off is unavailable ('disabled');
 *    a method with no row keeps the historical default (on);
 *  - a Send Money wallet needs its receiving number ('no_number');
 *  - bKash with its merchant gateway switched on is paid on bKash's page.
 * COD switched off is simply not offered (it has no brand to show).
 * A logo alone never makes a method available.
 */
export function paymentOptions(config: GatewayConfig, payment?: PaymentSettings | null): PaymentOption[] {
  const options: PaymentOption[] = [];
  for (const id of ALL_PAYMENT_METHODS) {
    const enabled = config?.[id]?.enabled !== false;
    if (id === 'cod') {
      if (enabled) options.push({ id, mode: 'cod', available: true });
      continue;
    }
    if (id === 'bkash' && enabled && config?.bkash?.payment_type === 'merchant') {
      options.push({ id, mode: 'gateway', available: true });
      continue;
    }
    if (!enabled) {
      options.push({ id, mode: 'manual', available: false, reason: 'disabled' });
    } else if (payment && walletNumber(id, payment) === '') {
      options.push({ id, mode: 'manual', available: false, reason: 'no_number' });
    } else {
      options.push({ id, mode: 'manual', available: true });
    }
  }
  return options;
}

/**
 * Transaction IDs are short uppercase alphanumeric codes (bKash issues 10
 * characters; the other wallets are comparable). Kept deliberately loose so a
 * valid ID is never rejected — the shop still verifies it by hand.
 */
export const TXN_ID_RE = /^[A-Z0-9]{6,20}$/;

export function normalizeTxnId(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

/**
 * Display label for a payment value read back from an order. Unknown values
 * (an older order, a method since removed) are returned unchanged rather than
 * being mislabelled as some other wallet.
 */
export function paymentMethodLabel(method: string, codLabel: string): string {
  if (method === 'cod') return codLabel;
  return isWalletMethod(method) ? walletLabel(method) : method;
}
