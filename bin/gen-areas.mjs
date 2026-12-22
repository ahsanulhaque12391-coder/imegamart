/**
 * Single source of truth for Bangladesh delivery areas.
 *
 * Run `node bin/gen-areas.mjs` to regenerate BOTH consumers:
 *   - src/lib/areas.ts              (browser: combobox + zone preview)
 *   - public/api/utils/areas.php    (server: authoritative delivery pricing)
 *   - e2e/fixtures/areas.zones.json (mock API: same pricing as the real server)
 *
 * Both files are generated. Never edit them by hand — edit this file and
 * regenerate, or the browser will quote a delivery charge the server refuses
 * to honour (orders.php recalculates every total server-side).
 *
 * ZONE RULE (agreed with the store owner):
 *   inside_dhaka  = Dhaka City Corporation / DMP thanas only.
 *   outside_dhaka = everything else, INCLUDING Savar, Ashulia, Dhamrai,
 *                   Keraniganj, Nawabganj and Dohar. Standard BD couriers
 *                   treat those as sub-city, not city.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ── Dhaka city (DMP) thanas — the only inside_dhaka records ──────────────────
const DHAKA_METRO = [
  ['Adabor', 'আদাবর'],
  ['Airport', 'বিমানবন্দর'],
  ['Badda', 'বাড্ডা'],
  ['Banani', 'বনানী'],
  ['Bangshal', 'বংশাল'],
  ['Bhashantek', 'ভাষানটেক'],
  ['Cantonment', 'ক্যান্টনমেন্ট'],
  ['Chawkbazar', 'চকবাজার'],
  ['Dakshinkhan', 'দক্ষিণখান'],
  ['Darus Salam', 'দারুস সালাম'],
  ['Demra', 'ডেমরা'],
  ['Dhanmondi', 'ধানমন্ডি'],
  ['Gendaria', 'গেন্ডারিয়া'],
  ['Gulshan', 'গুলশান'],
  ['Hatirjheel', 'হাতিরঝিল'],
  ['Hazaribagh', 'হাজারীবাগ'],
  ['Jatrabari', 'যাত্রাবাড়ী'],
  ['Kadamtali', 'কদমতলী'],
  ['Kafrul', 'কাফরুল'],
  ['Kalabagan', 'কলাবাগান'],
  ['Kamrangirchar', 'কামরাঙ্গীরচর'],
  ['Khilgaon', 'খিলগাঁও'],
  ['Khilkhet', 'খিলক্ষেত'],
  ['Kotwali', 'কোতোয়ালী'],
  ['Lalbagh', 'লালবাগ'],
  ['Mirpur', 'মিরপুর'],
  ['Mohammadpur', 'মোহাম্মদপুর'],
  ['Motijheel', 'মতিঝিল'],
  ['Mugda', 'মুগদা'],
  ['New Market', 'নিউ মার্কেট'],
  ['Pallabi', 'পল্লবী'],
  ['Paltan', 'পল্টন'],
  ['Ramna', 'রমনা'],
  ['Rampura', 'রামপুরা'],
  ['Rupnagar', 'রূপনগর'],
  ['Sabujbagh', 'সবুজবাগ'],
  ['Shah Ali', 'শাহ আলী'],
  ['Shahbagh', 'শাহবাগ'],
  ['Shahjahanpur', 'শাহজাহানপুর'],
  ['Sher-e-Bangla Nagar', 'শেরেবাংলা নগর'],
  ['Shyampur', 'শ্যামপুর'],
  ['Sutrapur', 'সূত্রাপুর'],
  ['Tejgaon', 'তেজগাঁও'],
  ['Tejgaon Industrial Area', 'তেজগাঁও শিল্পাঞ্চল'],
  ['Turag', 'তুরাগ'],
  ['Uttara East', 'উত্তরা পূর্ব'],
  ['Uttara West', 'উত্তরা পশ্চিম'],
  ['Uttarkhan', 'উত্তরখান'],
  ['Vatara', 'ভাটারা'],
  ['Wari', 'ওয়ারী'],
];

/**
 * Neighbourhoods people actually type instead of their thana name. Each one
 * resolves to the same zone as its parent thana; `parent` is shown in the
 * combobox so the choice is never ambiguous.
 */
const DHAKA_ALIASES = [
  ['Aftabnagar', 'আফতাবনগর', 'Badda'],
  ['Agargaon', 'আগারগাঁও', 'Sher-e-Bangla Nagar'],
  ['Azimpur', 'আজিমপুর', 'Lalbagh'],
  ['Banasree', 'বনশ্রী', 'Rampura'],
  ['Baridhara', 'বারিধারা', 'Gulshan'],
  ['Baridhara DOHS', 'বারিধারা ডিওএইচএস', 'Vatara'],
  ['Bashabo', 'বাসাবো', 'Sabujbagh'],
  ['Bashundhara R/A', 'বসুন্ধরা আবাসিক', 'Vatara'],
  ['Dhanmondi 27', 'ধানমন্ডি ২৭', 'Dhanmondi'],
  ['Elephant Road', 'এলিফ্যান্ট রোড', 'New Market'],
  ['Eskaton', 'ইস্কাটন', 'Ramna'],
  ['Farmgate', 'ফার্মগেট', 'Tejgaon'],
  ['Green Road', 'গ্রীন রোড', 'Kalabagan'],
  ['Gulistan', 'গুলিস্তান', 'Paltan'],
  ['Jigatola', 'জিগাতলা', 'Hazaribagh'],
  ['Jurain', 'জুরাইন', 'Kadamtali'],
  ['Kazipara', 'কাজীপাড়া', 'Mirpur'],
  ['Kuril', 'কুড়িল', 'Vatara'],
  ['Malibagh', 'মালিবাগ', 'Ramna'],
  ['Maniknagar', 'মানিকনগর', 'Mugda'],
  ['Matuail', 'মাতুয়াইল', 'Demra'],
  ['Mirpur DOHS', 'মিরপুর ডিওএইচএস', 'Pallabi'],
  ['Moghbazar', 'মগবাজার', 'Ramna'],
  ['Mohakhali', 'মহাখালী', 'Banani'],
  ['Mohakhali DOHS', 'মহাখালী ডিওএইচএস', 'Banani'],
  ['Nikunja', 'নিকুঞ্জ', 'Khilkhet'],
  ['Panthapath', 'পান্থপথ', 'Kalabagan'],
  ['Postogola', 'পোস্তগোলা', 'Shyampur'],
  ['Segunbagicha', 'সেগুনবাগিচা', 'Ramna'],
  ['Shantinagar', 'শান্তিনগর', 'Paltan'],
  ['Shewrapara', 'শেওড়াপাড়া', 'Mirpur'],
  ['Shyamoli', 'শ্যামলী', 'Adabor'],
];

// ── Dhaka district, outside the city corporation ─────────────────────────────
const DHAKA_OUTER = [
  ['Savar', 'সাভার'],
  ['Ashulia', 'আশুলিয়া'],
  ['Dhamrai', 'ধামরাই'],
  ['Keraniganj', 'কেরানীগঞ্জ'],
  ['Nawabganj', 'নবাবগঞ্জ'],
  ['Dohar', 'দোহার'],
];

// ── Every other district, with its upazilas/thanas ───────────────────────────
const DISTRICTS = [
  ['Gazipur', 'গাজীপুর', [
    ['Gazipur Sadar', 'গাজীপুর সদর'], ['Tongi', 'টঙ্গী'], ['Kaliakair', 'কালিয়াকৈর'],
    ['Kaliganj', 'কালীগঞ্জ'], ['Kapasia', 'কাপাসিয়া'], ['Sreepur', 'শ্রীপুর'],
  ]],
  ['Narayanganj', 'নারায়ণগঞ্জ', [
    ['Narayanganj Sadar', 'নারায়ণগঞ্জ সদর'], ['Araihazar', 'আড়াইহাজার'], ['Bandar', 'বন্দর'],
    ['Fatullah', 'ফতুল্লা'], ['Rupganj', 'রূপগঞ্জ'], ['Siddhirganj', 'সিদ্ধিরগঞ্জ'], ['Sonargaon', 'সোনারগাঁও'],
  ]],
  ['Manikganj', 'মানিকগঞ্জ', [
    ['Manikganj Sadar', 'মানিকগঞ্জ সদর'], ['Daulatpur', 'দৌলতপুর'], ['Ghior', 'ঘিওর'],
    ['Harirampur', 'হরিরামপুর'], ['Saturia', 'সাটুরিয়া'], ['Shivalaya', 'শিবালয়'], ['Singair', 'সিংগাইর'],
  ]],
  ['Munshiganj', 'মুন্সীগঞ্জ', [
    ['Munshiganj Sadar', 'মুন্সীগঞ্জ সদর'], ['Gazaria', 'গজারিয়া'], ['Lohajang', 'লৌহজং'],
    ['Sirajdikhan', 'সিরাজদিখান'], ['Sreenagar', 'শ্রীনগর'], ['Tongibari', 'টংগীবাড়ী'],
  ]],
  ['Narsingdi', 'নরসিংদী', [
    ['Narsingdi Sadar', 'নরসিংদী সদর'], ['Belabo', 'বেলাবো'], ['Monohardi', 'মনোহরদী'],
    ['Palash', 'পলাশ'], ['Raipura', 'রায়পুরা'], ['Shibpur', 'শিবপুর'],
  ]],
  ['Tangail', 'টাঙ্গাইল', [
    ['Tangail Sadar', 'টাঙ্গাইল সদর'], ['Basail', 'বাসাইল'], ['Bhuapur', 'ভূঞাপুর'], ['Delduar', 'দেলদুয়ার'],
    ['Dhanbari', 'ধনবাড়ী'], ['Ghatail', 'ঘাটাইল'], ['Gopalpur', 'গোপালপুর'], ['Kalihati', 'কালিহাতী'],
    ['Madhupur', 'মধুপুর'], ['Mirzapur', 'মির্জাপুর'], ['Nagarpur', 'নাগরপুর'], ['Sakhipur', 'সখিপুর'],
  ]],
  ['Kishoreganj', 'কিশোরগঞ্জ', [
    ['Kishoreganj Sadar', 'কিশোরগঞ্জ সদর'], ['Austagram', 'অষ্টগ্রাম'], ['Bajitpur', 'বাজিতপুর'],
    ['Bhairab', 'ভৈরব'], ['Hossainpur', 'হোসেনপুর'], ['Itna', 'ইটনা'], ['Karimganj', 'করিমগঞ্জ'],
    ['Katiadi', 'কটিয়াদী'], ['Kuliarchar', 'কুলিয়ারচর'], ['Mithamain', 'মিঠামইন'], ['Nikli', 'নিকলী'],
    ['Pakundia', 'পাকুন্দিয়া'], ['Tarail', 'তাড়াইল'],
  ]],
  ['Madaripur', 'মাদারীপুর', [
    ['Madaripur Sadar', 'মাদারীপুর সদর'], ['Dasar', 'ডাসার'], ['Kalkini', 'কালকিনি'],
    ['Rajoir', 'রাজৈর'], ['Shibchar', 'শিবচর'],
  ]],
  ['Shariatpur', 'শরীয়তপুর', [
    ['Shariatpur Sadar', 'শরীয়তপুর সদর'], ['Bhedarganj', 'ভেদরগঞ্জ'], ['Damudya', 'ডামুড্যা'],
    ['Gosairhat', 'গোসাইরহাট'], ['Naria', 'নড়িয়া'], ['Zanjira', 'জাজিরা'],
  ]],
  ['Faridpur', 'ফরিদপুর', [
    ['Faridpur Sadar', 'ফরিদপুর সদর'], ['Alfadanga', 'আলফাডাঙ্গা'], ['Bhanga', 'ভাঙ্গা'],
    ['Boalmari', 'বোয়ালমারী'], ['Char Bhadrasan', 'চরভদ্রাসন'], ['Madhukhali', 'মধুখালী'],
    ['Nagarkanda', 'নগরকান্দা'], ['Sadarpur', 'সদরপুর'], ['Saltha', 'সালথা'],
  ]],
  ['Gopalganj', 'গোপালগঞ্জ', [
    ['Gopalganj Sadar', 'গোপালগঞ্জ সদর'], ['Kashiani', 'কাশিয়ানী'], ['Kotalipara', 'কোটালীপাড়া'],
    ['Muksudpur', 'মুকসুদপুর'], ['Tungipara', 'টুঙ্গিপাড়া'],
  ]],
  ['Rajbari', 'রাজবাড়ী', [
    ['Rajbari Sadar', 'রাজবাড়ী সদর'], ['Baliakandi', 'বালিয়াকান্দি'], ['Goalanda', 'গোয়ালন্দ'],
    ['Kalukhali', 'কালুখালী'], ['Pangsha', 'পাংশা'],
  ]],

  ['Chattogram', 'চট্টগ্রাম', [
    ['Chattogram Kotwali', 'চট্টগ্রাম কোতোয়ালী'], ['Akbarshah', 'আকবরশাহ'], ['Bakalia', 'বাকলিয়া'],
    ['Bandar', 'বন্দর'], ['Bayezid Bostami', 'বায়েজিদ বোস্তামী'], ['Chandgaon', 'চান্দগাঁও'],
    ['Chawkbazar Ctg', 'চকবাজার চট্টগ্রাম'], ['Double Mooring', 'ডবলমুরিং'], ['EPZ', 'ইপিজেড'],
    ['Halishahar', 'হালিশহর'], ['Khulshi', 'খুলশী'], ['Pahartali', 'পাহাড়তলী'], ['Panchlaish', 'পাঁচলাইশ'],
    ['Patenga', 'পতেঙ্গা'], ['Sadarghat Ctg', 'সদরঘাট চট্টগ্রাম'],
    ['Anowara', 'আনোয়ারা'], ['Banshkhali', 'বাঁশখালী'], ['Boalkhali', 'বোয়ালখালী'],
    ['Chandanaish', 'চন্দনাইশ'], ['Fatikchhari', 'ফটিকছড়ি'], ['Hathazari', 'হাটহাজারী'],
    ['Karnaphuli', 'কর্ণফুলী'], ['Lohagara Ctg', 'লোহাগাড়া'], ['Mirsharai', 'মীরসরাই'],
    ['Patiya', 'পটিয়া'], ['Rangunia', 'রাঙ্গুনিয়া'], ['Raozan', 'রাউজান'], ['Sandwip', 'সন্দ্বীপ'],
    ['Satkania', 'সাতকানিয়া'], ['Sitakunda', 'সীতাকুণ্ড'],
  ]],
  ["Cox's Bazar", 'কক্সবাজার', [
    ["Cox's Bazar Sadar", 'কক্সবাজার সদর'], ['Chakaria', 'চকরিয়া'], ['Kutubdia', 'কুতুবদিয়া'],
    ['Maheshkhali', 'মহেশখালী'], ['Pekua', 'পেকুয়া'], ['Ramu', 'রামু'], ['Teknaf', 'টেকনাফ'], ['Ukhia', 'উখিয়া'], ['Eidgaon', 'ঈদগাঁও'],
  ]],
  ['Rangamati', 'রাঙামাটি', [
    ['Rangamati Sadar', 'রাঙামাটি সদর'], ['Bagaichhari', 'বাঘাইছড়ি'], ['Barkal', 'বরকল'],
    ['Belaichhari', 'বিলাইছড়ি'], ['Juraichhari', 'জুরাছড়ি'], ['Kaptai', 'কাপ্তাই'],
    ['Kawkhali Rangamati', 'কাউখালী রাঙামাটি'], ['Langadu', 'লংগদু'], ['Naniarchar', 'নানিয়ারচর'], ['Rajasthali', 'রাজস্থলী'],
  ]],
  ['Bandarban', 'বান্দরবান', [
    ['Bandarban Sadar', 'বান্দরবান সদর'], ['Alikadam', 'আলীকদম'], ['Lama', 'লামা'],
    ['Naikhongchhari', 'নাইক্ষ্যংছড়ি'], ['Rowangchhari', 'রোয়াংছড়ি'], ['Ruma', 'রুমা'], ['Thanchi', 'থানচি'],
  ]],
  ['Khagrachhari', 'খাগড়াছড়ি', [
    ['Khagrachhari Sadar', 'খাগড়াছড়ি সদর'], ['Dighinala', 'দীঘিনালা'], ['Guimara', 'গুইমারা'],
    ['Lakshmichhari', 'লক্ষ্মীছড়ি'], ['Mahalchhari', 'মহালছড়ি'], ['Manikchhari', 'মানিকছড়ি'],
    ['Matiranga', 'মাটিরাঙ্গা'], ['Panchhari', 'পানছড়ি'], ['Ramgarh', 'রামগড়'],
  ]],
  ['Feni', 'ফেনী', [
    ['Feni Sadar', 'ফেনী সদর'], ['Chhagalnaiya', 'ছাগলনাইয়া'], ['Daganbhuiyan', 'দাগনভূঞা'],
    ['Fulgazi', 'ফুলগাজী'], ['Parshuram', 'পরশুরাম'], ['Sonagazi', 'সোনাগাজী'],
  ]],
  ['Noakhali', 'নোয়াখালী', [
    ['Noakhali Sadar', 'নোয়াখালী সদর'], ['Begumganj', 'বেগমগঞ্জ'], ['Chatkhil', 'চাটখিল'],
    ['Companiganj Noakhali', 'কোম্পানীগঞ্জ নোয়াখালী'], ['Hatiya', 'হাতিয়া'], ['Kabirhat', 'কবিরহাট'],
    ['Senbagh', 'সেনবাগ'], ['Sonaimuri', 'সোনাইমুড়ী'], ['Subarnachar', 'সুবর্ণচর'],
  ]],
  ['Lakshmipur', 'লক্ষ্মীপুর', [
    ['Lakshmipur Sadar', 'লক্ষ্মীপুর সদর'], ['Kamalnagar', 'কমলনগর'], ['Raipur', 'রায়পুর'],
    ['Ramganj', 'রামগঞ্জ'], ['Ramgati', 'রামগতি'],
  ]],
  ['Cumilla', 'কুমিল্লা', [
    ['Cumilla Sadar', 'কুমিল্লা সদর'], ['Cumilla Sadar Dakshin', 'কুমিল্লা সদর দক্ষিণ'], ['Barura', 'বরুড়া'],
    ['Brahmanpara', 'ব্রাহ্মণপাড়া'], ['Burichang', 'বুড়িচং'], ['Chandina', 'চান্দিনা'],
    ['Chauddagram', 'চৌদ্দগ্রাম'], ['Daudkandi', 'দাউদকান্দি'], ['Debidwar', 'দেবিদ্বার'],
    ['Homna', 'হোমনা'], ['Laksam', 'লাকসাম'], ['Lalmai', 'লালমাই'], ['Meghna', 'মেঘনা'], ['Monohargonj', 'মনোহরগঞ্জ'],
    ['Muradnagar', 'মুরাদনগর'], ['Nangalkot', 'নাঙ্গলকোট'], ['Titas', 'তিতাস'],
  ]],
  ['Chandpur', 'চাঁদপুর', [
    ['Chandpur Sadar', 'চাঁদপুর সদর'], ['Faridganj', 'ফরিদগঞ্জ'], ['Haimchar', 'হাইমচর'],
    ['Hajiganj', 'হাজীগঞ্জ'], ['Kachua Chandpur', 'কচুয়া চাঁদপুর'], ['Matlab Dakshin', 'মতলব দক্ষিণ'],
    ['Matlab Uttar', 'মতলব উত্তর'], ['Shahrasti', 'শাহরাস্তি'],
  ]],
  ['Brahmanbaria', 'ব্রাহ্মণবাড়িয়া', [
    ['Brahmanbaria Sadar', 'ব্রাহ্মণবাড়িয়া সদর'], ['Akhaura', 'আখাউড়া'], ['Ashuganj', 'আশুগঞ্জ'],
    ['Bancharampur', 'বাঞ্ছারামপুর'], ['Bijoynagar', 'বিজয়নগর'], ['Kasba', 'কসবা'],
    ['Nabinagar', 'নবীনগর'], ['Nasirnagar', 'নাসিরনগর'], ['Sarail', 'সরাইল'],
  ]],

  ['Rajshahi', 'রাজশাহী', [
    ['Boalia', 'বোয়ালিয়া'], ['Motihar', 'মতিহার'], ['Rajpara', 'রাজপাড়া'], ['Shah Makhdum', 'শাহ মখদুম'],
    ['Bagha', 'বাঘা'], ['Bagmara', 'বাগমারা'], ['Charghat', 'চারঘাট'], ['Durgapur Rajshahi', 'দুর্গাপুর রাজশাহী'],
    ['Godagari', 'গোদাগাড়ী'], ['Mohanpur', 'মোহনপুর'], ['Paba', 'পবা'], ['Puthia', 'পুঠিয়া'], ['Tanore', 'তানোর'],
  ]],
  ['Chapainawabganj', 'চাঁপাইনবাবগঞ্জ', [
    ['Chapainawabganj Sadar', 'চাঁপাইনবাবগঞ্জ সদর'], ['Bholahat', 'ভোলাহাট'], ['Gomastapur', 'গোমস্তাপুর'],
    ['Nachole', 'নাচোল'], ['Shibganj Chapai', 'শিবগঞ্জ চাঁপাই'],
  ]],
  ['Naogaon', 'নওগাঁ', [
    ['Naogaon Sadar', 'নওগাঁ সদর'], ['Atrai', 'আত্রাই'], ['Badalgachhi', 'বদলগাছী'],
    ['Dhamoirhat', 'ধামইরহাট'], ['Mahadebpur', 'মহাদেবপুর'], ['Manda', 'মান্দা'],
    ['Niamatpur', 'নিয়ামতপুর'], ['Patnitala', 'পত্নীতলা'], ['Porsha', 'পোরশা'],
    ['Raninagar', 'রাণীনগর'], ['Sapahar', 'সাপাহার'],
  ]],
  ['Natore', 'নাটোর', [
    ['Natore Sadar', 'নাটোর সদর'], ['Bagatipara', 'বাগাতিপাড়া'], ['Baraigram', 'বড়াইগ্রাম'],
    ['Gurudaspur', 'গুরুদাসপুর'], ['Lalpur', 'লালপুর'], ['Naldanga', 'নলডাঙ্গা'], ['Singra', 'সিংড়া'],
  ]],
  ['Pabna', 'পাবনা', [
    ['Pabna Sadar', 'পাবনা সদর'], ['Atgharia', 'আটঘরিয়া'], ['Bera', 'বেড়া'], ['Bhangura', 'ভাঙ্গুড়া'],
    ['Chatmohar', 'চাটমোহর'], ['Faridpur Pabna', 'ফরিদপুর পাবনা'], ['Ishwardi', 'ঈশ্বরদী'],
    ['Santhia', 'সাঁথিয়া'], ['Sujanagar', 'সুজানগর'],
  ]],
  ['Sirajganj', 'সিরাজগঞ্জ', [
    ['Sirajganj Sadar', 'সিরাজগঞ্জ সদর'], ['Belkuchi', 'বেলকুচি'], ['Chauhali', 'চৌহালী'],
    ['Kamarkhanda', 'কামারখন্দ'], ['Kazipur', 'কাজীপুর'], ['Raiganj', 'রায়গঞ্জ'],
    ['Shahjadpur', 'শাহজাদপুর'], ['Tarash', 'তাড়াশ'], ['Ullahpara', 'উল্লাপাড়া'],
  ]],
  ['Bogura', 'বগুড়া', [
    ['Bogura Sadar', 'বগুড়া সদর'], ['Adamdighi', 'আদমদীঘি'], ['Dhunat', 'ধুনট'],
    ['Dhupchanchia', 'দুপচাঁচিয়া'], ['Gabtali', 'গাবতলী'], ['Kahaloo', 'কাহালু'],
    ['Nandigram', 'নন্দীগ্রাম'], ['Sariakandi', 'সারিয়াকান্দি'], ['Shajahanpur', 'শাজাহানপুর'],
    ['Sherpur Bogura', 'শেরপুর বগুড়া'], ['Shibganj Bogura', 'শিবগঞ্জ বগুড়া'], ['Sonatola', 'সোনাতলা'],
  ]],
  ['Joypurhat', 'জয়পুরহাট', [
    ['Joypurhat Sadar', 'জয়পুরহাট সদর'], ['Akkelpur', 'আক্কেলপুর'], ['Kalai', 'কালাই'],
    ['Khetlal', 'ক্ষেতলাল'], ['Panchbibi', 'পাঁচবিবি'],
  ]],

  ['Khulna', 'খুলনা', [
    ['Khulna Kotwali', 'খুলনা কোতোয়ালী'], ['Daulatpur Khulna', 'দৌলতপুর খুলনা'], ['Khalishpur', 'খালিশপুর'],
    ['Khan Jahan Ali', 'খানজাহান আলী'], ['Sonadanga', 'সোনাডাঙ্গা'],
    ['Batiaghata', 'বটিয়াঘাটা'], ['Dacope', 'দাকোপ'], ['Dighalia', 'দিঘলিয়া'], ['Dumuria', 'ডুমুরিয়া'],
    ['Koyra', 'কয়রা'], ['Paikgachha', 'পাইকগাছা'], ['Phultala', 'ফুলতলা'], ['Rupsa', 'রূপসা'],
    ['Terokhada', 'তেরখাদা'],
  ]],
  ['Bagerhat', 'বাগেরহাট', [
    ['Bagerhat Sadar', 'বাগেরহাট সদর'], ['Chitalmari', 'চিতলমারী'], ['Fakirhat', 'ফকিরহাট'],
    ['Kachua Bagerhat', 'কচুয়া বাগেরহাট'], ['Mollahat', 'মোল্লাহাট'], ['Mongla', 'মোংলা'],
    ['Morrelganj', 'মোড়েলগঞ্জ'], ['Rampal', 'রামপাল'], ['Sarankhola', 'শরণখোলা'],
  ]],
  ['Satkhira', 'সাতক্ষীরা', [
    ['Satkhira Sadar', 'সাতক্ষীরা সদর'], ['Assasuni', 'আশাশুনি'], ['Debhata', 'দেবহাটা'],
    ['Kalaroa', 'কলারোয়া'], ['Kaliganj Satkhira', 'কালীগঞ্জ সাতক্ষীরা'], ['Shyamnagar', 'শ্যামনগর'], ['Tala', 'তালা'],
  ]],
  ['Jashore', 'যশোর', [
    ['Jashore Sadar', 'যশোর সদর'], ['Abhaynagar', 'অভয়নগর'], ['Bagherpara', 'বাঘারপাড়া'],
    ['Chaugachha', 'চৌগাছা'], ['Jhikargachha', 'ঝিকরগাছা'], ['Keshabpur', 'কেশবপুর'],
    ['Manirampur', 'মণিরামপুর'], ['Sharsha', 'শার্শা'],
  ]],
  ['Narail', 'নড়াইল', [
    ['Narail Sadar', 'নড়াইল সদর'], ['Kalia', 'কালিয়া'], ['Lohagara Narail', 'লোহাগড়া নড়াইল'],
  ]],
  ['Magura', 'মাগুরা', [
    ['Magura Sadar', 'মাগুরা সদর'], ['Mohammadpur Magura', 'মোহাম্মদপুর মাগুরা'],
    ['Shalikha', 'শালিখা'], ['Sreepur Magura', 'শ্রীপুর মাগুরা'],
  ]],
  ['Kushtia', 'কুষ্টিয়া', [
    ['Kushtia Sadar', 'কুষ্টিয়া সদর'], ['Bheramara', 'ভেড়ামারা'], ['Daulatpur Kushtia', 'দৌলতপুর কুষ্টিয়া'],
    ['Khoksa', 'খোকসা'], ['Kumarkhali', 'কুমারখালী'], ['Mirpur Kushtia', 'মিরপুর কুষ্টিয়া'],
  ]],
  ['Meherpur', 'মেহেরপুর', [
    ['Meherpur Sadar', 'মেহেরপুর সদর'], ['Gangni', 'গাংনী'], ['Mujibnagar', 'মুজিবনগর'],
  ]],
  ['Chuadanga', 'চুয়াডাঙ্গা', [
    ['Chuadanga Sadar', 'চুয়াডাঙ্গা সদর'], ['Alamdanga', 'আলমডাঙ্গা'], ['Damurhuda', 'দামুড়হুদা'], ['Jibannagar', 'জীবননগর'],
  ]],
  ['Jhenaidah', 'ঝিনাইদহ', [
    ['Jhenaidah Sadar', 'ঝিনাইদহ সদর'], ['Harinakunda', 'হরিণাকুণ্ডু'], ['Kaliganj Jhenaidah', 'কালীগঞ্জ ঝিনাইদহ'],
    ['Kotchandpur', 'কোটচাঁদপুর'], ['Maheshpur', 'মহেশপুর'], ['Shailkupa', 'শৈলকুপা'],
  ]],

  ['Barishal', 'বরিশাল', [
    ['Barishal Sadar', 'বরিশাল সদর'], ['Agailjhara', 'আগৈলঝাড়া'], ['Babuganj', 'বাবুগঞ্জ'],
    ['Bakerganj', 'বাকেরগঞ্জ'], ['Banaripara', 'বানারীপাড়া'], ['Gaurnadi', 'গৌরনদী'],
    ['Hizla', 'হিজলা'], ['Mehendiganj', 'মেহেন্দিগঞ্জ'], ['Muladi', 'মুলাদী'], ['Wazirpur', 'উজিরপুর'],
  ]],
  ['Patuakhali', 'পটুয়াখালী', [
    ['Patuakhali Sadar', 'পটুয়াখালী সদর'], ['Bauphal', 'বাউফল'], ['Dashmina', 'দশমিনা'],
    ['Dumki', 'দুমকি'], ['Galachipa', 'গলাচিপা'], ['Kalapara', 'কলাপাড়া'],
    ['Mirzaganj', 'মির্জাগঞ্জ'], ['Rangabali', 'রাঙ্গাবালী'],
  ]],
  ['Bhola', 'ভোলা', [
    ['Bhola Sadar', 'ভোলা সদর'], ['Burhanuddin', 'বোরহানউদ্দিন'], ['Char Fasson', 'চরফ্যাশন'],
    ['Daulatkhan', 'দৌলতখান'], ['Lalmohan', 'লালমোহন'], ['Manpura', 'মনপুরা'], ['Tazumuddin', 'তজুমদ্দিন'],
  ]],
  ['Barguna', 'বরগুনা', [
    ['Barguna Sadar', 'বরগুনা সদর'], ['Amtali', 'আমতলী'], ['Bamna', 'বামনা'],
    ['Betagi', 'বেতাগী'], ['Patharghata', 'পাথরঘাটা'], ['Taltali', 'তালতলী'],
  ]],
  ['Pirojpur', 'পিরোজপুর', [
    ['Pirojpur Sadar', 'পিরোজপুর সদর'], ['Bhandaria', 'ভান্ডারিয়া'], ['Kawkhali Pirojpur', 'কাউখালী পিরোজপুর'],
    ['Mathbaria', 'মঠবাড়িয়া'], ['Nazirpur', 'নাজিরপুর'], ['Nesarabad', 'নেছারাবাদ'], ['Indurkani', 'ইন্দুরকানী'],
  ]],
  ['Jhalokathi', 'ঝালকাঠি', [
    ['Jhalokathi Sadar', 'ঝালকাঠি সদর'], ['Kathalia', 'কাঠালিয়া'], ['Nalchity', 'নলছিটি'], ['Rajapur', 'রাজাপুর'],
  ]],

  ['Sylhet', 'সিলেট', [
    ['Sylhet Sadar', 'সিলেট সদর'], ['Balaganj', 'বালাগঞ্জ'], ['Beanibazar', 'বিয়ানীবাজার'],
    ['Bishwanath', 'বিশ্বনাথ'], ['Companiganj Sylhet', 'কোম্পানীগঞ্জ সিলেট'], ['Dakshin Surma', 'দক্ষিণ সুরমা'],
    ['Fenchuganj', 'ফেঞ্চুগঞ্জ'], ['Golapganj', 'গোলাপগঞ্জ'], ['Gowainghat', 'গোয়াইনঘাট'],
    ['Jaintiapur', 'জৈন্তাপুর'], ['Kanaighat', 'কানাইঘাট'], ['Osmani Nagar', 'ওসমানীনগর'], ['Zakiganj', 'জকিগঞ্জ'],
  ]],
  ['Moulvibazar', 'মৌলভীবাজার', [
    ['Moulvibazar Sadar', 'মৌলভীবাজার সদর'], ['Barlekha', 'বড়লেখা'], ['Juri', 'জুড়ী'],
    ['Kamalganj', 'কমলগঞ্জ'], ['Kulaura', 'কুলাউড়া'], ['Rajnagar', 'রাজনগর'], ['Sreemangal', 'শ্রীমঙ্গল'],
  ]],
  ['Habiganj', 'হবিগঞ্জ', [
    ['Habiganj Sadar', 'হবিগঞ্জ সদর'], ['Ajmiriganj', 'আজমিরীগঞ্জ'], ['Bahubal', 'বাহুবল'],
    ['Baniyachong', 'বানিয়াচং'], ['Chunarughat', 'চুনারুঘাট'], ['Lakhai', 'লাখাই'],
    ['Madhabpur', 'মাধবপুর'], ['Nabiganj', 'নবীগঞ্জ'], ['Shayestaganj', 'শায়েস্তাগঞ্জ'],
  ]],
  ['Sunamganj', 'সুনামগঞ্জ', [
    ['Sunamganj Sadar', 'সুনামগঞ্জ সদর'], ['Bishwamvarpur', 'বিশ্বম্ভরপুর'], ['Chhatak', 'ছাতক'],
    ['Derai', 'দিরাই'], ['Dharampasha', 'ধর্মপাশা'], ['Dowarabazar', 'দোয়ারাবাজার'],
    ['Jagannathpur', 'জগন্নাথপুর'], ['Jamalganj', 'জামালগঞ্জ'], ['Madhyanagar', 'মধ্যনগর'],
    ['Shantiganj', 'শান্তিগঞ্জ'], ['Sulla', 'শাল্লা'], ['Tahirpur', 'তাহিরপুর'],
  ]],

  ['Rangpur', 'রংপুর', [
    ['Rangpur Sadar', 'রংপুর সদর'], ['Badarganj', 'বদরগঞ্জ'], ['Gangachara', 'গংগাচড়া'],
    ['Kaunia', 'কাউনিয়া'], ['Mithapukur', 'মিঠাপুকুর'], ['Pirgachha', 'পীরগাছা'],
    ['Pirganj Rangpur', 'পীরগঞ্জ রংপুর'], ['Taraganj', 'তারাগঞ্জ'],
  ]],
  ['Dinajpur', 'দিনাজপুর', [
    ['Dinajpur Sadar', 'দিনাজপুর সদর'], ['Birampur', 'বিরামপুর'], ['Birganj', 'বীরগঞ্জ'],
    ['Biral', 'বিরল'], ['Bochaganj', 'বোচাগঞ্জ'], ['Chirirbandar', 'চিরিরবন্দর'],
    ['Ghoraghat', 'ঘোড়াঘাট'], ['Hakimpur', 'হাকিমপুর'], ['Kaharole', 'কাহারোল'],
    ['Khansama', 'খানসামা'], ['Nawabganj Dinajpur', 'নবাবগঞ্জ দিনাজপুর'], ['Parbatipur', 'পার্বতীপুর'],
    ['Phulbari Dinajpur', 'ফুলবাড়ী দিনাজপুর'],
  ]],
  ['Thakurgaon', 'ঠাকুরগাঁও', [
    ['Thakurgaon Sadar', 'ঠাকুরগাঁও সদর'], ['Baliadangi', 'বালিয়াডাঙ্গী'], ['Haripur', 'হরিপুর'],
    ['Pirganj Thakurgaon', 'পীরগঞ্জ ঠাকুরগাঁও'], ['Ranisankail', 'রাণীশংকৈল'],
  ]],
  ['Panchagarh', 'পঞ্চগড়', [
    ['Panchagarh Sadar', 'পঞ্চগড় সদর'], ['Atwari', 'আটোয়ারী'], ['Boda', 'বোদা'],
    ['Debiganj', 'দেবীগঞ্জ'], ['Tetulia', 'তেঁতুলিয়া'],
  ]],
  ['Nilphamari', 'নীলফামারী', [
    ['Nilphamari Sadar', 'নীলফামারী সদর'], ['Dimla', 'ডিমলা'], ['Domar', 'ডোমার'],
    ['Jaldhaka', 'জলঢাকা'], ['Kishoreganj Nilphamari', 'কিশোরগঞ্জ নীলফামারী'], ['Saidpur', 'সৈয়দপুর'],
  ]],
  ['Lalmonirhat', 'লালমনিরহাট', [
    ['Lalmonirhat Sadar', 'লালমনিরহাট সদর'], ['Aditmari', 'আদিতমারী'], ['Hatibandha', 'হাতীবান্ধা'],
    ['Kaliganj Lalmonirhat', 'কালীগঞ্জ লালমনিরহাট'], ['Patgram', 'পাটগ্রাম'],
  ]],
  ['Kurigram', 'কুড়িগ্রাম', [
    ['Kurigram Sadar', 'কুড়িগ্রাম সদর'], ['Bhurungamari', 'ভুরুঙ্গামারী'], ['Char Rajibpur', 'চর রাজিবপুর'],
    ['Chilmari', 'চিলমারী'], ['Nageshwari', 'নাগেশ্বরী'], ['Phulbari Kurigram', 'ফুলবাড়ী কুড়িগ্রাম'],
    ['Rajarhat', 'রাজারহাট'], ['Raomari', 'রৌমারী'], ['Ulipur', 'উলিপুর'],
  ]],
  ['Gaibandha', 'গাইবান্ধা', [
    ['Gaibandha Sadar', 'গাইবান্ধা সদর'], ['Gobindaganj', 'গোবিন্দগঞ্জ'], ['Palashbari', 'পলাশবাড়ী'],
    ['Phulchhari', 'ফুলছড়ি'], ['Sadullapur', 'সাদুল্লাপুর'], ['Saghata', 'সাঘাটা'], ['Sundarganj', 'সুন্দরগঞ্জ'],
  ]],

  ['Mymensingh', 'ময়মনসিংহ', [
    ['Mymensingh Sadar', 'ময়মনসিংহ সদর'], ['Bhaluka', 'ভালুকা'], ['Dhobaura', 'ধোবাউড়া'],
    ['Fulbaria', 'ফুলবাড়িয়া'], ['Gaffargaon', 'গফরগাঁও'], ['Gauripur', 'গৌরীপুর'],
    ['Haluaghat', 'হালুয়াঘাট'], ['Ishwarganj', 'ঈশ্বরগঞ্জ'], ['Muktagachha', 'মুক্তাগাছা'],
    ['Nandail', 'নান্দাইল'], ['Phulpur', 'ফুলপুর'], ['Tarakanda', 'তারাকান্দা'], ['Trishal', 'ত্রিশাল'],
  ]],
  ['Jamalpur', 'জামালপুর', [
    ['Jamalpur Sadar', 'জামালপুর সদর'], ['Baksiganj', 'বকশীগঞ্জ'], ['Dewanganj', 'দেওয়ানগঞ্জ'],
    ['Islampur', 'ইসলামপুর'], ['Madarganj', 'মাদারগঞ্জ'], ['Melandaha', 'মেলান্দহ'], ['Sarishabari', 'সরিষাবাড়ী'],
  ]],
  ['Sherpur', 'শেরপুর', [
    ['Sherpur Sadar', 'শেরপুর সদর'], ['Jhenaigati', 'ঝিনাইগাতী'], ['Nakla', 'নকলা'],
    ['Nalitabari', 'নালিতাবাড়ী'], ['Sreebardi', 'শ্রীবরদী'],
  ]],
  ['Netrokona', 'নেত্রকোণা', [
    ['Netrokona Sadar', 'নেত্রকোণা সদর'], ['Atpara', 'আটপাড়া'], ['Barhatta', 'বারহাট্টা'],
    ['Durgapur Netrokona', 'দুর্গাপুর নেত্রকোণা'], ['Kalmakanda', 'কলমাকান্দা'], ['Kendua', 'কেন্দুয়া'],
    ['Khaliajuri', 'খালিয়াজুরী'], ['Madan', 'মদন'], ['Mohanganj', 'মোহনগঞ্জ'], ['Purbadhala', 'পূর্বধলা'],
  ]],
];

// ── Build the flat record list ───────────────────────────────────────────────

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** @type {{id:string,name:string,nameBn:string,district:string,districtBn:string,zone:string,parent?:string}[]} */
const areas = [];
const seen = new Set();

function push(rec) {
  if (seen.has(rec.id)) throw new Error(`Duplicate area id: ${rec.id} (${rec.name})`);
  seen.add(rec.id);
  areas.push(rec);
}

for (const [name, nameBn] of DHAKA_METRO) {
  push({ id: slug(name) + '-dhaka', name, nameBn, district: 'Dhaka', districtBn: 'ঢাকা', zone: 'inside_dhaka' });
}
for (const [name, nameBn, parent] of DHAKA_ALIASES) {
  push({ id: slug(name) + '-dhaka', name, nameBn, district: 'Dhaka', districtBn: 'ঢাকা', zone: 'inside_dhaka', parent });
}
for (const [name, nameBn] of DHAKA_OUTER) {
  push({ id: slug(name) + '-dhaka', name, nameBn, district: 'Dhaka', districtBn: 'ঢাকা', zone: 'outside_dhaka' });
}
for (const [district, districtBn, thanas] of DISTRICTS) {
  for (const [name, nameBn] of thanas) {
    push({ id: slug(name) + '-' + slug(district), name, nameBn, district, districtBn, zone: 'outside_dhaka' });
  }
}

areas.sort((a, b) => (a.district === b.district ? a.name.localeCompare(b.name) : a.district.localeCompare(b.district)));

const districtsBn = [...new Map(areas.map((a) => [a.districtBn, a.district])).entries()];

// One object per line: 64 districts on one line is unreadable in a diff, and
// this file is reviewed whenever the area table changes.
const districtListLiteral = [
  '[',
  ...[...districtsBn]
    .sort(([a], [b]) => a.localeCompare(b, 'bn'))
    .map(([bn, en]) => `  { bn: ${JSON.stringify(bn)}, en: ${JSON.stringify(en)} },`),
  ']',
].join('\n');

// ── Emit src/lib/areas.ts ────────────────────────────────────────────────────

const BANNER = `/**
 * GENERATED by bin/gen-areas.mjs — do not edit by hand.
 *
 * ${areas.length} Bangladesh thanas/upazilas, each carrying the delivery zone the
 * server will charge for. public/api/utils/areas.php is generated from the same
 * source, so the price quoted here is the price orders.php recalculates.
 */`;

const tsRows = areas
  .map((a) => `  ['${a.id}',${JSON.stringify(a.name)},${JSON.stringify(a.nameBn)},${JSON.stringify(a.district)},${JSON.stringify(a.districtBn)},${a.zone === 'inside_dhaka' ? 1 : 0}${a.parent ? `,${JSON.stringify(a.parent)}` : ''}],`)
  .join('\n');

const ts = `${BANNER}

export type DeliveryZone = 'inside_dhaka' | 'outside_dhaka';

export interface Area {
  /** Stable ASCII key; this is what the browser sends to orders.php. */
  id: string;
  name: string;
  nameBn: string;
  district: string;
  /** Bengali district name — still what orders.district stores. */
  districtBn: string;
  zone: DeliveryZone;
  /** Set on neighbourhood aliases (e.g. Bashundhara R/A → Vatara). */
  parent?: string;
}

type Row = [string, string, string, string, string, 0 | 1, string?];

const ROWS: Row[] = [
${tsRows}
];

export const AREAS: Area[] = ROWS.map(([id, name, nameBn, district, districtBn, inside, parent]) => ({
  id, name, nameBn, district, districtBn,
  zone: inside ? 'inside_dhaka' : 'outside_dhaka',
  ...(parent ? { parent } : {}),
}));

const BY_ID = new Map(AREAS.map((a) => [a.id, a]));

/** Every district name in Bengali, for the order payload and admin filters. */
export const ALL_DISTRICTS_BN: string[] = ${JSON.stringify(districtsBn.map(([bn]) => bn), null, 0)};

/**
 * The districts the checkout offers, in Bengali alphabetical order. The
 * Bengali name is the value — it is what orders.district stores — and the
 * English name rides along so the picker can be searched in either script.
 */
export const DISTRICTS: { bn: string; en: string }[] = ${districtListLiteral};

const BY_DISTRICT = new Map<string, Area[]>();
for (const area of AREAS) {
  const list = BY_DISTRICT.get(area.districtBn);
  if (list) list.push(area);
  else BY_DISTRICT.set(area.districtBn, [area]);
}
// Bengali-alphabetical within a district. Once the district has cut 603 thanas
// down to a dozen-odd, the list is read rather than searched, and it is read
// in Bengali.
for (const list of BY_DISTRICT.values()) {
  list.sort((a, b) => a.nameBn.localeCompare(b.nameBn, 'bn'));
}

/** The thanas of one district. Empty for a district we do not ship to. */
export function areasInDistrict(districtBn: string): Area[] {
  return BY_DISTRICT.get(districtBn) ?? [];
}

/** True when this is a district the checkout offers. */
export function isKnownDistrict(districtBn: string): boolean {
  return BY_DISTRICT.has(districtBn);
}

export function findArea(id: string): Area | undefined {
  return BY_ID.get(id);
}

/**
 * What to SHOW for a stored thana, anywhere an order is read back.
 *
 * orders.delivery_area holds either an id we generated ('dhanmondi-dhaka') or
 * the text a customer wrote for a place we do not list. Printing the column
 * raw turns the first case into machine output in the middle of an address, so
 * every screen that shows an order goes through here. The checkout asks for the
 * district only and stores it here as well; every address already ends with the
 * district, so that case has nothing to add.
 */
export function areaLabelBn(value: string): string {
  return BY_ID.get(value)?.nameBn ?? (isKnownDistrict(value) ? '' : value);
}

/** English label for the storefront, which is English-only. */
export function areaLabelEn(value: string): string {
  return BY_ID.get(value)?.name ?? (isKnownDistrict(value) ? '' : value);
}

/** orders.district stores the Bengali name; customers see the English one. */
export function districtLabelEn(districtBn: string): string {
  return DISTRICTS.find((d) => d.bn === districtBn)?.en ?? districtBn;
}

/** The zone the server will use. Unknown ids are charged the safe (higher) rate. */
export function zoneForArea(id: string): DeliveryZone {
  return BY_ID.get(id)?.zone ?? 'outside_dhaka';
}

/**
 * The zone a district alone implies — exactly what order_pricing.php falls
 * back to (isDhakaDistrictServer) when the thana is a name it does not know.
 *
 * Note this is coarser than the thana rule: Dhaka DISTRICT includes Savar,
 * Ashulia, Dhamrai, Keraniganj, Nawabganj and Dohar, which as thanas are
 * outside_dhaka. Someone who types a place of their own inside Dhaka district
 * is therefore quoted the city rate. That is the server's rule, not a guess
 * made here, so the quote is always the charge — and the zone stays a visible,
 * editable choice, which is where a wrong one gets corrected.
 */
export function zoneForDistrict(districtBn: string): DeliveryZone {
  return districtBn === 'ঢাকা' ? 'inside_dhaka' : 'outside_dhaka';
}

/**
 * The zone orders.php charges (resolveDeliveryZone): the thana's zone, or the
 * district's for a place we do not list — unless the customer picked the dearer
 * zone. A cheaper pick is never charged, so it must never be quoted either.
 */
export function chargedZone(area: string, districtBn: string, chosen: DeliveryZone | ''): DeliveryZone | '' {
  if (!chosen || chosen === 'outside_dhaka') return chosen;
  return findArea(area) ? zoneForArea(area) : zoneForDistrict(districtBn);
}

/** Lowercase, strip punctuation, collapse spaces — applied to query and haystack alike. */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, ' ').trim();
}

/**
 * Search by English name, Bengali name, or district in either script.
 * Ranked: exact name, name prefix, name substring, then district. Alias rows
 * sort just above their parent thana so "bashundhara" lands on the
 * neighbourhood people know, without displacing an exact thana match.
 */
export function searchAreas(query: string, limit = 8): Area[] {
  const q = norm(query);
  if (!q) return [];
  const scored: { area: Area; score: number }[] = [];
  for (const area of AREAS) {
    const name = norm(area.name);
    const nameBn = norm(area.nameBn);
    const district = norm(area.district);
    const districtBn = norm(area.districtBn);
    let score = Infinity;
    if (name === q || nameBn === q) score = -1;
    else if (name.startsWith(q) || nameBn.startsWith(q)) score = 0;
    else if (name.includes(q) || nameBn.includes(q)) score = 1;
    else if (district.startsWith(q) || districtBn.startsWith(q)) score = 2;
    else if (district.includes(q) || districtBn.includes(q)) score = 3;
    if (score === Infinity) continue;
    // Neighbourhoods rank just above their parent thana, because that is what
    // people type — but never above a thana the query names exactly, or
    // "dhanmondi" would land on "Dhanmondi 27".
    if (area.parent && score >= 0) score -= 0.5;
    scored.push({ area, score });
  }
  scored.sort((a, b) => a.score - b.score || a.area.name.length - b.area.name.length);
  return scored.slice(0, limit).map((s) => s.area);
}
`;

// ── Emit public/api/utils/areas.php ──────────────────────────────────────────

const phpRows = areas
  .map((a) => `    '${a.id}' => ['${a.zone === 'inside_dhaka' ? 'i' : 'o'}', ${JSON.stringify(a.districtBn)}],`)
  .join('\n');

const php = `<?php
/**
 * GENERATED by bin/gen-areas.mjs — do not edit by hand.
 *
 * The authoritative thana -> delivery zone map. src/lib/areas.ts is generated
 * from the same source, so what the browser quotes is what orders.php charges.
 * Map value: ['i'|'o' zone, Bengali district name].
 */

function areasMap(): array
{
    static $map = null;
    if ($map !== null) {
        return $map;
    }
    $map = [
${phpRows}
    ];
    return $map;
}

/** True when the id names a Dhaka City Corporation thana. */
function areaIsInsideDhaka(string $areaId): bool
{
    $map = areasMap();
    return isset($map[$areaId]) && $map[$areaId][0] === 'i';
}

/** 'inside_dhaka' | 'outside_dhaka'. An unknown id is charged the higher rate. */
function areaZone(string $areaId): string
{
    return areaIsInsideDhaka($areaId) ? 'inside_dhaka' : 'outside_dhaka';
}

function areaExists(string $areaId): bool
{
    return isset(areasMap()[$areaId]);
}

/** The Bengali district an area belongs to, or null when the id is unknown. */
function areaDistrictBn(string $areaId): ?string
{
    $map = areasMap();
    return isset($map[$areaId]) ? $map[$areaId][1] : null;
}
`;

// The mock API prices orders the same way the real one does, so an e2e test
// cannot pass against a rule production does not have.
const zonesJson = JSON.stringify(
  Object.fromEntries(areas.map((a) => [a.id, a.zone === 'inside_dhaka' ? 'i' : 'o'])),
  null, 0,
);

mkdirSync(join(ROOT, 'src/lib'), { recursive: true });
mkdirSync(join(ROOT, 'e2e/fixtures'), { recursive: true });
writeFileSync(join(ROOT, 'e2e/fixtures/areas.zones.json'), zonesJson + String.fromCharCode(10), 'utf8');
mkdirSync(join(ROOT, 'public/api/utils'), { recursive: true });
writeFileSync(join(ROOT, 'src/lib/areas.ts'), ts, 'utf8');
writeFileSync(join(ROOT, 'public/api/utils/areas.php'), php, 'utf8');

const inside = areas.filter((a) => a.zone === 'inside_dhaka').length;
console.log(`areas: ${areas.length} total — ${inside} inside_dhaka, ${areas.length - inside} outside_dhaka`);
console.log(`districts: ${districtsBn.length}`);
console.log('wrote src/lib/areas.ts, public/api/utils/areas.php and e2e/fixtures/areas.zones.json');
