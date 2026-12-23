import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { AREAS, areaLabelBn, areaLabelEn } from '@/lib/areas';
import { DHAKA_TOWNS, DISTRICTS, isKnownDistrict } from '@/lib/districts';

/**
 * These assertions guard a pricing rule, not a UI detail: public/api/utils/areas.php
 * is generated from the same source, so a zone that changes here changes what
 * the customer is actually charged. Run `node bin/gen-areas.mjs` after editing
 * the source, never edit the generated files.
 */
describe('delivery areas', () => {
  const server = JSON.parse(readFileSync('e2e/fixtures/areas.zones.json', 'utf8')) as Record<string, 'i' | 's' | 'o'>;

  it('lists all 64 districts once, Bengali-alphabetical, with an English name', () => {
    const bn = DISTRICTS.map((d) => d.bn);
    expect(new Set(bn).size).toBe(64);
    expect(bn).toEqual([...bn].sort((a, b) => a.localeCompare(b, 'bn')));
    expect(DISTRICTS.find((d) => d.bn === 'ঢাকা')?.en).toBe('Dhaka');
    expect([isKnownDistrict('ঢাকা'), isKnownDistrict('মঙ্গল')]).toEqual([true, false]);
  });

  it('knows the names of exactly the areas the server has a rate for', () => {
    expect(Object.keys(AREAS).sort()).toEqual(DISTRICTS.map((d) => d.bn).sort());
    expect(Object.values(AREAS).flatMap((list) => Object.keys(list)).sort()).toEqual(Object.keys(server).sort());
    // The towns that have a rate of their own are the ones the server gives it to.
    expect(DHAKA_TOWNS.map((town) => town.id).sort()).toEqual(Object.keys(server).filter((id) => server[id] === 's').sort());
  });

  it('labels a stored area, and adds nothing when it only repeats the district', () => {
    expect([areaLabelEn('dhanmondi-dhaka'), areaLabelBn('savar-dhaka')]).toEqual(['Dhanmondi', 'সাভার']);
    expect(areaLabelBn('নতুন পাড়া')).toBe('নতুন পাড়া'); // a place the customer wrote
    expect([areaLabelEn('গাজীপুর'), areaLabelBn('গাজীপুর'), areaLabelEn('')]).toEqual(['', '', '']);
  });
});
