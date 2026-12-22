# I Mega Mart — cPanel ডিপ্লয়মেন্ট নির্দেশিকা (রিলিজ `rahammega100`)

এই আর্কাইভে পুরো চালু-যোগ্য ওয়েবসাইট আছে। সার্ভারে **Node.js বা Composer লাগবে না** —
ফ্রন্টএন্ড আগেই বিল্ড করা, আর PHP ব্যাকএন্ডের কোনো বাইরের লাইব্রেরি (vendor) নেই।

> **গুরুত্বপূর্ণ:** এই প্যাকেজ লাইভ সাইটে এখনো কখনো চালানো হয়নি। লোকাল কম্পিউটারে
> আলাদা একটি staging কপিতে পরীক্ষা করা হয়েছে। আসল bKash পেমেন্ট, ইমেইল/SMS ডেলিভারি আর
> Meta/TikTok/GA4 ট্র্যাকিং এখনো যাচাই হয়নি — নিচের ধাপ ১০ অনুযায়ী আপনাকে নিজে যাচাই করতে হবে।

---

## ০. আর্কাইভে কী আছে

```
rahammega100/
├── public_html/          ← ডোমেইনের document root-এ যাবে
│   ├── index.html, assets/, images/, robots.txt, .htaccess, prerender.php
│   ├── api/              ← PHP ব্যাকএন্ড
│   ├── uploads/          ← পণ্যের ছবি/ভিডিও (ভিতরে শুধু সুরক্ষা .htaccess)
│   ├── storage/backups/  ← অ্যাডমিনের ব্যাকআপ (ওয়েব থেকে বন্ধ)
│   └── logs/             ← সার্ভার লগ (ওয়েব থেকে বন্ধ)
├── private/              ← public_html-এর বাইরে, হোম ডিরেক্টরিতে যাবে
│   ├── .env              ← ফাঁকা কনফিগারেশন — এখানেই আসল মান বসাবেন
│   ├── .env.example      ← একই ফাঁকা টেমপ্লেট (রেফারেন্স)
│   └── .htaccess         ← ভুল করে ওয়েবে গেলেও সব অনুরোধ বন্ধ
├── bin/                  ← cron/টার্মিনাল টুল: SMS ও Telegram worker, অ্যাডমিন-পাথ জেনারেটর, ছবি রূপান্তর (convert_images.php)
├── database/migrate.php  ← নিরাপদ, শুধু-যোগ-করা ডাটাবেস মাইগ্রেশন
├── docs/                 ← Telegram সেটআপ, ছবি ও গতি, পেমেন্ট লোগোর উৎস, requirements matrix
├── DEPLOYMENT_BN.md      ← এই ফাইল
└── RELEASE_MANIFEST.txt  ← প্রতিটি ফাইলের SHA-256, আর কোন ফাইল বাদ দেওয়া হয়েছে
```

**ইচ্ছাকৃতভাবে যা নেই:** `api/config.local.php` (পুরনো পাসওয়ার্ড-ফাইল), `api/dev-login.php`
(শুধু ডেভেলপমেন্টের জন্য), `api/bkash/debug.php` (লগইন ছাড়া খোলা ডিবাগ পেজ), কোনো লগ,
ব্যাকআপ, ডাটাবেস ডাম্প, টেস্ট অর্ডার, `node_modules` বা Git ইতিহাস।

---

## ১. সার্ভারের প্রয়োজনীয়তা

| বিষয় | প্রয়োজন |
|---|---|
| PHP | **8.0 বা নতুন** (৮.২-এ পরীক্ষিত)। cPanel → *MultiPHP Manager*-এ ডোমেইনের জন্য PHP 8.2 বেছে নিন |
| PHP extension | `pdo_mysql`, `mbstring`, `curl`, `openssl`, `json`, `fileinfo`, `exif`, `gd` **WebP সহ** (lossless WebP রূপান্তর), `zlib` (অ্যাডমিন ব্যাকআপ)। cPanel → *Select PHP Version* / *MultiPHP INI Editor*-এ চালু আছে কিনা দেখুন। `gd`/WebP না থাকলেও ছবি আপলোড কাজ করে — শুধু WebP কপি তৈরি হয় না, আর আপলোডের উত্তরে তা স্পষ্ট লেখা থাকে |
| ডাটাবেস | MySQL 5.7+ বা MariaDB 10.3+, `utf8mb4` |
| Apache | `mod_rewrite`, `mod_headers` এবং `.htaccess` (AllowOverride) — সাধারণ cPanel-এ আগে থেকেই থাকে |
| HTTPS | বাধ্যতামূলক (cPanel → *SSL/TLS Status* → AutoSSL)। `.htaccess` HSTS পাঠায় |
| Node.js / Composer | **লাগবে না** |

---

## ২. শুরুর আগে ব্যাকআপ (বিদ্যমান সাইট থাকলে বাধ্যতামূলক)

1. **ফাইল:** File Manager → `public_html` সিলেক্ট → *Compress* → `public_html-backup-YYYYMMDD.zip`।
   ফাইলটি ডাউনলোড করে নিজের কাছে রাখুন।
2. **ডাটাবেস:** phpMyAdmin → ডাটাবেস সিলেক্ট → *Export* → *Quick* → SQL। ফাইলটি ডাউনলোড করুন।
   (অথবা cPanel → *Backup* → *Download a MySQL Database Backup*)।
3. **পুরনো কনফিগ:** `public_html/api/config.local.php` থাকলে তার ডাটাবেস নাম, ইউজার ও পাসওয়ার্ড
   গোপনে টুকে রাখুন — ধাপ ৪-এ `.env`-এ বসাবেন। এই ফাইল কাউকে পাঠাবেন না।

---

## ৩. ফাইল কোথায় যাবে

`CPANEL_USER` = আপনার cPanel ইউজারনেম (হোম ডিরেক্টরি `/home/CPANEL_USER`)।

1. File Manager-এ **হোম ডিরেক্টরিতে** (`/home/CPANEL_USER`, public_html-এর ভিতরে নয়) `rahammega100.zip`
   আপলোড করে *Extract* করুন। একটি `rahammega100/` ফোল্ডার তৈরি হবে — কিছুই ওভাররাইট হবে না।
2. File Manager → *Settings* → **Show Hidden Files** চালু করুন (নইলে `.htaccess` ও `.env` দেখা যাবে না)।
3. সরানোর নিয়ম:

| আর্কাইভ থেকে | যাবে | মন্তব্য |
|---|---|---|
| `rahammega100/public_html/` এর **ভিতরের সব কিছু** (`.htaccess` সহ) | `/home/CPANEL_USER/public_html/` | বিদ্যমান সাইটে: একই নামের ফাইল ওভাররাইট হবে। **`uploads/` ফোল্ডারের পুরনো পণ্যের ছবি মুছবেন না** — আর্কাইভে সেখানে শুধু `.htaccess` আছে |
| `rahammega100/private/` (পুরো ফোল্ডার) | `/home/CPANEL_USER/private/` | **কখনো public_html-এর ভিতরে নয়** |
| `rahammega100/bin/` | `/home/CPANEL_USER/bin/` | public_html-এর পাশে থাকতে হবে |
| `rahammega100/database/` | `/home/CPANEL_USER/database/` | public_html-এর পাশে থাকতে হবে |

শেষে কাঠামো এমন হবে:

```
/home/CPANEL_USER/
├── public_html/      (index.html, api/, assets/, .htaccess …)
├── private/.env
├── bin/
└── database/
```

4. **বিদ্যমান সাইটে পুরনো বিপজ্জনক ফাইল মুছুন** (যদি থাকে):
   `public_html/api/bkash/debug.php`, `public_html/api/dev-login.php`।
   `public_html/api/config.local.php` — ধাপ ৪-এ তার মান `.env`-এ বসিয়ে সাইট ঠিকমতো চলছে
   নিশ্চিত হওয়ার পর মুছে দিন। (ফাইলটি থাকলেও `.env`-এর মানই আগে কাজ করবে।)
5. তারপর `rahammega100/` ফোল্ডারটি মুছে ফেলুন।

**Addon ডোমেইন হলে:** document root সরাসরি হোম ডিরেক্টরির নিচে থাকলে
(যেমন `/home/CPANEL_USER/immbd.com/`) সেটিকেই `public_html` হিসেবে ধরুন —
`private/`, `bin/`, `database/` তখনও `/home/CPANEL_USER/`-এ থাকবে।
document root আরও গভীরে হলে (যেমন `public_html/shop/`) সাইট `.env` খুঁজে পাবে না;
সেক্ষেত্রে document root হোমের সরাসরি নিচে একটি ফোল্ডারে দিন।

---

## ৪. `private/.env` পূরণ

`/home/CPANEL_USER/private/.env` খুলে (File Manager → *Edit*) মান বসান। প্রতিটি লাইনের উপরে
ইংরেজিতে ব্যাখ্যা আছে। নিয়ম: `KEY=মান`, `=`-এর আশেপাশে স্পেস নয়। মানে স্পেস বা `#` থাকলে
ডাবল-কোটে লিখুন।

তারপর **পারমিশন 600** দিন: File Manager → ফাইলে রাইট-ক্লিক → *Change Permissions* → শুধু
Owner Read + Write।

### ৪.১ কোন ফিল্ড কেন

| ফিল্ড | বাধ্যতামূলক? | কী দেবেন | ফাঁকা থাকলে |
|---|---|---|---|
| `APP_URL` | হ্যাঁ | `https://immbd.com` (শেষে `/` নয়) | পাসওয়ার্ড-রিসেট ইমেইল পাঠানো বন্ধ থাকে |
| `DB_HOST` | না | ফাঁকা = `localhost` | `localhost` |
| `DB_NAME`, `DB_USER`, `DB_PASS` | হ্যাঁ | cPanel → MySQL Databases থেকে | সব API উত্তর দেয় **503 “Setup incomplete”** — কোনো সংযোগ বা তথ্য ফাঁস হয় না |
| `SETUP_KEY` | শুধু নতুন ইনস্টলের সময় | লম্বা র‍্যান্ডম মান (৪.২) | ইনস্টলার বন্ধ (503) |
| `ADMIN_LOGIN_PATH` | হ্যাঁ (অ্যাডমিনের জন্য) | জেনারেটরের দেওয়া `/s-…` মান (৪.২) | কোনো URL-এ অ্যাডমিন খোলে না — সব চেষ্টা সাধারণ 404 |
| `APP_ENCRYPTION_KEY` | দৃঢ়ভাবে প্রস্তাবিত; MFA চালুর আগে বাধ্যতামূলক | ৬৪ অক্ষরের র‍্যান্ডম hex (৪.২) | MFA-র গোপন তথ্য ডাটাবেস-পাসওয়ার্ড থেকে তৈরি চাবিতে এনক্রিপ্ট হয় |
| `TRUSTED_PROXIES` | না | শুধু নিজের নিয়ন্ত্রিত প্রক্সি থাকলে তার IP/CIDR | ফাঁকা রাখাই নিরাপদ |
| `MIM_SMS_USERNAME`, `MIM_SMS_API_KEY`, `MIM_SMS_SENDER` | না (তিনটি একসাথে) | MIM প্যানেল থেকে | SMS বন্ধ থাকে, অর্ডার স্বাভাবিক চলে |
| `MIM_SMS_BASE_URL`, `MIM_SMS_TIMEOUT` | না | সাধারণত ফাঁকা | ডিফল্ট `https://api.mimsms.com`, ২০ সেকেন্ড |
| `CUSTOMER_MAIL_*` | না | SMTP তথ্য | গ্রাহকের ভেরিফিকেশন/রিসেট ইমেইল পার্ক হয়ে থাকে |
| `ADMIN_MAIL_*` | না | SMTP তথ্য | অ্যাডমিন রিসেট/নিরাপত্তা ইমেইল পার্ক হয়ে থাকে |
| `ORDER_MAIL_*` | না | SMTP তথ্য | অর্ডার রসিদ ইমেইল পার্ক হয়ে থাকে |
| `TELEGRAM_ENABLED`, `TELEGRAM_BOT_ALIASES`, `TELEGRAM_BOT_<নাম>_TOKEN` / `_EXPECTED_USERNAME`, `TELEGRAM_DESTINATION_ALIASES`, `TELEGRAM_DEST_<নাম>_BOT_ALIAS` / `_CHAT_ID` / `_MESSAGE_THREAD_ID` | না | বিস্তারিত: `docs/TELEGRAM_LEADS_BN.md` (প্রথম প্রোফাইল MAIN = @imega_mart_bot, প্রথম গন্তব্য OWNER) | Telegram বন্ধ; চেকআউটে কোনো প্রভাব নেই। একটি প্রোফাইল/গন্তব্য অসম্পূর্ণ হলে শুধু সেটিই বন্ধ |
| `CHECKOUT_LEAD_IDLE_MINUTES`, `CHECKOUT_LEAD_RETENTION_DAYS` | না | কত মিনিট নিষ্ক্রিয় থাকলে লিড (৫–১৪৪০), ড্রাফট কত দিন রাখা হবে (১–৩৬৫) | ১৫ মিনিট ও ৩০ দিন (অ্যাডমিনেও বদলানো যায়) |

**এখানে নেই (অ্যাডমিন প্যানেলে সেট করতে হয়, ডাটাবেসে সংরক্ষিত):** bKash মার্চেন্ট গেটওয়ে
(Admin → Courier & Payment → bKash), bKash/Nagad/Rocket রিসিভিং নম্বর
(Admin → Settings → Payment), Pathao/Steadfast/RedX কুরিয়ার, আর Meta/TikTok/GA4/GTM ট্র্যাকিং
(Admin → Settings → Tracking)। সংরক্ষিত bKash/কুরিয়ার credential ডাটাবেস নাম + পাসওয়ার্ড থেকে
তৈরি চাবিতে এনক্রিপ্ট থাকে — **পরে ডাটাবেস পাসওয়ার্ড বদলালে সেগুলো আবার দিতে হবে।**

### ৪.২ গোপন মান ও অ্যাডমিন পাথ নিরাপদে তৈরি

কোনো ডিফল্ট বা উদাহরণ মান ব্যবহার করবেন না, অন্য সাইট থেকে কপি করবেন না, ইমেইল/চ্যাটে
পাঠাবেন না। cPanel → **Terminal** (বা SSH) থেকে চালান:

```bash
# SETUP_KEY (৪৮ অক্ষর)
php -r "echo bin2hex(random_bytes(24)), PHP_EOL;"

# APP_ENCRYPTION_KEY (৬৪ অক্ষর) — একবার সেট করে আর কখনো বদলাবেন না
php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"

# ADMIN_LOGIN_PATH — ছাপানো ADMIN_LOGIN_PATH=/s-... লাইনটি .env-এ বসান
php ~/bin/generate_admin_path.php
```

Terminal না থাকলে নিজের কম্পিউটারের যেকোনো PHP দিয়ে একই কমান্ড চালাতে পারেন, অথবা
`openssl rand -hex 32` দিয়ে। অ্যাডমিন পাথ গোপন রাখুন; তবে এটি শুধু অনুমান ঠেকায় —
প্রতিটি অ্যাডমিন API আলাদাভাবে লগইন ও রোল যাচাই করে।

### ৪.৩ ইমেইল প্রোফাইল ম্যাপিং ও প্রোভাইডার সেটআপ

| প্রোফাইল | কোন ইমেইল | ডিফল্ট প্রেরক |
|---|---|---|
| `CUSTOMER_MAIL_*` | গ্রাহকের সাইন-আপ ভেরিফিকেশন, গ্রাহকের পাসওয়ার্ড রিসেট | `noreply@immbd.com` |
| `ADMIN_MAIL_*` | অ্যাডমিন পাসওয়ার্ড রিসেট, নিরাপত্তা নোটিশ | `noreply.admin@immbd.com` |
| `ORDER_MAIL_*` | ঐচ্ছিক অর্ডার রসিদ ও আপডেট | `order@immbd.com` |

- প্রতিটি প্রোফাইলের জন্য মেইলবক্সটি আসলে থাকতে হবে (cPanel → *Email Accounts*)।
  SMTP হোস্ট/পোর্ট *Connect Devices* পেজে পাবেন। `ENCRYPTION=ssl` হলে পোর্ট 465,
  `tls` হলে 587।
- প্রেরকের ডোমেইন ও সাইটের ডোমেইন — দুটিই এখন `immbd.com`। ইমেইল স্প্যামে
  না যাওয়ার জন্য **immbd.com**-এর DNS-এ SPF, DKIM ও DMARC ঠিক করুন
  (cPanel → *Email Deliverability*)।
- **MIM SMS:** MIM প্যানেলে API key **Activate** করুন এবং এই সার্ভারের **IP ও ডোমেইন
  whitelist** করুন। Sender ID ঠিক যেভাবে রেজিস্টার্ড সেভাবে দিন।

---

## ৫. ডাটাবেস সেটআপ ও মাইগ্রেশন

**কখনো `setup.php?reset=true` চালাবেন না** — এটি সব টেবিল মুছে ফেলে। বিদ্যমান ডাটাবেসে
ইনস্টলার (`setup.php`) চালানোর দরকার নেই।

### ৫.ক নতুন ইনস্টল (খালি ডাটাবেস)

1. cPanel → **MySQL Databases** → নতুন ডাটাবেস তৈরি → নতুন ইউজার (শক্তিশালী পাসওয়ার্ড) →
   ইউজারকে ডাটাবেসে যোগ করে **ALL PRIVILEGES** দিন।
2. `.env`-এ `APP_URL`, `DB_*`, `SETUP_KEY` বসান।
3. ব্রাউজারে একবার খুলুন:
   `https://YOUR-DOMAIN/api/setup.php?key=আপনার_SETUP_KEY`
   উত্তরে (JSON) টেবিল তৈরির ফল ও **প্রথম অ্যাডমিনের ইমেইল ও এককালীন পাসওয়ার্ড** থাকবে —
   এখনই নিরাপদে টুকে রাখুন, আর দেখানো হবে না।
4. **আলাদা মাইগ্রেশন লাগবে না।** ইনস্টলার সব টেবিল, কলাম ও ইনডেক্স নিজেই তৈরি করে — উত্তরের
   `"schema": "all tables"` লাইনে `"status": "OK"` আর `missing_after` খালি থাকবে। Terminal থাকলে যাচাই:
   `php ~/database/migrate.php --status` → “Nothing missing against the schema manifest.”
   পরে কখনো কোনো টেবিল/কলাম বাদ পড়লে অ্যাডমিন → **Database** পেজ খুললে (আর প্রতিবার অ্যাডমিন লগইনের পর)
   তা স্বয়ংক্রিয়ভাবে যোগ হয়। এটি শুধু যোগ করে — কোনো টেবিল, কলাম বা ডাটা মোছে না। একই পেজে সব টেবিল দেখা,
   সব টেবিলে একসাথে খোঁজা ও “Check tables” (MySQL CHECK TABLE) আছে; পাসওয়ার্ড, টোকেন ও কী সবসময় লুকানো।
5. `.env`-এ `SETUP_KEY=` আবার **ফাঁকা** করুন। এরপর `setup.php` 503 দেবে।
6. ইনস্টলার কিছু **ডেমো পণ্য/ক্যাটাগরি/কুপন/রিভিউ** (`is_demo = 1`) যোগ করে। আসল পণ্য যোগের
   আগে অ্যাডমিন প্যানেল থেকে সেগুলো মুছুন, অথবা phpMyAdmin → SQL-এ (**শুধু নতুন ইনস্টলে**,
   কোনো আসল অর্ডার হওয়ার আগে):
   ```sql
   DELETE FROM reviews    WHERE is_demo = 1;
   DELETE FROM coupons    WHERE is_demo = 1;
   DELETE FROM products   WHERE is_demo = 1;
   DELETE FROM categories WHERE is_demo = 1;
   ```

### ৫.খ বিদ্যমান সাইট আপগ্রেড

1. ধাপ ২-এর ডাটাবেস ব্যাকআপ নিশ্চিত করুন।
2. `.env`-এ পুরনো `config.local.php`-এর **একই** `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`
   বসান (একই মান রাখলে সংরক্ষিত bKash/কুরিয়ার credential ঠিক থাকে)। `SETUP_KEY` ফাঁকা রাখুন।
3. ফাইল আপলোডের পর আগে অবস্থা দেখুন, তারপর মাইগ্রেশন চালান:
   ```bash
   php ~/database/migrate.php --status
   php ~/database/migrate.php
   ```
   এটি শুধু নতুন টেবিল, কলাম ও ইনডেক্স **যোগ করে** — কিছু মোছে না বা বদলায় না।
   কিছু মডিউল (পেমেন্ট সেটিংস, গ্রাহক, রিভিউ, সাবস্ক্রাইবার) প্রথম ব্যবহারের সময় নিজের কলাম
   নিজেই যোগ করে — এটি আগের মতোই।

**ক্রম সংক্ষেপে:** ব্যাকআপ → ফাইল বসানো → `.env` → (নতুন হলে `setup.php` একবার) →
`migrate.php` → `SETUP_KEY` ফাঁকা → (ঐচ্ছিক) ছবি রূপান্তর (৫.গ) → যাচাই।

### ৫.গ বিদ্যমান ছবি lossless WebP-তে রূপান্তর (ঐচ্ছিক, আবার চালানো নিরাপদ)

আর্কাইভের `public_html/images/`-এর রূপান্তরিত কপি (`*.ll.webp`, `*.w480.webp` …) আগে থেকেই আছে।
আপনার সার্ভারের **আপলোড করা পণ্যের ছবি** (`uploads/products/`) রূপান্তর করতে Terminal থেকে:

```bash
# ১) শুধু দেখা — কিছুই লেখে না
php ~/bin/convert_images.php --root=/home/CPANEL_USER/public_html --dirs=images,uploads/products
# ২) রূপান্তর — মূল ফাইলগুলোর কপি আগে ব্যাকআপ ফোল্ডারে যায় (public_html-এর বাইরে হতেই হবে)
php ~/bin/convert_images.php --root=/home/CPANEL_USER/public_html --dirs=images,uploads/products \
    --apply --backup=/home/CPANEL_USER/private/image-originals --report=/home/CPANEL_USER/private/image-report.json
# ৩) সব ঠিক থাকলে ডাটাবেসের ছবির লিংক নতুন ফাইলে বদলান (ফাইল তৈরি হওয়ার পরেই)
php ~/bin/convert_images.php --root=/home/CPANEL_USER/public_html --dirs=images,uploads/products \
    --apply --update-db --backup=/home/CPANEL_USER/private/image-originals --report=/home/CPANEL_USER/private/image-report-db.json
```

- **Lossless** শুধু — কোনো quality সেটিং নয়; প্রতিটি WebP মূল ছবির সাথে পিক্সেল-পিক্সেল মিলিয়ে তবেই রাখা হয়।
  মূল ফাইল কখনো মোছা বা বদলানো হয় না।
- সাধারণ ছবির (JPEG) lossless কপি প্রায়ই **বড়** হয় — তখন সাইট মূল JPEG-ই দেখায়, আর ছোট মাপের কপি (৪৮০/৯৬০px)
  শুধু যেখানে সত্যিই ছোট সেখানেই ব্যবহার হয়। রিপোর্টে প্রতিটি ব্যতিক্রম লেখা থাকে।
- অ্যানিমেটেড GIF, non-sRGB রঙের প্রোফাইলওয়ালা ছবি, অনেক বড় ছবি, favicon ও `logo.png` বদলানো হয় না।
- বারবার চালালে আগে রূপান্তরিত (অপরিবর্তিত) ফাইল বাদ যায়। থেমে গেলে আবার চালান — যেখান থেকে থেমেছিল সেখান থেকে চলবে।
- **ফেরত নিতে:** রিপোর্টের `dbChanges`-এ প্রতিটি পুরনো/নতুন লিংক আছে; পুরনো লিংকের ফাইলগুলো যেমন ছিল তেমনই আছে।
- নতুন আপলোড স্বয়ংক্রিয়ভাবে একই নিয়মে রূপান্তরিত হয় (আর আগের মতো ৪:৫ মাপে কেটে ফেলা হয় না)।

---

## ৬. প্রথম অ্যাডমিন সেটআপ (নিরাপদ পদ্ধতি)

1. `.env`-এ `ADMIN_LOGIN_PATH` ও `APP_ENCRYPTION_KEY` বসানো আছে কিনা নিশ্চিত করুন।
2. `https://YOUR-DOMAIN/s-…` (আপনার পাথ) খুলুন → নতুন ইনস্টলে ধাপ ৫.ক-এর ইমেইল ও এককালীন
   পাসওয়ার্ড দিয়ে লগইন করুন (আপগ্রেডে আগের অ্যাকাউন্ট)।
3. **সঙ্গে সঙ্গে পাসওয়ার্ড বদলান** (Admin → Settings)।
4. Admin → Settings থেকে **দুই-ধাপ লগইন (TOTP MFA)** চালু করুন এবং recovery code নিরাপদে রাখুন।
5. অন্য কর্মীদের আলাদা অ্যাকাউন্ট দিন, সবচেয়ে কম দরকারি রোলে (viewer / moderator / admin)।
   একটি অ্যাকাউন্ট একাধিক জন শেয়ার করবেন না।
6. কেউ অ্যাডমিন পাথ জেনে গেলে নতুন পাথ জেনারেট করে `.env`-এ বদলান — পুরনো পাথ তখন 404 দেবে।

---

## ৭. ফোল্ডার পারমিশন

| পাথ | পারমিশন |
|---|---|
| সব ফোল্ডার | `755` |
| সব ফাইল | `644` |
| `private/.env` | **`600`** |
| `public_html/uploads/products/` | `755` (PHP এখানে ছবি লেখে) |
| `public_html/storage/backups/` | `755` (অ্যাডমিন ব্যাকআপ লেখে; ওয়েব থেকে বন্ধ) |
| `public_html/logs/` | `755` (সার্ভার লগ; ওয়েব থেকে বন্ধ) |

**কখনো `777` দেবেন না।** cPanel-এ PHP আপনার নিজের ইউজার হিসেবে চলে, তাই `755`-ই যথেষ্ট।
আপলোড ব্যর্থ হলে (“Upload directory is not writable”) ফোল্ডারের মালিক আপনার cPanel ইউজার
কিনা দেখুন।

---

## ৮. Cron জব (cPanel → Cron Jobs)

প্রথমে PHP-র পুরো পাথ জানুন (Terminal-এ `which php`)। সাধারণত `/usr/local/bin/php`,
অথবা নির্দিষ্ট ভার্সনের জন্য `/opt/cpanel/ea-php82/root/usr/bin/php`।
লগের জন্য একবার ফোল্ডার তৈরি করুন: `mkdir -p ~/private/logs`

```cron
# SMS/ইমেইল আউটবক্স পাঠানো — প্রতি ৫ মিনিটে
*/5 * * * * IMEGAMART_ENV_FILE=/home/CPANEL_USER/private/.env /usr/local/bin/php /home/CPANEL_USER/bin/sms_worker.php --limit=25 >> /home/CPANEL_USER/private/logs/sms_worker.log 2>&1

# SMS ডেলিভারি রিপোর্ট মেলানো — প্রতি ৩০ মিনিটে
*/30 * * * * IMEGAMART_ENV_FILE=/home/CPANEL_USER/private/.env /usr/local/bin/php /home/CPANEL_USER/bin/sms_worker.php --reconcile >> /home/CPANEL_USER/private/logs/sms_worker.log 2>&1

# মেয়াদোত্তীর্ণ প্রচেষ্টা/IP রেকর্ড পরিষ্কার — প্রতিদিন রাত ৩:১৫
15 3 * * * IMEGAMART_ENV_FILE=/home/CPANEL_USER/private/.env /usr/local/bin/php /home/CPANEL_USER/bin/sms_worker.php --purge >> /home/CPANEL_USER/private/logs/sms_worker.log 2>&1

# চেকআউট লিড + Telegram — প্রতি মিনিটে (নিষ্ক্রিয় ড্রাফট → লিড, মেয়াদ শেষে তথ্য মোছা, Telegram পাঠানো/এডিট)
* * * * * IMEGAMART_ENV_FILE=/home/CPANEL_USER/private/.env /usr/local/bin/php /home/CPANEL_USER/bin/telegram_worker.php >> /home/CPANEL_USER/private/logs/telegram_worker.log 2>&1

# দৈনিক ডাটাবেস ব্যাকআপ — প্রতি মিনিটে ডাকলেও দিনে একবারই হয় (রাত ৩টার পর); ১৪ দিন থাকে
* * * * * IMEGAMART_ENV_FILE=/home/CPANEL_USER/private/.env /usr/local/bin/php /home/CPANEL_USER/bin/backup_worker.php >> /home/CPANEL_USER/private/logs/backup_worker.log 2>&1
```

Telegram ওয়ার্কার SMS/ইমেইল ওয়ার্কারের কাজ ধরে না, আর SMS ওয়ার্কারও Telegram-এর কাজ ধরে না। Telegram বন্ধ থাকলেও
এটি চালু রাখুন: লিডের অবস্থা ও ৩০ দিনের ডাটা-মোছা এটিই করে।

- `CPANEL_USER` ও PHP পাথ নিজের মতো বদলান।
- MIM বা SMTP সেট না থাকলে worker কিছু পাঠায় না, শুধু বার্তাগুলো অপেক্ষায় রাখে — এটি নিরাপদ।
- ফাইলগুলো অন্য জায়গায় রাখলে কমান্ডের শুরুতে
  `IMEGAMART_API_DIR=/home/CPANEL_USER/public_html/api` যোগ করুন।
- লগ ফাইল মাঝে মাঝে দেখুন/খালি করুন।

---

## ৯. ব্যাকআপ, আপগ্রেড ও রোলব্যাক

**নিয়মিত ব্যাকআপ:** cPanel → *Backup* (সাপ্তাহিক পূর্ণ ব্যাকআপ ডাউনলোড), অথবা
Admin → Backups থেকে JSON ব্যাকআপ তৈরি করে ডাউনলোড করুন (সার্ভারে ১৪ দিন পর মুছে যায়)।
`private/.env`-এর একটি কপি অফলাইনে, নিরাপদ জায়গায় রাখুন।

**পরবর্তী আপগ্রেড:** ধাপ ২ (ব্যাকআপ) → নতুন আর্কাইভ হোমে এক্সট্র্যাক্ট → ধাপ ৩-এর মতো ফাইল
বসান (**`private/.env` ওভাররাইট করবেন না** — নতুন কী থাকলে `.env.example` দেখে শুধু সেই
লাইনগুলো যোগ করুন) → `php ~/database/migrate.php` → ধাপ ১০।

**রোলব্যাক:**
1. `public_html` খালি না করে ব্যাকআপ zip (ধাপ ২) থেকে পুরনো ফাইল ফিরিয়ে আনুন।
   `uploads/` আলাদা রাখুন, যাতে নতুন আপলোড হারিয়ে না যায়।
2. পুরনো সংস্করণ `config.local.php` চাইলে সেটিও ফিরিয়ে দিন।
3. ডাটাবেস সাধারণত ফেরাতে হয় না — মাইগ্রেশন শুধু যোগ করে, পুরনো কোড নতুন টেবিল উপেক্ষা করে।
   ডাটা নষ্ট হলেই শুধু SQL ব্যাকআপ ইমপোর্ট করুন — মনে রাখবেন, ব্যাকআপের পরের অর্ডারগুলো
   তাতে হারাবে।

---

## ১০. ডিপ্লয়-পরবর্তী যাচাই (ক্রমানুসারে)

| # | যাচাই | প্রত্যাশিত ফল |
|---|---|---|
| 1 | `https://YOUR-DOMAIN/` | হোমপেজ খোলে; পণ্যের ছবি দেখা যায় |
| 2 | `https://YOUR-DOMAIN/api/products.php?limit=1` | `"success":true` সহ JSON |
| 3 | `https://YOUR-DOMAIN/api/setup.php` (SETUP_KEY ফাঁকা করার পর) | 503 “Setup is disabled” |
| 4 | `https://YOUR-DOMAIN/api/config.local.php`, `/api/dev-login.php`, `/api/bkash/debug.php` | 404 (ফাইল নেই) |
| 5 | `https://YOUR-DOMAIN/logs/server.log`, `/storage/backups/` | 403 বা 404 |
| 6 | আপনার অ্যাডমিন পাথ / একটি ভুল পাথ | লগইন পেজ / সাধারণ 404 |
| 7 | একটি পণ্যের পেজ, ভিডিও ট্যাব (থাকলে), কার্টে যোগ | স্বাভাবিক কাজ করে |
| 8 | নিজের ফোন নম্বর দিয়ে একটি **COD অর্ডার** | Admin → Orders-এ ক্যাটালগের নাম ও দামে দেখা যায়। পরীক্ষার পর অর্ডারটি বাতিল করুন |
| 9 | পেমেন্ট | bKash, Nagad, Rocket ও upay চারটির লোগোই দেখায়; যেটি চালু নয় বা নম্বর নেই সেটি "এই মুহূর্তে চালু নেই"। Admin → Settings → Payment-এ অবস্থা দেখুন। bKash গেটওয়ে চালু করলে প্রথমে **sandbox** মোডে পরীক্ষা করুন, তারপর live-এ ছোট অঙ্কে একবার |
| 10 | SMS | Admin → Order Guard & SMS → স্ট্যাটাসে MIM “configured”; নিজের নম্বরে Test SMS; ৫ মিনিটের মধ্যে cron লগে worker চলার চিহ্ন |
| 11 | ইমেইল | নিজের ইমেইলে গ্রাহক/অ্যাডমিন “পাসওয়ার্ড ভুলে গেছি” — ইমেইল আসে, লিংক `APP_URL`-এ যায় |
| 12 | ট্র্যাকিং | Meta Events Manager → Test Events, TikTok Events Manager, GA4 DebugView-এ PageView ও একটি পরীক্ষামূলক অর্ডারের Purchase একবারই আসে |
| 13 | `https://YOUR-DOMAIN/api/sitemap.php`, `/robots.txt` | বৈধ XML / টেক্সট |
| 14 | Telegram (সেটআপ করলে) | অ্যাডমিন → Order Guard & SMS → Telegram: বট ও চ্যাট যাচাই → OWNER চালু → **টেস্ট নোটিফিকেশন** আপনার চ্যাটে আসে। আসল গ্রাহক নয়, কৃত্রিম নাম/নম্বরে একটি টেস্ট অর্ডার ও একটি অসম্পূর্ণ চেকআউট দিয়ে দুটো বার্তা একবার করে আসে কিনা দেখুন |
| 15 | স্বয়ংক্রিয় চেকআউট ড্রাফট | চেকআউটে কোনো টিকবক্স নেই। কৃত্রিম নাম ও নম্বর দিয়ে পণ্য রেখে ১৫ মিনিট অপেক্ষা করলে অ্যাডমিন → **Leads**-এ লিড দেখা যায় (Telegram সেট থাকলে বার্তাও)। অর্ডার দিলে লিড অ্যালার্ট যায় না |
| 16 | `https://YOUR-DOMAIN/privacy-policy` | গোপনীয়তা নীতি খোলে (ফুটারেও লিংক) |
| 17 | ছবি | হোম, শপ ও পণ্যের পেজে সব ছবি দেখা যায়; ৫.গ চালালে রিপোর্টে `failed: 0` |

কোনো API “Setup incomplete” (503) দিলে `.env`-এর `DB_*` আবার দেখুন। “Service temporarily
unavailable” (500) দিলে ডাটাবেস ইউজার/পাসওয়ার্ড/প্রিভিলেজ দেখুন; বিস্তারিত কারণ
`public_html/logs/server.log`-এ থাকে, ব্রাউজারে কখনো দেখানো হয় না।

---

## ১১. এখনো যা বাকি / জানা সীমাবদ্ধতা

- আসল Telegram-এ বার্তা পৌঁছানো যাচাই হয়নি — বট টোকেন (পুরনোটি BotFather-এ বাতিল করে নতুন) ও chat ID এখনো
  দেওয়া হয়নি; সব পরীক্ষা নকল Telegram দিয়ে। সেটআপ: `docs/TELEGRAM_LEADS_BN.md`।
- লাইভ bKash পেমেন্ট, ইমেইল ডেলিভারি, MIM SMS ডেলিভারি এবং Meta/TikTok/GA4-এ ইভেন্ট পৌঁছানো
  **যাচাই হয়নি** — এগুলোর credential কখনো দেওয়া হয়নি। ধাপ ১০-এর ৯–১২ নিজে করুন।
- প্রোডাকশন সার্ভারে এই রিলিজ কখনো চালানো হয়নি; লোকালে একটি পরিষ্কার staging কপিতে পরীক্ষিত।
- গতির মাপ লোকাল ল্যাব-মাপ (Chrome emulation, ধীর CPU ও নেটওয়ার্ক) — আসল ব্যবহারকারীর (field) গতি বা cPanel
  সার্ভারের লেটেন্সি এতে প্রমাণ হয় না। বিস্তারিত: `docs/IMAGES_AND_SPEED_BN.md`।
- মোবাইল যাচাই emulation-এ; আসল ফোনে (বিশেষত iPhone Safari-র কী-বোর্ড) একবার হাতে দেখে নিন।
- ডেস্কটপ Firefox-এ ইউটিউব ভিডিওর ফুলস্ক্রিন একবার হাতে পরীক্ষা করা বাকি
  (Chrome ও Safari/WebKit-এ কাজ করে)।
- আংশিক ডেলিভারি/রিফান্ড, প্যাকিং স্লিপ/ইনভয়েস ও `.xlsx` এক্সপোর্ট তৈরি করা হয়নি।
- এই পূর্ণ রিলিজে চেকআউট-নিরাপত্তার সংশোধন আগে থেকেই আছে; আলাদা ছোট প্যাচটি
  (`deploy/checkout-security`) এর সাথে দরকার নেই।
