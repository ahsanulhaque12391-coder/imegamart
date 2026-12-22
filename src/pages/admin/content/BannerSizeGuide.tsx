import { Image as ImageIcon, Monitor, Smartphone, Ruler } from 'lucide-react';

/**
 * Exact homepage banner sizes, measured from the live layout:
 * - Section container: max 1280px, padding 12px phone / 24px tablet / 32px desktop.
 * - Main frame aspect: 1718/916. With both side tiles on desktop the grid is
 *   2.05fr / 1fr with a 14px gap, so at 1280px+ the main banner displays
 *   about 808×431 and each tile about 394×208.
 * - Side tiles take an optional 1200×635 image (title/subtitle overlay it)
 *   or stay plain text/colour blocks; desktop-only, phones show only the
 *   main banner.
 */
const cards = [
  {
    title: '1 · Main banner (Hero Slides)',
    size: '1718 × 916 px',
    aspect: 'Aspect ratio 1718:916 ≈ 1.88 : 1',
    lines: [
      'একই image phone + PC দুই জায়গাতেই চলবে — আলাদা phone banner লাগবে না।',
      'PC display: side tile সহ ≈ 808 × 431 px · tile দুটো off থাকলে ≈ 1216 × 648 px।',
      'Phone display: 390px phone-এ ≈ 366 × 195 px · ছোট 320px phone-এ ≈ 296 × 158 px · বড় 430px phone-এ ≈ 406 × 217 px।',
      'Format: WebP/JPG, target ≤ 300 KB। Text/product চারদিকে অন্তত 6% margin রেখে বসান; নিচের মাঝখানে dots আর PC-তে দুই পাশে arrow থাকে।',
      '1000 × 400 px (2.5:1) ব্যবহার করবেন না — ratio না মিললে দুই পাশে ফাঁকা band আসবে।',
    ],
  },
  {
    title: '2 · Side tile 1 (উপরেরটা, desktop only)',
    size: '1200 × 635 px upload',
    aspect: 'Aspect ratio 1200:635 ≈ 1.89 : 1',
    lines: [
      'Hero Tiles tab-এ image upload আছে: 1200 × 635 px, WebP/JPG, ≤ 300 KB। Image দিলে tile জুড়ে ছবি, title/subtitle ছবির উপর।',
      'PC display: 1280px+ screen-এ ≈ 394 × 208 px · 1024px screen-এ ≈ 339 × 163 px। Phone-এ দেখায় না।',
      'Text ছবির ভিতরে বানালে title/subtitle খালি রাখুন; না হলে title ছোট, subtitle 1–2 line। গুরুত্বপূর্ণ অংশ মাঝখানে রাখুন — পাশ সামান্য crop হতে পারে।',
    ],
  },
  {
    title: '3 · Side tile 2 (নিচেরটা, desktop only)',
    size: '1200 × 635 px upload',
    aspect: 'Aspect ratio 1200:635 ≈ 1.89 : 1',
    lines: [
      'Tile 1-এর মতোই: 1200 × 635 px image upload, অথবা image ছাড়া text/colour tile। Phone-এ দেখায় না।',
      'PC display: 1280px+ screen-এ ≈ 394 × 208 px · 1024px screen-এ ≈ 339 × 163 px। দুটো tile-এর মাঝে 14px gap।',
      'শুধু একটা tile on থাকলে সেটা পুরো height নেয় (≈ 394 × 431 px); দুটোই off থাকলে main banner full width হয়।',
    ],
  },
];

export default function BannerSizeGuide() {
  return (
    <section aria-label="Banner size guide" className="rounded-2xl border border-primary/15 bg-[#fdeef0]/60 p-4">
      <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
        <Ruler className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        Banner size guide — কোন banner কত px
      </h3>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Phone: শুধু main banner</span>
        <span className="inline-flex items-center gap-1"><Monitor className="h-3.5 w-3.5" aria-hidden="true" /> PC: main banner + 2 side tile</span>
        <span className="inline-flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" aria-hidden="true" /> Ratio ঠিক থাকলে phone/PC সব জায়গায় optimized দেখাবে</span>
      </p>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {cards.map((card) => (
          <article key={card.title} className="min-w-0 rounded-xl border border-gray-100 bg-white p-3.5">
            <h4 className="text-[13px] font-bold text-foreground">{card.title}</h4>
            <p className="mt-1.5 text-lg font-extrabold leading-tight text-primary">{card.size}</p>
            <p className="text-xs font-semibold text-gray-600">{card.aspect}</p>
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-gray-700">
              {card.lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}
