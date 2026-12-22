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
          <p>Checkout-এ নাম ও মোবাইল নম্বর লিখে অর্ডার শেষ না করলে, আপনাকে ফোন করে সাহায্য করার জন্য আমরা আপনার নাম, নম্বর ও বাছাই করা পণ্যের তালিকা সর্বোচ্চ ৩০ দিন রাখি। তখন আপনার ঠিকানা রাখা হয় না।</p>
          <p>If you enter your name and mobile number at checkout but do not finish the order, we keep your name, number and the products you chose for up to 30 days, so that we can call and help you. Your address is not kept in that case.</p>
        </section>
        <section>
          <h2>Sharing</h2>
          <p>We share your delivery details only with our courier partners so they can deliver your order. We also share the limited measurement information described below with our analytics and advertising service providers. We do not sell your information.</p>
        </section>
        <section>
          <h2>Cookies and measurement</h2>
          <p>আমরা cart ও অর্ডারের জন্য প্রয়োজনীয় কুকি ব্যবহার করি। এছাড়া website কীভাবে ব্যবহার হচ্ছে বুঝতে ও বিজ্ঞাপন মাপতে আমরা Google Analytics ও Google Tag Manager, Meta (Facebook/Instagram) Pixel ও Conversions API, TikTok Pixel ও Events API, এবং Microsoft Clarity ব্যবহার করি।</p>
          <p>We use cookies and similar technologies to keep your cart, remember your preferences, understand how visitors use our website, and measure our advertising, using Google Analytics and Google Tag Manager, Meta (Facebook and Instagram), TikTok, and Microsoft Clarity.</p>
          <p>Checkout-এ সঠিক মোবাইল নম্বর লিখলে, অর্ডার করলে এবং অর্ডার নিশ্চিত হলে আমরা সীমিত কিছু তথ্য এই সেবাগুলোর সাথে share করতে পারি: পণ্য, অর্ডারের মূল্য, এবং আপনার মোবাইল নম্বর, email, নাম ও জেলার coded (hashed) রূপ। এতে বিজ্ঞাপন কাজ করছে কিনা মাপা যায় এবং একই অর্ডার দুইবার গোনা হয় না। পরের ভিজিট মেলানোর জন্য coded রূপগুলো আপনার browser-এও থাকে। আমরা আপনার তথ্য বিক্রি করি না।</p>
          <p>When you type a valid mobile number at checkout, when you place an order and when it is confirmed, we may share limited information with these services: the products, the order value, and a coded (hashed) form of your mobile number, email address, name and district. This lets us measure whether our advertisements work and avoid counting the same order twice. The coded values also stay in your browser, so that a later visit can be matched. We do not sell your personal information.</p>
          <p>Microsoft Clarity website-এর ব্যবহার রেকর্ড করে। অর্ডার, Track Order ও অ্যাকাউন্ট পেজে আপনার তথ্য সেই রেকর্ডে ঢাকা থাকে।</p>
          <p>Microsoft Clarity records how the website is used. Your details on the order, Track Order and account pages are hidden in those recordings.</p>
          <p>আপনি চাইলে browser settings থেকে কুকি clear বা block করতে পারবেন, তবে তাতে cart/checkout-এ সমস্যা হতে পারে। এ বিষয়ে কোনো প্রশ্ন থাকলে আমাদের email করুন।</p>
          <p>You can clear or block cookies in your browser settings; blocking cookies may affect cart and checkout features. If you have any question about this, email us at the address below.</p>
        </section>
        <section>
          <h2>Contact</h2>
          <p>For any question about your information, email <a href="mailto:hello@immbd.com" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">hello@immbd.com</a> or reach us through our <Link to="/contact" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">Contact</Link> page.</p>
        </section>
      </PolicyLayout>
    </>
  );
}
