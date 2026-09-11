import { Shield, Truck, RotateCcw, Headphones, CreditCard, CheckCircle } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

const features = [
  { icon: Truck, titleBn: 'দ্রুত ডেলিভারি', titleEn: 'Fast Delivery', descBn: 'ঢাকায় ২৪ ঘণ্টা, সারাদেশে ২-৩ দিন', descEn: 'Dhaka 24hrs, Nationwide 2-3 days' },
  { icon: Shield, titleBn: '১০০% অরিজিনাল', titleEn: '100% Authentic', descBn: 'সকল পণ্য অরিজিনাল ও গ্যারান্টিযুক্ত', descEn: 'All products are original & guaranteed' },
  { icon: CreditCard, titleBn: 'নিরাপদ পেমেন্ট', titleEn: 'Secure Payment', descBn: 'bKash, Nagad ও ক্যাশ অন ডেলিভারি', descEn: 'bKash, Nagad & Cash on Delivery' },
  { icon: RotateCcw, titleBn: 'সহজ রিটার্ন', titleEn: 'Easy Returns', descBn: 'সমস্যা হলে সহজেই রিটার্ন করুন', descEn: 'Hassle-free return policy' },
  { icon: Headphones, titleBn: '২৪/৭ সাপোর্ট', titleEn: '24/7 Support', descBn: 'যেকোনো সময় যোগাযোগ করুন', descEn: 'Contact us anytime' },
  { icon: CheckCircle, titleBn: 'বিশ্বস্ত ব্র্যান্ড', titleEn: 'Trusted Brand', descBn: 'হাজারো সন্তুষ্ট গ্রাহক', descEn: 'Thousands of happy customers' },
];

export default function WhyChooseUs() {
  const { lang } = useI18n();
  return (
    <section className="py-12 md:py-20">
      <div className="container">
        <div className="text-center mb-10 md:mb-14">
          <span className="text-[10px] font-semibold text-primary uppercase tracking-[0.25em]">
            {lang === 'bn' ? 'কেন আমাদের বেছে নেবেন' : 'Why Choose Us'}
          </span>
          <h2 className="text-2xl md:text-3xl font-heading font-bold mt-2 tracking-tight">
            {lang === 'bn' ? 'আমাদের প্রতিশ্রুতি' : 'Our Promise'}
          </h2>
          <div className="w-10 h-0.5 bg-primary/40 rounded-full mx-auto mt-3" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 md:gap-6">
          {features.map(({ icon: Icon, titleBn, titleEn, descBn, descEn }) => (
            <div
              key={titleEn}
              className="group relative bg-card rounded-2xl md:rounded-3xl p-5 md:p-7 text-center transition-all duration-500 hover:-translate-y-1 shadow-[0_2px_12px_-4px_hsl(0_0%_0%/0.04)] hover:shadow-[0_12px_40px_-10px_hsl(0_0%_0%/0.08)]"
            >
              <div className="w-11 h-11 md:w-14 md:h-14 rounded-2xl bg-primary/8 flex items-center justify-center mx-auto mb-3 md:mb-4 group-hover:bg-primary/12 transition-colors duration-500">
                <Icon className="w-5 h-5 md:w-6 md:h-6 text-primary" />
              </div>
              <h3 className="text-sm md:text-base font-semibold mb-1.5">{lang === 'bn' ? titleBn : titleEn}</h3>
              <p className="text-[11px] md:text-xs text-muted-foreground/60 leading-relaxed">{lang === 'bn' ? descBn : descEn}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
