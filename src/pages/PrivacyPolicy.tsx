import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import PolicyLayout from '@/components/common/PolicyLayout';

/**
 * What the store collects and why — including the automatic incomplete-checkout
 * draft and the internal Telegram notifications. Informational only: there is
 * no checkbox, popup or approval step attached to it.
 */
export default function PrivacyPolicy() {
  const shareImage = useShareImage();
  const description = 'What information I Mega Mart collects, why, how long it is kept and how to ask for it to be deleted.';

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
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="Privacy Policy">
        <section>
          <h2>Information we take for an order</h2>
          <p>To place an order we need your name, mobile number, district and address; email is optional. If you pay by Send Money on bKash, Nagad, Rocket or upay, we take the sending number and transaction ID so we can verify the payment. We never ask for card numbers, PINs or passwords.</p>
        </section>
        <section>
          <h2>Incomplete checkout</h2>
          <p>When checkout has a name, a valid mobile number and products, we automatically save a draft with only the name, mobile number, products/options/quantities and time. It does not include your address, email or payment details. If no order is placed after a while (usually 15 minutes), our team may contact you to help you finish the order.</p>
          <ul>
            <li>A draft is not an order: it does not hold stock, and no SMS or email is sent to you.</li>
            <li>If you empty your cart or clear the number, the draft is no longer used.</li>
            <li>If no order is placed, the personal details in a draft are deleted after the store's retention period (currently 30 days).</li>
          </ul>
        </section>
        <section>
          <h2>Internal Telegram notifications</h2>
          <p>New orders and incomplete checkouts are sent to our staff's private Telegram chats so we can respond quickly. An incomplete-checkout message contains the name, mobile number, products and estimated value; an order message contains the name, mobile number, products, total and payment method. Addresses, locations and payment PINs are never sent. These are not advertising or marketing messages, and nothing is sent to you on Telegram.</p>
        </section>
        <section>
          <h2>Order updates, cookies and analytics</h2>
          <p>We send SMS and (if given) email to tell you about your order. Details needed for delivery are shared with the courier. To understand site use and improve our ads we use cookies and technology from Google (Tag Manager, Analytics) and Meta (Facebook Pixel and Conversions API); when your order is confirmed, details such as your phone number are sent to Meta and Google in hashed (unreadable) form. You can block or delete cookies in your browser settings. We do not sell your information.</p>
        </section>
        <section>
          <h2>Seeing or deleting your information</h2>
          <p>To see or delete the information we hold about you, contact us at the number on the <Link to="/contact" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">Contact</Link> page. Internal Telegram messages already sent cannot always be deleted; we remove as much as we can.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
