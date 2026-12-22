import { describe, it, expect } from 'vitest';
import {
  AREAS, findArea, searchAreas, zoneForArea, zoneForDistrict, chargedZone,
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
    // Savar is Dhaka district even though it is charged the outside rate, so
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

  it('prices a hand-written thana by district, the way order_pricing.php does', () => {
    // isDhakaDistrictServer(): Dhaka district is the city rate, everything
    // else is not. Coarser than the thana rule on purpose — it is the only
    // thing left when the thana is a name we do not have.
    expect(zoneForDistrict('ঢাকা')).toBe('inside_dhaka');
    expect(zoneForDistrict('গাজীপুর')).toBe('outside_dhaka');
    expect(zoneForDistrict('')).toBe('outside_dhaka');
  });

  it('charges only Dhaka city thanas the inside-Dhaka rate', () => {
    for (const id of ['dhanmondi-dhaka', 'gulshan-dhaka', 'mirpur-dhaka', 'uttara-east-dhaka', 'badda-dhaka']) {
      expect(zoneForArea(id)).toBe('inside_dhaka');
    }
  });

  it('treats the Dhaka sub-city upazilas as outside Dhaka', () => {
    // The store owner's rule, matching how BD couriers actually price these.
    for (const id of ['savar-dhaka', 'ashulia-dhaka', 'dhamrai-dhaka', 'keraniganj-dhaka', 'nawabganj-dhaka', 'dohar-dhaka']) {
      expect(findArea(id)?.district).toBe('Dhaka');
      expect(zoneForArea(id)).toBe('outside_dhaka');
    }
    // Tongi is Gazipur, not Dhaka city, however close it feels.
    expect(zoneForArea('tongi-gazipur')).toBe('outside_dhaka');
  });

  it('quotes the zone orders.php charges: a dearer pick is honoured, a cheaper one never', () => {
    // resolveDeliveryZone() in order_pricing.php applies the same three rules.
    expect(chargedZone('savar-dhaka', 'ঢাকা', 'inside_dhaka')).toBe('outside_dhaka');
    expect(chargedZone('dhanmondi-dhaka', 'ঢাকা', 'outside_dhaka')).toBe('outside_dhaka');
    expect(chargedZone('dhanmondi-dhaka', 'ঢাকা', 'inside_dhaka')).toBe('inside_dhaka');
    // A typed place: the district decides the floor.
    expect(chargedZone('Somewhere new', 'ঢাকা', 'inside_dhaka')).toBe('inside_dhaka');
    expect(chargedZone('Somewhere new', 'গাজীপুর', 'inside_dhaka')).toBe('outside_dhaka');
    expect(chargedZone('dhanmondi-dhaka', 'ঢাকা', '')).toBe('');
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
