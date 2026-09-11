/**
 * Public payment config fetcher
 * Returns bKash payment_type (number vs merchant) for checkout flow decisions
 */

interface PaymentGatewayConfig {
  enabled: boolean;
  payment_type: 'number' | 'merchant';
}

let cachedConfig: Record<string, PaymentGatewayConfig> | null = null;
let cacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 min

export async function getPaymentGatewayConfig(): Promise<Record<string, PaymentGatewayConfig>> {
  if (cachedConfig && Date.now() - cacheTime < CACHE_TTL) {
    return cachedConfig;
  }

  try {
    const res = await fetch('/api/courier/payment.php?public=1');
    const data = await res.json();
    if (data.success && data.data) {
      cachedConfig = data.data;
      cacheTime = Date.now();
      return cachedConfig!;
    }
  } catch {
    // fallback
  }

  return cachedConfig || {};
}

export async function getBkashPaymentType(): Promise<'number' | 'merchant'> {
  const config = await getPaymentGatewayConfig();
  return config.bkash?.payment_type || 'number';
}

export function isBkashMerchantMode(config: Record<string, PaymentGatewayConfig>): boolean {
  return config.bkash?.enabled === true && config.bkash?.payment_type === 'merchant';
}
