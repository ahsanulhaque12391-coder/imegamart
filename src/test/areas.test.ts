import { describe, it, expect } from 'vitest';
import { areaLabelBn, areaLabelEn } from '@/lib/areas';
import { DISTRICTS, isKnownDistrict, zoneInDistrict, zonesForDistrict } from '@/lib/districts';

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

  it('offers the areas order_pricing.php can charge for a district', () => {
    expect(zonesForDistrict('ঢাকা')).toEqual(['inside_dhaka', 'sub_dhaka']);
    expect(zonesForDistrict('গাজীপুর')).toEqual(['outside_dhaka']);
    expect(zonesForDistrict('')).toEqual(['inside_dhaka', 'sub_dhaka', 'outside_dhaka']);
  });

  it('chooses the only area a district has, and leaves Dhaka to the customer', () => {
    expect(zoneInDistrict('গাজীপুর', '')).toBe('outside_dhaka');
    expect(zoneInDistrict('গাজীপুর', 'inside_dhaka')).toBe('outside_dhaka'); // a cheaper pick is never quoted
    expect(zoneInDistrict('ঢাকা', '')).toBe('');
    expect(zoneInDistrict('ঢাকা', 'outside_dhaka')).toBe('');
    expect(zoneInDistrict('ঢাকা', 'sub_dhaka')).toBe('sub_dhaka');
    expect(zoneInDistrict('', 'sub_dhaka')).toBe('sub_dhaka');
  });

  it('labels a stored area, and adds nothing when it only repeats the district', () => {
    expect([areaLabelEn('dhanmondi-dhaka'), areaLabelBn('savar-dhaka')]).toEqual(['Dhanmondi', 'সাভার']);
    expect(areaLabelBn('নতুন পাড়া')).toBe('নতুন পাড়া'); // a place the customer wrote
    expect([areaLabelEn('গাজীপুর'), areaLabelBn('গাজীপুর'), areaLabelEn('')]).toEqual(['', '', '']);
  });
});
