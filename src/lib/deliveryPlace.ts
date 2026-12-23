import type { AreaNames } from './areas';
import type { CheckoutDraft } from './checkoutDraft';
import { findPlace, namesPlace, withoutDistrict, type CityPlace } from './cityMatch';
import { DELIVERY_ZONES, type DeliveryZone } from './districts';

/** The names of all thanas (12 KB), loaded once the checkout is on screen. */
export const loadAreaNames = (): Promise<AreaNames | null> => import('./areas').then((m) => m.AREAS).catch(() => null);

type PlaceFields = Pick<CheckoutDraft, 'city' | 'address' | 'postalCode'>;

export function placeOf(form: PlaceFields, areas: AreaNames | null, guess = true): CityPlace | null {
  return findPlace(form.city, { areas, address: form.address, postalCode: form.postalCode, guess });
}

/**
 * The rate this order is shown and charged: the city's, or a dearer one the customer
 * picked. The same rule as resolveDeliveryZone() in order_pricing.php, so the total on
 * the page is the total of the order. '' = the city is not known and nothing is picked.
 */
export function zoneOf(form: Pick<CheckoutDraft, 'city' | 'picked'>, place: CityPlace | null): DeliveryZone | '' {
  if (place) return isDearer(form.picked, place.zone) ? form.picked : place.zone;
  // Like Alloy, "Inside Dhaka" is selected until the city is written; an order needs a city.
  return form.picked || (form.city.trim() ? '' : 'inside_dhaka');
}

function isDearer(picked: DeliveryZone | '', zone: DeliveryZone): picked is DeliveryZone {
  return picked !== '' && DELIVERY_ZONES.indexOf(picked) > DELIVERY_ZONES.indexOf(zone);
}

/** The rates to choose from. A town around Dhaka has its own instead of the city's; one that is too cheap for the city cannot be chosen. */
export function ratesFor(place: CityPlace | null): { zone: DeliveryZone; available: boolean }[] {
  return [
    { zone: place?.zone === 'sub_dhaka' ? 'sub_dhaka' : 'inside_dhaka', available: place?.zone !== 'outside_dhaka' },
    { zone: 'outside_dhaka', available: true },
  ];
}

/** What orders.php prices the delivery from. A city we do not know, or not where the customer says it is, goes along as written. */
export function orderPlace(form: Pick<CheckoutDraft, 'city'>, place: CityPlace | null, zone: DeliveryZone): Omit<CityPlace, 'zone'> {
  const written = form.city.trim();
  if (place && place.zone === zone) return { area: place.area, district: place.district || written };
  return zone === 'outside_dhaka' ? { area: '', district: written } : { area: written, district: 'ঢাকা' };
}

/**
 * The address as staff and the courier read it: what was typed, then the city unless it
 * is in there already or only repeats orders.district, then the postal code.
 */
export function deliveryAddress(form: PlaceFields, place: CityPlace | null, district: string, areas: AreaNames | null): string {
  const address = form.address.trim();
  const city = form.city.trim() === district ? '' : withoutDistrict(form.city, district);
  const letters = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const written = letters(address).includes(letters(city)) || (Boolean(place?.area) && namesPlace(address, place!, areas));
  const postalCode = form.postalCode.trim();
  return [address, written ? '' : city, postalCode ? `Postal: ${postalCode}` : ''].filter(Boolean).join(', ');
}
