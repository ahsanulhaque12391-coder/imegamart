import type { DeliveryCharges } from '@/types';
import type { DeliveryZone } from './districts';

/** The saved rate for a zone, before free delivery: the same three rates as calculateDeliveryCharge() in order_pricing.php. */
export function zoneRate(charges: DeliveryCharges, zone: DeliveryZone): number {
  return { inside_dhaka: charges.insideDhaka, sub_dhaka: charges.suburbDhaka, outside_dhaka: charges.outsideDhaka }[zone];
}
