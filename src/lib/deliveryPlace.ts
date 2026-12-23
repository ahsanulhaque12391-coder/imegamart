import type { AreaNames } from './areas';
import type { CheckoutDraft } from './checkoutDraft';
import { findPlace, namesPlace, withoutDistrict, type CityPlace } from './cityMatch';
import type { DeliveryZone } from './districts';

/** The names of all thanas (12 KB), loaded once the checkout is on screen. */
export const loadAreaNames = (): Promise<AreaNames | null> => import('./areas').then((m) => m.AREAS).catch(() => null);

export const placeOf = (city: string, areas: AreaNames | null, guess = true): CityPlace | null => findPlace(city, { areas, guess });

/**
 * The rate this order is shown and charged: the one the customer picked, else the one of
 * the typed city. The address has no say in it. '' = the city is not known and nothing is picked.
 */
export function zoneOf(form: Pick<CheckoutDraft, 'city' | 'picked'>, place: CityPlace | null): DeliveryZone | '' {
  // "Inside Dhaka" is selected until the city is written; an order needs a city.
  return form.picked || place?.zone || (form.city.trim() ? '' : 'inside_dhaka');
}

/**
 * What orders.php prices the delivery from: resolveDeliveryZone() in order_pricing.php
 * charges the area and district it is sent, or a dearer zone. When the customer picked
 * another rate than the place has, or we do not know the place, the city goes along as
 * written, on the side of Dhaka where the customer says it is.
 */
export function orderPlace(form: Pick<CheckoutDraft, 'city'>, place: CityPlace | null, zone: DeliveryZone): Omit<CityPlace, 'zone'> {
  const written = form.city.trim();
  if (place && place.zone === zone) return { area: place.area, district: place.district || written };
  if (zone === 'outside_dhaka') return { area: '', district: written };
  return { area: place && !place.area && place.district === 'ঢাকা' ? '' : written, district: 'ঢাকা' };
}

/**
 * The address as staff and the courier read it: what was typed, then the city unless it
 * is in there already or only repeats orders.district, then the postal code.
 */
export function deliveryAddress(form: Pick<CheckoutDraft, 'city' | 'address' | 'postalCode'>, place: CityPlace | null, district: string, areas: AreaNames | null): string {
  const address = form.address.trim();
  const city = form.city.trim() === district ? '' : withoutDistrict(form.city, district);
  const letters = (text: string) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const written = letters(address).includes(letters(city)) || (Boolean(place?.area) && namesPlace(address, place!, areas));
  const postalCode = form.postalCode.trim();
  return [address, written ? '' : city, postalCode ? `Postal: ${postalCode}` : ''].filter(Boolean).join(', ');
}
