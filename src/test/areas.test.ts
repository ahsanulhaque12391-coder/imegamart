import { describe, it, expect } from 'vitest';
import { AREAS, findArea, searchAreas, zoneForArea, ALL_DISTRICTS_BN } from '@/lib/areas';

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

  it('fills the district from the area so orders.district keeps its old shape', () => {
    expect(findArea('dhanmondi-dhaka')?.districtBn).toBe('ঢাকা');
    expect(findArea('sylhet-sadar-sylhet')?.districtBn).toBe('সিলেট');
  });
});
