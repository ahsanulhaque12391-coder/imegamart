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
        <title>Return Policy | I Mega Mart</title>
        <meta name="description" content="I Mega Mart return policy: 7-day returns, conditions and process." />
        <link rel="canonical" href={`${SITE_ORIGIN}/return-policy`} />
        <meta property="og:title" content="Return Policy | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/return-policy`} />
        <meta property="og:description" content="I Mega Mart return policy: 7-day returns, conditions and process." />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Return Policy">
        <p>We offer a 7-day return policy. You can return a product within 7 days of receiving it.</p>
        <section>
          <h2>Return conditions</h2>
          <ul>
            <li>The product must be unused and in its original packaging</li>
            <li>Full refund for wrong or damaged products</li>
            <li>For change-of-mind returns, the customer pays the return shipping</li>
          </ul>
        </section>
        <section>
          <h2>Return process</h2>
          <ol>
            <li><Link to="/contact" className="tap-safe font-medium text-foreground underline underline-offset-4">Contact us</Link></li>
            <li>Get the return approved</li>
            <li>Send the product back</li>
            <li>Refund within 3-5 days of us receiving it (see the <Link to="/refund-policy" className="tap-safe font-medium text-foreground underline underline-offset-4">refund policy</Link>)</li>
          </ol>
        </section>
      </PolicyLayout>
    </>
  );
}
