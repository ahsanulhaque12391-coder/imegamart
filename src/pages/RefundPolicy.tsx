import { Helmet } from 'react-helmet-async';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function RefundPolicy() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>Refund Policy | I Mega Mart</title>
        <meta name="description" content="I Mega Mart refund policy: refund timelines and methods." />
        <link rel="canonical" href={`${SITE_ORIGIN}/refund-policy`} />
        <meta property="og:title" content="Refund Policy | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/refund-policy`} />
        <meta property="og:description" content="I Mega Mart refund policy: refund timelines and methods." />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Refund Policy">
        <p>We process refunds for products whose return has been approved.</p>
        <section>
          <h2>Refund timeline</h2>
          <ul><li>bKash/Nagad: 3-5 working days</li><li>Bank transfer: 5-7 working days</li></ul>
        </section>
        <section>
          <h2>Refund method</h2>
          <p>Refunds go back to the method you paid with. Cash on delivery orders are refunded by bKash/Nagad.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
