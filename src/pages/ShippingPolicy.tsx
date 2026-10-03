import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useDeliveryCharges } from '@/hooks/useSettings';
import { useFormat } from '@/lib/format';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function ShippingPolicy() {
  const shareImage = useShareImage();
  const { data: delivery } = useDeliveryCharges();
  const fmt = useFormat();

  return (
    <>
      <Helmet>
        <title>শিপিং পলিসি | I Mega Mart</title>
        <meta name="description" content="I Mega Mart এর শিপিং পলিসি। ডেলিভারি সময়, চার্জ ও প্রক্রিয়া জানুন।" />
        <link rel="canonical" href={`${SITE_ORIGIN}/shipping-policy`} />
        <meta property="og:title" content="শিপিং পলিসি | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/shipping-policy`} />
        <meta property="og:description" content="I Mega Mart এর শিপিং পলিসি। ডেলিভারি সময়, চার্জ ও প্রক্রিয়া জানুন।" />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="শিপিং পলিসি">
        <section>
          <h2>ডেলিভারি সময়</h2>
          <ul><li>ঢাকার ভিতরে: ২-৩ কর্মদিবস</li><li>ঢাকার বাইরে: ৩-৫ কর্মদিবস</li></ul>
        </section>
        <section>
          <h2>ডেলিভারি চার্জ</h2>
          {delivery ? (
            <ul>
              <li>ঢাকা জেলার ভিতরে: {fmt.price(delivery.insideDhaka)}</li>
              <li>ঢাকা জেলার বাইরে: {fmt.price(delivery.outsideDhaka)}</li>
              {delivery.freeDeliveryMinAmount && <li>{fmt.price(delivery.freeDeliveryMinAmount)} বা বেশি অর্ডারে ডেলিভারি ফ্রি</li>}
            </ul>
          ) : (
            <p>চেকআউটে জেলা নির্বাচন করলে আপনার অর্ডারের ডেলিভারি চার্জ দেখানো হবে।</p>
          )}
          <p className="text-[15px] text-muted-foreground">অর্ডার দেওয়ার সময় আমাদের সার্ভার এই চার্জই হিসাব করে।</p>
        </section>
        <section>
          <h2>ডেলিভারি প্রক্রিয়া</h2>
          <p>অর্ডার কনফার্ম হওয়ার পর আমরা আপনাকে ফোনে যোগাযোগ করবো। প্রোডাক্ট শিপমেন্ট হলে ট্র্যাকিং নম্বর পাঠানো হবে। <Link to="/track-order" className="tap-safe font-medium text-foreground underline underline-offset-4">অর্ডার ট্র্যাক</Link> পেজেও অবস্থা দেখতে পারবেন।</p>
        </section>
      </PolicyLayout>
    </>
  );
}
