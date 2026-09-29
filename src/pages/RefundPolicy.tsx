import { Helmet } from 'react-helmet-async';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function RefundPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>রিফান্ড পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর রিফান্ড পলিসি। রিফান্ড সময়সীমা ও পদ্ধতি জানুন।" />
        <link rel="canonical" href={`${SITE_ORIGIN}/refund-policy`} />
        <meta property="og:title" content="রিফান্ড পলিসি | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/refund-policy`} />
        <meta property="og:description" content="I Mega Mart এর রিফান্ড পলিসি। রিফান্ড সময়সীমা ও পদ্ধতি জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="রিফান্ড পলিসি">
        <p>রিটার্ন অনুমোদিত পণ্যের জন্য আমরা রিফান্ড প্রক্রিয়া করি।</p>
        <section>
          <h2>রিফান্ড সময়সীমা</h2>
          <ul><li>bKash/Nagad: ৩-৫ কর্মদিবস</li><li>ব্যাংক ট্রান্সফার: ৫-৭ কর্মদিবস</li></ul>
        </section>
        <section>
          <h2>রিফান্ড পদ্ধতি</h2>
          <p>যে পদ্ধতিতে পেমেন্ট করেছেন সেই পদ্ধতিতে রিফান্ড করা হবে। COD অর্ডারের ক্ষেত্রে bKash/Nagad এ রিফান্ড করা হবে।</p>
        </section>
      </PolicyLayout>
    </>
  );
}
