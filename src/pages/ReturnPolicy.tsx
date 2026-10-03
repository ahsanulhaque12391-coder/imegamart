import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function ReturnPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>রিটার্ন পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর রিটার্ন পলিসি। ৭ দিনে রিটার্ন, শর্তাবলী ও প্রক্রিয়া জানুন।" />
        <link rel="canonical" href={`${SITE_ORIGIN}/return-policy`} />
        <meta property="og:title" content="রিটার্ন পলিসি | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/return-policy`} />
        <meta property="og:description" content="I Mega Mart এর রিটার্ন পলিসি। ৭ দিনে রিটার্ন, শর্তাবলী ও প্রক্রিয়া জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="রিটার্ন পলিসি">
        <p>আমরা ৭ দিনের রিটার্ন পলিসি অফার করি। পণ্য গ্রহণের ৭ দিনের মধ্যে রিটার্ন করতে পারবেন।</p>
        <section>
          <h2>রিটার্ন শর্তাবলী</h2>
          <ul>
            <li>পণ্য অবশ্যই অব্যবহৃত ও মূল প্যাকেজিংসহ হতে হবে</li>
            <li>ভুল বা ক্ষতিগ্রস্ত পণ্যে সম্পূর্ণ রিফান্ড</li>
            <li>মন পরিবর্তনে রিটার্ন শিপিং চার্জ গ্রাহক বহন করবেন</li>
          </ul>
        </section>
        <section>
          <h2>রিটার্ন প্রক্রিয়া</h2>
          <ol>
            <li><Link to="/contact" className="tap-safe font-medium text-foreground underline underline-offset-4">আমাদের সাথে যোগাযোগ করুন</Link></li>
            <li>রিটার্ন অনুমোদন পান</li>
            <li>পণ্য পাঠান</li>
            <li>পণ্য গ্রহণের ৩-৫ দিনের মধ্যে রিফান্ড (বিস্তারিত <Link to="/refund-policy" className="tap-safe font-medium text-foreground underline underline-offset-4">রিফান্ড পলিসিতে</Link>)</li>
          </ol>
        </section>
      </PolicyLayout>
    </>
  );
}
