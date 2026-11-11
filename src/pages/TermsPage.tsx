import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

const linkClass = 'tap-safe font-medium text-foreground underline underline-offset-4';

export default function TermsPage() {
  const shareImage = useShareImage();
  return (
    <>
      <Helmet>
        <title>Terms &amp; Conditions | I Mega Mart</title>
        <meta name="description" content="Terms and conditions for ordering from I Mega Mart: orders, prices, payment, delivery, returns and refunds." />
        <link rel="canonical" href={`${SITE_ORIGIN}/terms`} />
        <meta property="og:title" content="Terms &amp; Conditions | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/terms`} />
        <meta property="og:description" content="Terms and conditions for ordering from I Mega Mart: orders, prices, payment, delivery, returns and refunds." />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Terms & Conditions">
        <p>These terms apply when you browse this website or place an order with I Mega Mart. By placing an order you agree to them.</p>
        <section>
          <h2>Orders</h2>
          <ul>
            <li>Placing an order is a request to buy. We may call or message you to confirm it before it is sent out.</li>
            <li>We may cancel an order if the product is out of stock, the price or product details were shown wrongly by mistake, or we cannot reach you to confirm it. Any amount already paid for a cancelled order is refunded under the <Link to="/refund-policy" className={linkClass}>refund policy</Link>.</li>
            <li>Please give a correct name, mobile number and delivery address. We are not responsible for a delay or a failed delivery caused by wrong details.</li>
          </ul>
        </section>
        <section>
          <h2>Prices and payment</h2>
          <ul>
            <li>All prices are in Bangladeshi Taka (৳). The delivery charge is shown at checkout before you place the order.</li>
            <li>You can pay with the payment methods shown at checkout. The final amount is confirmed by our server when the order is placed.</li>
            <li>Offers and coupons can change or end without notice and cannot be exchanged for cash.</li>
          </ul>
        </section>
        <section>
          <h2>Delivery</h2>
          <p>Delivery areas, charges and times are described in the <Link to="/shipping-policy" className={linkClass}>shipping policy</Link>. Delivery times are estimates and can be affected by the courier, weather or public holidays.</p>
        </section>
        <section>
          <h2>Returns and refunds</h2>
          <p>Returns are handled under the <Link to="/return-policy" className={linkClass}>return policy</Link> and refunds under the <Link to="/refund-policy" className={linkClass}>refund policy</Link>.</p>
        </section>
        <section>
          <h2>Product information</h2>
          <p>We try to show every product accurately. Colours can look slightly different on your screen, and packaging can change without notice.</p>
        </section>
        <section>
          <h2>Your information</h2>
          <p>How we collect and use your information is explained in the <Link to="/privacy-policy" className={linkClass}>privacy policy</Link>.</p>
        </section>
        <section>
          <h2>Governing law</h2>
          <p>These terms are governed by the laws of Bangladesh.</p>
        </section>
        <section>
          <h2>Questions or complaints</h2>
          <p>Reach us through the <Link to="/contact" className={linkClass}>contact page</Link>. Business details are on the <Link to="/about" className={linkClass}>About us</Link> page.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
