/**
 * Knows a typed city, so that the city decides the delivery charge.
 *
 * The checkout asks for "City" in free text, as on Shopify. People write it in two
 * scripts and many spellings (Comilla, Cumilla, কুমিল্লা), with the thana ("Sreepur,
 * Gazipur") or with the division ("Gazipur, Dhaka"). findPlace() says which place it
 * is; null means "not sure", and then the customer picks the rate.
 *
 * The shop never depends on it: orders.php prices the area it is sent from its own
 * list (order_pricing.php), and what is found here is on screen before the order.
 */
import type { AreaNames } from './areas';
import { DHAKA_TOWNS, DISTRICTS, districtLabelEn, type DeliveryZone } from './districts';

export interface CityPlace {
  /** An id areas.php knows, or '' when only the district is known. */
  area: string;
  /** Bengali name, as orders.district stores it; '' when several districts have a place of this name. */
  district: string;
  zone: DeliveryZone;
}

const DHAKA = 'ঢাকা';

/** What else people call a district, or a well-known place in it that is no thana. */
const ALSO_DISTRICT: Record<string, string> = {
  ঢাকা: 'dacca daka dhk',
  চট্টগ্রাম: 'chittagong ctg chatgaon agrabad halishahar চিটাগাং চিটাগং চাটগাঁ আগ্রাবাদ হালিশহর',
  যশোর: 'jessore যশোহর',
  বগুড়া: 'bogra',
  সিলেট: 'silet',
  টাঙ্গাইল: 'টাংগাইল',
  ব্রাহ্মণবাড়িয়া: 'b-baria বি-বাড়িয়া',
  চাঁপাইনবাবগঞ্জ: 'chapai চাঁপাই',
  লক্ষ্মীপুর: 'laxmipur lokkhipur লক্ষীপুর',
  রাজশাহী: 'rajshai',
  নোয়াখালী: 'nowakhali maijdee মাইজদী',
  নওগাঁ: 'nowgaon',
  নারায়ণগঞ্জ: 'n-ganj chashara kanchpur চাষাঢ়া কাঁচপুর',
  গাজীপুর: 'konabari boardbazar mawna কোনাবাড়ী বোর্ডবাজার মাওনা',
};

/** Places in the towns around Dhaka that people write instead of the town. */
const ALSO_TOWN: Record<string, string> = {
  'savar-dhaka': 'hemayetpur aminbazar jahangirnagar birulia tetuljhora হেমায়েতপুর আমিনবাজার জাহাঙ্গীরনগর বিরুলিয়া',
  'ashulia-dhaka': 'baipail jamgora zirabo depz বাইপাইল জামগড়া জিরাবো',
  'keraniganj-dhaka': 'jinjira zinzira zinjira jinzira hasnabad ruhitpur kalatia জিনজিরা জিঞ্জিরা হাসনাবাদ রুহিতপুর কলাতিয়া',
  'dohar-dhaka': 'joypara জয়পাড়া',
  'dhamrai-dhaka': 'kalampur কালামপুর',
};

/** Neighbourhoods in the city, next to the thanas in areas.ts. */
const ALSO_CITY = 'bashundhara basundhara kallyanpur kalyanpur gabtoli paikpara kachukhet ibrahimpur manikdi matikata lalmatia rayerbazar shekhertek basila bosila hatirpool '
  + 'kathalbagan katabon nilkhet palashi bakshibazar kawranbazar karwanbazar banglamotor kakrail siddheswari bijoynagar fakirapool arambagh kamalapur gopibagh tikatuli '
  + 'narinda sadarghat nawabpur babubazar islampur shahjadpur nadda natunbazar notunbazar kalachandpur nakhalpara monipuripara goran nandipara madartek meradia dholaipar '
  + 'dholpur donia shonirakhra rayerbagh ashkona kawla azampur abdullahpur diabari kamarpara puranadhaka '
  + 'বসুন্ধরা কল্যাণপুর গাবতলী পাইকপাড়া কচুক্ষেত ইব্রাহিমপুর মানিকদী মাটিকাটা লালমাটিয়া রায়েরবাজার বসিলা হাতিরপুল কাঁঠালবাগান নীলক্ষেত কারওয়ানবাজার বাংলামোটর '
  + 'কাকরাইল বিজয়নগর ফকিরাপুল আরামবাগ কমলাপুর গোপীবাগ সদরঘাট ইসলামপুর শাহজাদপুর নতুনবাজার নাখালপাড়া গোড়ান মাদারটেক ধোলাইপাড় দনিয়া শনিরআখড়া রায়েরবাগ '
  + 'আজমপুর আব্দুল্লাহপুর পুরানঢাকা';

/** Names (by their sound) that mean the one in Dhaka, although Kushtia has a Mirpur and Magura a Mohammadpur too. */
const MEANS_DHAKA = new Set(['mirpur', 'mohammadpur', 'uttara', 'মিরপুর', 'মোহাম্মদপুর', 'উত্তরা'].map(sound));

/** Every town has one: these say nothing until "Dhaka" or another district is written as well. */
const EVERYWHERE = wordSet('airport cantonment newmarket kotwali nawabganj বিমানবন্দর ক্যান্টনমেন্ট নিউমার্কেট কোতোয়ালী নবাবগঞ্জ');

/** Words of an address that name no place. */
const FILLER = wordSet('sadar city district zila zilla upazila upozila thana town division bazar bazaar road para north south east west bangladesh bd '
  + 'সদর শহর সিটি জেলা উপজেলা থানা বিভাগ বাজার রোড পাড়া বাংলাদেশ');

/** Lower case and nothing but letters: "Cox's Bazar" → coxsbazar. */
function squash(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}]+/gu, '');
}

function wordSet(list: string): Set<string> {
  return new Set(list.split(' ').map(squash));
}

/** The words of a text, squashed. "Cox's" is one word. */
function wordsOf(text: string): string[] {
  return text.replace(/['’`]/g, '').split(/[^\p{L}\p{M}]+/u).map(squash).filter(Boolean);
}

/** How a squashed name sounds: Comilla = Cumilla, Barisal = Barishal, গাজিপুর = গাজীপুর. "-pur" and "-para" stay apart. */
function sound(name: string): string {
  return name
    .replace(/g[aou]n[jgz]$/, 'ganj').replace(/gao$/, 'gaon').replace(/p[uo]+r$/, 'pUr').replace(/পুর$/, 'পUর')
    .replace(/chh?/g, 'C').replace(/ck|[cq]/g, 'k').replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/z/g, 'j').replace(/v/g, 'b')
    .replace(/([aeiou])w(?=[aeiou])/g, '$1b').replace(/w/g, '')
    .replace(/([bcdfgjklmnprst])h/g, '$1')
    .replace(/[aeiouy]+/g, 'a')
    .replace(/\u0981|\u09cd|\u200c|\u200d/g, '').replace(/[\u09a1\u09a2]\u09bc/g, 'র').replace(/\u09af\u09bc/g, '')
    .replace(/ণ/g, 'ন').replace(/[শষ]/g, 'স').replace(/য/g, 'জ').replace(/ৎ/g, 'ত').replace(/ঙ/g, 'ং')
    .replace(/(?:[\u0985-\u0994]|[\u09be-\u09cc])+/g, 'া')
    .replace(/(.)\1+/gu, '$1')
    .replace(/[aা]$/, '');
}

/** How many letters separate two sounds; more than `max` is just "more". */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** What a name says, strongest first: "Gazipur, Dhaka" is Gazipur, "Savar, Dhaka" is Savar. */
enum Kind { District, Town, City, Thana, Dhaka }
interface Known { kind: Kind; place: CityPlace }
type Names = Map<string, Known[]>;
interface Index {
  exact: Names;
  bySound: Names;
  /** Sounds a misspelling may be taken for: districts, the towns around Dhaka and the thanas of the city. */
  likely: Names;
}

const isInDhaka = (known: Known) => known.kind === Kind.Town || known.kind === Kind.City;

function put(names: Names, key: string, known: Known): void {
  const list = names.get(key);
  if (!list) names.set(key, [known]);
  else if (!list.includes(known)) list.push(known);
}

function buildIndex(areas: AreaNames | null): Index {
  const index: Index = { exact: new Map(), bySound: new Map(), likely: new Map() };
  /** Very short sounds have too many neighbours: those names have to be written as they are. */
  const telling = (key: string) => key.length >= (/[a-z]/.test(key) ? 4 : 3);
  const add = (kind: Kind, place: CityPlace, names: string[]) => {
    const known: Known = { kind, place };
    for (const name of names.map(squash)) {
      const key = sound(name);
      put(index.exact, name, known);
      if (telling(key)) put(index.bySound, key, known);
      if (kind !== Kind.Thana && key.length >= 6) put(index.likely, key, known);
    }
    return known;
  };

  const also: [Known, string | undefined][] = [];
  for (const { en, bn } of DISTRICTS) {
    also.push([bn === DHAKA
      ? add(Kind.Dhaka, { area: '', district: bn, zone: 'inside_dhaka' }, [en, bn])
      : add(Kind.District, { area: '', district: bn, zone: 'outside_dhaka' }, [en, bn]), ALSO_DISTRICT[bn]]);
  }
  for (const { id, en, bn } of DHAKA_TOWNS) {
    also.push([add(Kind.Town, { area: id, district: DHAKA, zone: 'sub_dhaka' }, [en, bn]), ALSO_TOWN[id]]);
  }
  for (const [district, list] of Object.entries(areas ?? {})) {
    const own = [district, districtLabelEn(district), 'Ctg'];
    for (const [id, names] of Object.entries(list)) {
      if (DHAKA_TOWNS.some((town) => town.id === id)) continue;
      // "Mirpur Kushtia" is written "Mirpur" there, "Uttara East" is written "Uttara".
      const short = names
        .map((name) => own.reduce((rest, word) => rest.replace(word, ''), name).replace(/ (East|West|পূর্ব|পশ্চিম)$/, '').trim())
        .filter((name) => !names.includes(name) && !FILLER.has(squash(name)));
      if (district !== DHAKA) add(Kind.Thana, { area: id, district, zone: 'outside_dhaka' }, [...names, ...short]);
      else {
        add(Kind.City, { area: id, district, zone: 'inside_dhaka' }, names);
        if (short.length) add(Kind.City, { area: '', district, zone: 'inside_dhaka' }, short);
      }
    }
  }
  also.push([{ kind: Kind.City, place: { area: '', district: DHAKA, zone: 'inside_dhaka' } }, ALSO_CITY]);
  // Last, because such a name gives way to a listed place that sounds like it: Basila is not Basail.
  for (const [known, names] of also) {
    for (const name of names?.split(' ').map(squash) ?? []) {
      const key = sound(name);
      put(index.exact, name, known);
      if (telling(key) && (index.bySound.get(key) ?? []).every((k) => k.place.zone === known.place.zone)) put(index.bySound, key, known);
    }
  }
  return index;
}

const indexes = new Map<AreaNames | null, Index>();
function indexOf(areas: AreaNames | null): Index {
  let index = indexes.get(areas);
  if (!index) indexes.set(areas, index = buildIndex(areas));
  return index;
}

/** The names a misspelled one is closest to: one letter off, or two in a long name. */
function nearest(key: string, names: Names): Known[] {
  if (key.length < 6) return [];
  let hits: Known[] = [];
  let best = key.length >= 9 ? 2 : 1;
  for (const [other, known] of names) {
    if (other[0] !== key[0] || other.endsWith('Ur') !== key.endsWith('Ur')) continue;
    const off = distance(key, other, best);
    if (off > best) continue;
    hits = off < best ? known : [...hits, ...known];
    best = off;
  }
  return hits;
}

/** Every place named in the text. `guess` also accepts a district, town or thana of the city spelled a letter or two off. */
function placesIn(text: string, { exact, bySound, likely }: Index, guess: boolean): Known[] {
  const words = wordsOf(text).slice(-12);
  const read = words.map(() => false);
  const saysDhaka = words.some((word) => exact.get(word)?.some((k) => k.kind === Kind.Dhaka));
  const found: Known[] = [];

  for (const loose of guess ? [false, true] : [false]) {
    // "B.Baria" and "Coxs Bazar" are one name in pieces, so neighbouring words are read together first.
    for (let size = Math.min(4, words.length); size >= 1; size--) {
      for (let at = 0; at + size <= words.length; at++) {
        const name = words.slice(at, at + size).join('');
        if (read.slice(at, at + size).some(Boolean) || FILLER.has(name)) continue;
        let hits = loose ? nearest(sound(name), likely) : exact.get(name) ?? bySound.get(sound(name)) ?? [];
        if (!hits.length) continue;
        read.fill(true, at, at + size);
        // Dhaka and another district have a place of this name: only "Dhaka" next to it tells which one is meant.
        if (EVERYWHERE.has(name) || (hits.some(isInDhaka) && !hits.every(isInDhaka))) {
          hits = saysDhaka || MEANS_DHAKA.has(sound(name)) ? hits.filter(isInDhaka) : [];
        }
        found.push(...hits);
      }
    }
  }
  return found;
}

/**
 * Which place a typed city is, or null when it is not clear.
 *
 * Someone in Savar or Gazipur may write "Dhaka" as the city and the town in the
 * address, so for "Dhaka", or a city we do not know, the end of the address and the
 * postal code count too.
 */
export function findPlace(city: string, { areas = null, address = '', postalCode = '', guess = true }: {
  areas?: AreaNames | null; address?: string; postalCode?: string; guess?: boolean;
} = {}): CityPlace | null {
  if (!city.trim()) return null;
  const index = indexOf(areas);
  const byAddress = () => placeAtEnd(address, index);
  const byCode = placeOfPostalCode(postalCode);

  const found = placesIn(city, index, guess);
  if (!found.length) return byAddress() ?? byCode;

  const best = Math.min(...found.map((k) => k.kind));
  const top = found.filter((k) => k.kind === best).map((k) => k.place);
  const place = top[top.length - 1]; // the larger place comes last: "Fatullah, Narayanganj"
  switch (best) {
    case Kind.District:
      // With its thana, when that is written too: staff and the courier see both.
      return found.find((k) => k.kind === Kind.Thana && k.place.district === place.district)?.place ?? place;
    case Kind.City:
      return top.find((p) => p.area) ?? place;
    case Kind.Thana:
      return top.every((p) => p.district === place.district) ? place : { area: '', district: '', zone: 'outside_dhaka' };
    case Kind.Dhaka:
      return byAddress() ?? (byCode?.zone === 'sub_dhaka' ? byCode : place);
    default:
      return place;
  }
}

/** True when the text already names this place, in either script. */
export function namesPlace(text: string, place: CityPlace, areas: AreaNames | null): boolean {
  return placesIn(text, indexOf(areas), false).some((k) => k.place.area === place.area && k.place.district === place.district);
}

/** Words that add nothing after the name of a town. */
const AFTER_A_NAME = wordSet('city town district zila zilla bangladesh bd শহর সিটি জেলা বাংলাদেশ');

/** A typed city without the district (or "Dhaka", the division) it ends with: "Sreepur, Gazipur" → Sreepur, "Dhaka-1216" → "". */
export function withoutDistrict(city: string, district: string): string {
  const { exact, bySound } = indexOf(null);
  let rest = city.trim();
  for (;;) {
    const words = [...rest.matchAll(/[\p{L}\p{M}'’]+/gu)];
    if (!words.length) return '';
    const from = words.slice(-2).find((word) => {
      const name = squash(rest.slice(word.index));
      return AFTER_A_NAME.has(name)
        || (exact.get(name) ?? bySound.get(sound(name)))?.some((k) => k.kind === Kind.Dhaka || (k.kind === Kind.District && k.place.district === district));
    });
    if (!from) return rest;
    rest = rest.slice(0, from.index).replace(/[^\p{L}\p{M}\p{N})]+$/u, '');
  }
}

/** The place an address ends with: "House 7, College Road, Savar" → Savar. "Chittagong Road" is a road, not Chattogram. */
function placeAtEnd(address: string, { exact, bySound }: Index): CityPlace | null {
  const words = wordsOf(address);
  let dhaka: CityPlace | null = null;
  while (words.length) {
    const last = words[words.length - 1];
    for (const name of [words.slice(-2).join(''), last]) {
      if (EVERYWHERE.has(name)) continue; // Old Dhaka has a Nawabganj too
      const place = (exact.get(name) ?? bySound.get(sound(name)))?.find((k) => k.kind === Kind.Town || k.kind === Kind.District)?.place;
      if (place) return place;
    }
    const isDhaka = exact.get(last)?.find((k) => k.kind === Kind.Dhaka);
    if (isDhaka) dhaka = isDhaka.place;
    else if (!FILLER.has(last) || last === 'road' || last === 'রোড') break;
    words.pop();
  }
  return dhaka;
}

/** Bangladesh Post: 1000–1299 is the city, 1300–1399 the rest of Dhaka district, everything above another district. */
function placeOfPostalCode(postalCode: string): CityPlace | null {
  const digits = postalCode.trim().replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  if (!/^[1-9]\d{3}$/.test(digits)) return null;
  if (digits >= '1400') return { area: '', district: '', zone: 'outside_dhaka' };
  return { area: '', district: DHAKA, zone: digits < '1300' ? 'inside_dhaka' : 'sub_dhaka' };
}
