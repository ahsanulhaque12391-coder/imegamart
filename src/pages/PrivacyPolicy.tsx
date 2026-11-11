import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

export default function PrivacyPolicy() {
  const shareImage = useShareImage();
  const description = 'How I Mega Mart uses and protects your information.';

  return (
    <>
      <Helmet>
        <title>Privacy Policy | I Mega Mart</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={`${SITE_ORIGIN}/privacy-policy`} />
        <meta property="og:title" content="Privacy Policy | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/privacy-policy`} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="Privacy Policy">
        <section>
          <h2>Information we collect</h2>
          <p>When you place an order we ask for your name, mobile number and delivery address, and optionally your email. We use this only to process and deliver your order and to contact you about it.</p>
        </section>
        <section>
          <h2>Sharing</h2>
          <p>We share your delivery details only with our courier partners so they can deliver your order. We do not sell your information.</p>
        </section>
        <section>
          <h2>Cookies</h2>
          <p>Our website uses cookies to keep your cart and improve your shopping experience. You can clear cookies anytime in your browser settings.</p>
        </section>
        <section>
          <h2>Contact</h2>
          <p>For any question about your information, please reach us through our <Link to="/contact" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">Contact</Link> page.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
