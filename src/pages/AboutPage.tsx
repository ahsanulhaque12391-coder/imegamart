import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';
import { useContactInfo } from '@/hooks/useSettings';
import PolicyLayout from '@/components/common/PolicyLayout';

const linkClass = 'tap-safe font-medium text-foreground underline underline-offset-4';

export default function AboutPage() {
  const shareImage = useShareImage();
  const { data: contact } = useContactInfo();
  // Only what the shop owner has filled in (admin → Content → Contact) is shown.
  const details = [
    ['Address', contact?.address],
    ['Phone', contact?.phone],
    ['Email', contact?.email],
    ['Trade licence no.', contact?.tradeLicense],
    ['DBID', contact?.dbid],
    ['BIN', contact?.bin],
    ['Complaints', contact?.complaintContact],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <>
      <Helmet>
        <title>About I Mega Mart (immbd.com) | I Mega Mart</title>
        <meta name="description" content="About I Mega Mart (immbd.com): baby and kids products online shop delivering across Bangladesh. Business and contact details." />
        <link rel="canonical" href={`${SITE_ORIGIN}/about`} />
        <meta property="og:title" content="About Us | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/about`} />
        <meta property="og:description" content="About I Mega Mart (immbd.com): baby and kids products online shop delivering across Bangladesh. Business and contact details." />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary_large_image" />
      </Helmet>
      <PolicyLayout title="About Us">
        <p>I Mega Mart (immbd.com) is a Bangladesh online shop for baby, kids and family products. You order on this website and we deliver to your address anywhere in Bangladesh.</p>
        <section>
          <h2>How we work</h2>
          <ul>
            <li>Delivery areas, charges and times: <Link to="/shipping-policy" className={linkClass}>shipping policy</Link></li>
            <li>Returns: <Link to="/return-policy" className={linkClass}>return policy</Link>; refunds: <Link to="/refund-policy" className={linkClass}>refund policy</Link></li>
            <li>Ordering rules: <Link to="/terms" className={linkClass}>terms &amp; conditions</Link></li>
          </ul>
        </section>
        {details.length > 0 && (
          <section>
            <h2>Business details</h2>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr]">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="font-medium text-foreground">{label}</dt>
                  <dd className="mb-2 break-words sm:mb-0">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section>
          <h2>Contact</h2>
          <p>Questions, order help or complaints: <Link to="/contact" className={linkClass}>contact us</Link>.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
