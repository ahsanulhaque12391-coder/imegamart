import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { areaLabelBn, areaLabelEn } from '@/lib/areas';
import { deliveryAddress, emptyDraft, loadCheckoutDraft } from '@/lib/checkoutDraft';
import { DHAKA_PLACES, DISTRICTS, OTHER_DISTRICTS, deliveryPlace, isKnownDistrict } from '@/lib/districts';

/**
 * These assertions guard a pricing rule, not a UI detail: public/api/utils/areas.php
 * is generated from the same source, so a zone that changes here changes what
 * the customer is actually charged. Run `node bin/gen-areas.mjs` after editing
 * the source, never edit the generated files.
 */
describe('delivery areas', () => {
  it('offers all 64 districts once, Bengali-alphabetical, with an English name', () => {
    const bn = DISTRICTS.map((d) => d.bn);
    expect(new Set(bn).size).toBe(64);
    expect(bn).toEqual([...bn].sort((a, b) => a.localeCompare(b, 'bn')));
    expect(DISTRICTS.find((d) => d.bn === 'ঢাকা')?.en).toBe('Dhaka');
    expect([isKnownDistrict('ঢাকা'), isKnownDistrict('মঙ্গল')]).toEqual([true, false]);
  });

  it('offers Dhaka city, the six towns around it and every other district, A to Z', () => {
    expect(DHAKA_PLACES.map((p) => p.en)).toEqual(['Dhaka city', 'Ashulia', 'Dhamrai', 'Dohar', 'Keraniganj', 'Nawabganj', 'Savar']);
    const others = OTHER_DISTRICTS.map((p) => p.en);
    expect(others).toHaveLength(63);
    expect(others).toEqual([...others].sort((x, y) => x.localeCompare(y)));
    expect(others).not.toContain('Dhaka');
  });

  it('prices every entry at the zone the server charges it at', () => {
    // Generated from the same source as public/api/utils/areas.php, which orders.php prices from.
    const server = JSON.parse(readFileSync('e2e/fixtures/areas.zones.json', 'utf8')) as Record<string, 'i' | 's' | 'o'>;
    const zone = { i: 'inside_dhaka', s: 'sub_dhaka', o: 'outside_dhaka' } as const;
    for (const place of [...DHAKA_PLACES, ...OTHER_DISTRICTS]) {
      // Same rule as resolveDeliveryZone(): a known id decides, anything else falls back to the district.
      expect(place.zone, place.en).toBe(server[place.value] ? zone[server[place.value]] : place.district === 'ঢাকা' ? 'inside_dhaka' : 'outside_dhaka');
      expect(deliveryPlace(place.value)).toBe(place);
      expect(isKnownDistrict(place.district), place.en).toBe(true);
    }
    // No town the server charges the sub-area rate for is missing from the list.
    expect(Object.keys(server).filter((id) => server[id] === 's').sort()).toEqual(DHAKA_PLACES.slice(1).map((p) => p.value).sort());
    expect([deliveryPlace(''), deliveryPlace('মঙ্গল'), deliveryPlace('dhanmondi-dhaka')]).toEqual([undefined, undefined, undefined]);
  });

  describe('a saved draft', () => {
    const load = (saved: Record<string, string>) => {
      sessionStorage.setItem('imegamart_checkout_draft', JSON.stringify(saved));
      const { area, district, zone } = loadCheckoutDraft();
      sessionStorage.clear();
      return [area, district, zone];
    };
    it('comes back with its place, priced again from the list', () => {
      expect(load({ area: 'savar-dhaka', district: 'ঢাকা', zone: 'sub_dhaka' })).toEqual(['savar-dhaka', 'ঢাকা', 'sub_dhaka']);
      expect(load({ area: 'গাজীপুর', district: 'গাজীপুর', zone: 'inside_dhaka' })).toEqual(['গাজীপুর', 'গাজীপুর', 'outside_dhaka']);
      expect(load({ area: 'dhanmondi-dhaka', district: 'ঢাকা', zone: 'inside_dhaka' })).toEqual(['ঢাকা', 'ঢাকা', 'inside_dhaka']);
    });
    it('asks again when it only says "sub-area", rather than quoting the city rate', () => {
      expect(load({ area: 'ঢাকা', district: 'ঢাকা', zone: 'sub_dhaka' })).toEqual(['', '', '']);
      expect(load({ area: 'মঙ্গল', district: 'মঙ্গল', zone: 'outside_dhaka' })).toEqual(['', '', '']);
    });
  });

  it('puts the selected town in the address, once', () => {
    const address = (typed: string, area: string, more = {}) => deliveryAddress({ ...emptyDraft, address: typed, area, ...more });
    expect(address('House 12, Bank Colony', 'savar-dhaka')).toBe('House 12, Bank Colony, Savar');
    expect(address('বাসা ৭, কলেজ রোড', 'savar-dhaka')).toBe('বাসা ৭, কলেজ রোড, সাভার');
    expect(address('বাসা ৭, সাভার', 'savar-dhaka')).toBe('বাসা ৭, সাভার');
    expect(address('Bank Colony, SAVAR', 'savar-dhaka', { apartment: '3B', postalCode: ' 1340 ' })).toBe('Bank Colony, SAVAR, 3B, Postal: 1340');
    expect(address('House 1', 'keraniganj-dhaka', { postalCode: '1310' })).toBe('House 1, Keraniganj, Postal: 1310');
    // The same letter typed as one character or as two.
    expect(address('আশুলি\u09DFা বাজার', 'ashulia-dhaka')).toBe('আশুলি\u09DFা বাজার');
    // The city and the other districts are in orders.district already.
    expect(address(' বাসা ১ ', 'ঢাকা')).toBe('বাসা ১');
    expect(address('House 2', 'গাজীপুর')).toBe('House 2');
  });

  it('labels a stored area, and adds nothing when it only repeats the district', () => {
    expect([areaLabelEn('dhanmondi-dhaka'), areaLabelBn('savar-dhaka')]).toEqual(['Dhanmondi', 'সাভার']);
    expect(areaLabelBn('নতুন পাড়া')).toBe('নতুন পাড়া'); // a place the customer wrote
    expect([areaLabelEn('গাজীপুর'), areaLabelBn('গাজীপুর'), areaLabelEn('')]).toEqual(['', '', '']);
  });
});
