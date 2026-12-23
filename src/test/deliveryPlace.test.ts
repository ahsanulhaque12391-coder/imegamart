import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { AREAS } from '@/lib/areas';
import { findPlace } from '@/lib/cityMatch';
import { deliveryAddress, orderPlace, placeOf, ratesFor, zoneOf } from '@/lib/deliveryPlace';
import type { DeliveryZone } from '@/lib/districts';

/** A typed city decides the delivery charge, so what people write has to end at the rate the server charges. */
const zones = { i: 'inside_dhaka', s: 'sub_dhaka', o: 'outside_dhaka' } as const;
const server = JSON.parse(readFileSync('e2e/fixtures/areas.zones.json', 'utf8')) as Record<string, keyof typeof zones>;
const find = (city: string, more = {}) => findPlace(city, { areas: AREAS, ...more });

describe('findPlace: which rate a typed city is', () => {
  it('gives every one of the 605 areas the rate the server has for it, in both scripts', () => {
    const unsure: string[] = [];
    for (const [district, list] of Object.entries(AREAS)) {
      for (const [id, names] of Object.entries(list)) {
        for (const name of names) {
          const alone = find(name);
          if (alone) expect(alone.zone, name).toBe(zones[server[id]]); else unsure.push(names[0]);
          expect(find(`${name}, ${district}`)?.zone, `${name}, ${district}`).toBe(zones[server[id]]);
        }
      }
    }
    // Dhaka shares these names with other towns: alone they decide nothing.
    expect([...new Set(unsure)].sort()).toEqual(['Airport', 'Bijoynagar', 'Cantonment', 'Chawkbazar', 'Gabtali', 'Islampur', 'Kotwali', 'Nawabganj', 'New Market', 'Shahjadpur']);
  });

  it.each([
    ['ঢাকা', 'inside_dhaka', 'Dhaka, dhaka city, DHAKA-1216, dhk, Daka, ঢাকা, ঢাকা সিটি, Old Dhaka, Mirpur, mirpur 10, মিরপুর, Meerpur, Uttara, Uttora, uttara sector 14, উত্তরা, Mohammodpur, ধানমণ্ডি, Gulsan 2, Bashundhara R/A, বসুন্ধরা, Khilgao, Jatra bari, যাত্রাবাড়ি, Motijhil, Mogbazar, Kalyanpur, Dhaka Cantonment'],
    ['savar-dhaka', 'sub_dhaka', 'Savar, savar, SAVAR DHAKA, Shavar, Sabhar, Saver, সাভার, Savar cantonment, Hemayetpur, Amin Bazar'],
    ['ashulia-dhaka', 'sub_dhaka', 'Ashulia, Asulia, Ashuliya, আশুলিয়া, আশুলি\u09DFা, Baipail'],
    ['keraniganj-dhaka', 'sub_dhaka', 'Keraniganj, Keranigonj, South Keraniganj, কেরানীগঞ্জ, কেরানিগঞ্জ, কেরাণীগঞ্জ, Jinjira'],
    ['dhamrai-dhaka', 'sub_dhaka', 'Dhamrai, Dhamray, ধামরাই'],
    ['dohar-dhaka', 'sub_dhaka', 'Dohar, দোহার'],
    ['চট্টগ্রাম', 'outside_dhaka', 'Chattogram, Chittagong, chitagong, CTG, চট্টগ্রাম, চট্রগ্রাম, চিটাগাং, Chittagong Cantonment'],
    ['গাজীপুর', 'outside_dhaka', 'Gazipur, Gajipur, গাজীপুর, গাজিপুর, Gazipur Dhaka, Tongi, Tongi Dhaka, টংগী, Board Bazar'],
    ['নারায়ণগঞ্জ', 'outside_dhaka', 'Narayanganj, Narayongonj, নারায়নগঞ্জ, N.Ganj, Siddirgonj Narayanganj, Fatullah'],
    ['কুমিল্লা', 'outside_dhaka', 'Cumilla, Comilla, comila, কুমিল্লা'],
    ['কক্সবাজার', 'outside_dhaka', "Cox's Bazar, Cox’s bazar, coxsbazar, Cox bazar, কক্স বাজার, Teknaf"],
    ['বগুড়া', 'outside_dhaka', 'Bogura, Bogra, বগুড়া, বগুরা'],
    ['বরিশাল', 'outside_dhaka', 'Barishal, Barisal, Borishal'],
    ['যশোর', 'outside_dhaka', 'Jashore, Jessore, Joshor'],
    ['ব্রাহ্মণবাড়িয়া', 'outside_dhaka', 'Brahmanbaria, Bramonbaria, B.Baria, B-baria, ব্রাহ্মনবাড়িয়া'],
    ['চাঁপাইনবাবগঞ্জ', 'outside_dhaka', 'Chapainawabganj, Chapai Nawabganj, Chapai, চাপাই নবাবগঞ্জ'],
    ['লক্ষ্মীপুর', 'outside_dhaka', 'Lakshmipur, Laxmipur, Luxmipur, লক্ষীপুর'],
    ['ফেনী', 'outside_dhaka', 'Feni, ফেনী, ফেনি'],
    ['মৌলভীবাজার', 'outside_dhaka', 'Moulvibazar, Moulvi bazar, Maulvibazar, Sreemangal'],
  ])('%s: %s', (where, zone, spellings) => {
    for (const city of spellings.split(', ')) {
      const place = find(city);
      expect(place?.zone, city).toBe(zone);
      expect([place?.district, place?.area], city).toContain(where);
    }
  });

  it('takes the district for the place when a name is in two', () => {
    expect(find('Mirpur, Kushtia')).toMatchObject({ district: 'কুষ্টিয়া', zone: 'outside_dhaka' });
    expect(find('Nawabganj, Dhaka')).toMatchObject({ area: 'nawabganj-dhaka', zone: 'sub_dhaka' });
    expect(find('Nawabganj, Dinajpur')).toMatchObject({ district: 'দিনাজপুর', zone: 'outside_dhaka' });
    expect(find('Kaliganj')).toEqual({ area: '', district: '', zone: 'outside_dhaka' }); // four of them, none near Dhaka
    expect(find('Kazipara')?.zone).toBe('inside_dhaka');
    expect(find('Kajipur')).toMatchObject({ district: 'সিরাজগঞ্জ', zone: 'outside_dhaka' });
  });

  it('is not sure about anything else, so that the customer picks', () => {
    for (const city of ['', ' ', 'Kalibari', 'Rampur', 'Village', 'Colony', 'College Road', 'Sadar', 'বাজার', 'Bangladesh', '01712345678', 'asdf']) expect(find(city), city).toBeNull();
  });

  it('reads the town in the address or the postal code when the city is only "Dhaka", or unknown', () => {
    const at = (address: string, postalCode = '', city = 'Dhaka') => { const p = find(city, { address, postalCode }); return p && [p.area || p.district, p.zone]; };
    expect(at('House 7, College Road, Savar')).toEqual(['savar-dhaka', 'sub_dhaka']);
    expect(at('বাসা ৭, কলেজ রোড, সাভার, ঢাকা-১৩৪০')).toEqual(['savar-dhaka', 'sub_dhaka']);
    expect(at('house 7 college road savar')).toEqual(['savar-dhaka', 'sub_dhaka']);
    expect(at('House 4, Tongi, Gazipur')).toEqual(['গাজীপুর', 'outside_dhaka']);
    expect(at('Bank Colony', '১৩৪০')).toEqual(['ঢাকা', 'sub_dhaka']);
    expect(at('House 4, Kalibari', '3500', 'Kalibari')).toEqual(['', 'outside_dhaka']);
    // A road, a bus counter or a building named after a town is not that town.
    for (const address of ['Shop 12, Chittagong Road', 'House 3, Savar Road', 'Savar bus counter, Gabtoli', 'Faridpur Bhaban, Motijheel', '12 Nawabganj, Lalbagh', '']) expect(at(address), address).toEqual(['ঢাকা', 'inside_dhaka']);
    // What the city says itself is stronger.
    expect(at('Lane 3, Savar', '1340', 'Mirpur')).toEqual(['mirpur-dhaka', 'inside_dhaka']);
  });

  it('works for districts and the towns around Dhaka before the long list has loaded', () => {
    expect(['Dhaka', 'Savar', 'Comilla', 'Mirpur'].map((city) => findPlace(city)?.zone)).toEqual(['inside_dhaka', 'sub_dhaka', 'outside_dhaka', undefined]);
  });
});

describe('what the page shows is what the server charges', () => {
  /** resolveDeliveryZone() in order_pricing.php. */
  const charged = (area: string, district: string, zone: string) => {
    const nearToFar = ['inside_dhaka', 'sub_dhaka', 'outside_dhaka'];
    const own = server[area] ? zones[server[area]] : district === 'ঢাকা' ? 'inside_dhaka' : 'outside_dhaka';
    return nearToFar[Math.max(nearToFar.indexOf(own), nearToFar.indexOf(zone))];
  };
  const order = (address: string, city: string, picked: DeliveryZone | '' = '', postalCode = '') => {
    const form = { address, city, postalCode, picked };
    const place = placeOf(form, AREAS);
    const zone = zoneOf(form, place);
    if (!zone) return 'the customer picks';
    const { area, district } = orderPlace(form, place, zone);
    expect(charged(area, district, zone), city).toBe(zone);
    return [zone, area, district, deliveryAddress(form, place, district, AREAS)];
  };

  it('sends the thana and the district, and writes the city into the address once', () => {
    expect(order('House 7, College Road', 'Savar')).toEqual(['sub_dhaka', 'savar-dhaka', 'ঢাকা', 'House 7, College Road, Savar']);
    expect(order('বাসা ৭, কলেজ রোড, সাভার', 'Savar')).toEqual(['sub_dhaka', 'savar-dhaka', 'ঢাকা', 'বাসা ৭, কলেজ রোড, সাভার']);
    expect(order('Bank Colony, SAVAR', 'savar, Dhaka', '', ' 1340 ')).toEqual(['sub_dhaka', 'savar-dhaka', 'ঢাকা', 'Bank Colony, SAVAR, Postal: 1340']);
    expect(order('House 5', 'Sreepur, Gazipur')).toEqual(['outside_dhaka', 'sreepur-gazipur', 'গাজীপুর', 'House 5, Sreepur']);
    expect(order('House 5', 'Mirpur, Dhaka-1216')).toEqual(['inside_dhaka', 'mirpur-dhaka', 'ঢাকা', 'House 5, Mirpur']);
    // The district stands beside the address on every screen, on the label and in the message.
    expect(order(' House 5 ', 'Dhaka city')).toEqual(['inside_dhaka', '', 'ঢাকা', 'House 5']);
    expect(order('House 5', 'Comilla')).toEqual(['outside_dhaka', '', 'কুমিল্লা', 'House 5']);
    expect(order('House 5', 'Kaliganj')).toEqual(['outside_dhaka', '', 'Kaliganj', 'House 5']);
  });

  it('asks about a city it does not know, and takes the answer', () => {
    expect(order('House 5', 'Kalibari')).toBe('the customer picks');
    expect(order('House 5', 'Kalibari', 'inside_dhaka')).toEqual(['inside_dhaka', 'Kalibari', 'ঢাকা', 'House 5, Kalibari']);
    expect(order('House 5', 'Kalibari', 'outside_dhaka')).toEqual(['outside_dhaka', '', 'Kalibari', 'House 5']);
  });

  it('honours a dearer pick and never a cheaper one', () => {
    expect(order('House 5', 'Mirpur', 'outside_dhaka')).toEqual(['outside_dhaka', '', 'Mirpur', 'House 5']); // the one in Kushtia
    expect(order('House 5', 'Chattogram', 'inside_dhaka')).toEqual(['outside_dhaka', '', 'চট্টগ্রাম', 'House 5']);
    expect(order('House 5', 'Savar', 'inside_dhaka')).toEqual(['sub_dhaka', 'savar-dhaka', 'ঢাকা', 'House 5, Savar']);
  });

  it('offers two rates: the sub-area takes the place of the city, a too cheap one is off', () => {
    const offered = (city: string) => ratesFor(find(city)).map((rate) => `${rate.zone}${rate.available ? '' : ' (off)'}`);
    expect(offered('')).toEqual(['inside_dhaka', 'outside_dhaka']);
    expect(offered('Kalibari')).toEqual(['inside_dhaka', 'outside_dhaka']);
    expect(offered('Uttara')).toEqual(['inside_dhaka', 'outside_dhaka']);
    expect(offered('Savar')).toEqual(['sub_dhaka', 'outside_dhaka']);
    expect(offered('Sylhet')).toEqual(['inside_dhaka (off)', 'outside_dhaka']);
    // Nothing written yet: Inside Dhaka is selected, as on Alloy.
    expect([zoneOf({ city: '', picked: '' }, null), zoneOf({ city: '', picked: 'outside_dhaka' }, null)]).toEqual(['inside_dhaka', 'outside_dhaka']);
  });
});
