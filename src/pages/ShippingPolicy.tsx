import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useDeliveryCharges } from '@/hooks/useSettings';
import { useFormat } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function ShippingPolicy() {
  const shareImage = useShareImage();
  const { data: delivery } = useDeliveryCharges();
  const fmt = useFormat();
  const { t } = useI18n();

  return (
    <>
      <Helmet>
        <title>Shipping Policy | I Mega Mart</title>
        <meta name="description" content="I Mega Mart shipping policy: delivery times, charges and process." />
        <link rel="canonical" href={`${SITE_ORIGIN}/shipping-policy`} />
        <meta property="og:title" content="Shipping Policy | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/shipping-policy`} />
        <meta property="og:description" content="I Mega Mart shipping policy: delivery times, charges and process." />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Shipping Policy">
        <section>
          <h2>Delivery time</h2>
          <ul><li>Dhaka city: 2-3 working days</li><li>Dhaka sub-area and all other districts: 3-5 working days</li></ul>
        </section>
        <section>
          <h2>Delivery charge</h2>
          {delivery ? (
            <ul>
              <li>Dhaka city: {fmt.price(delivery.insideDhaka)}</li>
              <li>Dhaka sub-area ({t('zone.sub_dhaka.places')}): {fmt.price(delivery.suburbDhaka)}</li>
              <li>All other districts: {fmt.price(delivery.outsideDhaka)}</li>
              {delivery.freeDeliveryMinAmount && <li>Free delivery on orders of {fmt.price(delivery.freeDeliveryMinAmount)} or more</li>}
            </ul>
          ) : (
            <p>Your delivery charge is shown at checkout once you choose your district.</p>
          )}
          <p className="text-[15px] text-muted-foreground">These are the charges our server applies when you place the order.</p>
        </section>
        <section>
          <h2>Delivery process</h2>
          <p>We will call you to confirm your order. Once it ships we send you a tracking number. You can also check the status on the <Link to="/track-order" className="tap-safe font-medium text-foreground underline underline-offset-4">Track order</Link> page.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
