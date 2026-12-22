import { describe, it, expect } from 'vitest';
import {
  AREAS, findArea, searchAreas, zoneForArea, zoneInDistrict, zonesForDistrict,
  areasInDistrict, isKnownDistrict, areaLabelBn, areaLabelEn, ALL_DISTRICTS_BN, DISTRICTS,
} from '@/lib/areas';

/**
 * These assertions guard a pricing rule, not a UI detail: public/api/utils/areas.php
 * is generated from the same source, so a zone that changes here changes what
 * the customer is actually charged. Run `node bin/gen-areas.mjs` after editing
 * the source, never edit the generated files.
 */
describe('delivery areas', () => {
  it('covers every district with a unique id per area', () => {
    expect(ALL_DISTRICTS_BN).toHaveLength(64);
    expect(AREAS.length).toBeGreaterThan(500);
    expect(new Set(AREAS.map((a) => a.id)).size).toBe(AREAS.length);
  });

  it('offers every district to the picker, Bengali-alphabetical', () => {
    expect(DISTRICTS).toHaveLength(ALL_DISTRICTS_BN.length);
    expect(new Set(DISTRICTS.map((d) => d.bn))).toEqual(new Set(ALL_DISTRICTS_BN));
    const bn = DISTRICTS.map((d) => d.bn);
    expect(bn).toEqual([...bn].sort((a, b) => a.localeCompare(b, 'bn')));
    // Both scripts, because the picker is read in one and searched in the other.
    expect(DISTRICTS.find((d) => d.bn === 'ঢাকা')?.en).toBe('Dhaka');
  });

  it('scopes the thana list to its district, and nothing else', () => {
    const dhaka = areasInDistrict('ঢাকা');
    expect(dhaka.every((a) => a.districtBn === 'ঢাকা')).toBe(true);
    expect(dhaka.map((a) => a.id)).toContain('dhanmondi-dhaka');
    // Savar is Dhaka district even though it is charged the sub-area rate, so
    // it has to appear in the list a Dhaka customer is shown.
    expect(dhaka.map((a) => a.id)).toContain('savar-dhaka');
    expect(areasInDistrict('খুলনা').map((a) => a.id)).not.toContain('dhanmondi-dhaka');
    // Every area is reachable through exactly one district.
    const total = ALL_DISTRICTS_BN.reduce((n, d) => n + areasInDistrict(d).length, 0);
    expect(total).toBe(AREAS.length);
    // An unknown district is empty rather than a crash.
    expect(areasInDistrict('মঙ্গল')).toEqual([]);
    expect(isKnownDistrict('ঢাকা')).toBe(true);
    expect(isKnownDistrict('মঙ্গল')).toBe(false);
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

  it('charges only Dhaka city thanas the inside-Dhaka rate', () => {
    for (const id of ['dhanmondi-dhaka', 'gulshan-dhaka', 'mirpur-dhaka', 'uttara-east-dhaka', 'badda-dhaka']) {
      expect(zoneForArea(id)).toBe('inside_dhaka');
    }
  });

  it('gives the Dhaka sub-area its own zone', () => {
    // The store owner's rule, matching how BD couriers actually price these.
    for (const id of ['savar-dhaka', 'ashulia-dhaka', 'dhamrai-dhaka', 'keraniganj-dhaka', 'nawabganj-dhaka', 'dohar-dhaka']) {
      expect(findArea(id)?.district).toBe('Dhaka');
      expect(zoneForArea(id)).toBe('sub_dhaka');
    }
    expect(AREAS.filter((a) => a.zone === 'sub_dhaka')).toHaveLength(6);
    // Tongi is Gazipur, not Dhaka city, however close it feels.
    expect(zoneForArea('tongi-gazipur')).toBe('outside_dhaka');
  });

  it('charges the higher rate for an unknown area rather than guessing low', () => {
    expect(zoneForArea('')).toBe('outside_dhaka');
    expect(zoneForArea('not-a-real-thana')).toBe('outside_dhaka');
  });

  it('finds areas by English, Bengali and district in either script', () => {
    const ids = (q: string) => searchAreas(q).map((a) => a.id);
    expect(ids('dhan')).toContain('dhanmondi-dhaka');
    expect(ids('ধানম')).toContain('dhanmondi-dhaka');
    expect(ids('Gulshan')).toContain('gulshan-dhaka');
    expect(ids('কক্সবাজার')).toContain('cox-s-bazar-sadar-cox-s-bazar');
    expect(searchAreas('')).toEqual([]);
  });

  it('ranks an exact thana name above a neighbourhood that merely starts with it', () => {
    // "dhanmondi" must not land on "Dhanmondi 27".
    expect(searchAreas('dhanmondi')[0]?.id).toBe('dhanmondi-dhaka');
    expect(searchAreas('ধানমন্ডি')[0]?.id).toBe('dhanmondi-dhaka');
    expect(searchAreas('mirpur')[0]?.id).toBe('mirpur-dhaka');
  });

  it('resolves the neighbourhoods people type instead of a thana name', () => {
    const bashundhara = searchAreas('bashundhara')[0];
    expect(bashundhara?.id).toBe('bashundhara-r-a-dhaka');
    expect(bashundhara?.parent).toBe('Vatara');
    expect(bashundhara?.zone).toBe('inside_dhaka');
  });

  it('labels a stored area, and adds nothing when it only repeats the district', () => {
    expect(areaLabelEn('dhanmondi-dhaka')).toBe('Dhanmondi');
    expect(areaLabelBn('নতুন পাড়া')).toBe('নতুন পাড়া'); // a place the customer wrote
    expect([areaLabelEn('গাজীপুর'), areaLabelBn('গাজীপুর'), areaLabelEn('')]).toEqual(['', '', '']);
  });

  it('fills the district from the area so orders.district keeps its old shape', () => {
    expect(findArea('dhanmondi-dhaka')?.districtBn).toBe('ঢাকা');
    expect(findArea('sylhet-sadar-sylhet')?.districtBn).toBe('সিলেট');
  });
});
