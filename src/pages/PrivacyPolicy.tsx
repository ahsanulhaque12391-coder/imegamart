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
  const description = 'I Mega Mart কী তথ্য সংগ্রহ করে, কেন করে, কতদিন রাখে এবং কীভাবে মুছে ফেলতে বলবেন।';

  return (
    <>
      <Helmet>
        <title>গোপনীয়তা নীতি | I Mega Mart</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={`${SITE_ORIGIN}/privacy-policy`} />
        <meta property="og:title" content="গোপনীয়তা নীতি | I Mega Mart" />
        <meta property="og:url" content={`${SITE_ORIGIN}/privacy-policy`} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={shareImage} />
        <meta name="twitter:card" content="summary" />
      </Helmet>
      <PolicyLayout title="গোপনীয়তা নীতি">
        <section>
          <h2>অর্ডারের জন্য যে তথ্য নিই</h2>
          <p>অর্ডার দিতে আপনার নাম, মোবাইল নম্বর, জেলা ও ঠিকানা লাগে; ইমেইল ঐচ্ছিক। bKash, Nagad, Rocket বা upay-এ Send Money করলে যে নম্বর থেকে পাঠিয়েছেন ও ট্রানজেকশন আইডি নিই, যাতে পেমেন্ট যাচাই করা যায়। কার্ড নম্বর, পিন বা পাসওয়ার্ড আমরা কখনো চাই না।</p>
        </section>
        <section>
          <h2>অসম্পূর্ণ চেকআউট</h2>
          <p>চেকআউটে নাম, সঠিক মোবাইল নম্বর ও পণ্য থাকলে আমরা স্বয়ংক্রিয়ভাবে একটি ড্রাফট সংরক্ষণ করি — শুধু নাম, মোবাইল নম্বর, পণ্য/অপশন/পরিমাণ ও সময়। ঠিকানা, ইমেইল বা পেমেন্টের তথ্য এতে থাকে না। কিছু সময় (সাধারণত ১৫ মিনিট) কোনো অর্ডার না হলে আমাদের টিম আপনাকে অর্ডার শেষ করতে সাহায্য করার জন্য যোগাযোগ করতে পারে।</p>
          <ul>
            <li>ড্রাফট কোনো অর্ডার নয় — এতে স্টক আটকায় না, আপনাকে SMS বা ইমেইলও পাঠানো হয় না।</li>
            <li>কার্ট খালি করলে বা নম্বর মুছে দিলে ড্রাফটের তথ্য আর ব্যবহার হয় না।</li>
            <li>অর্ডার না হলে ড্রাফটের ব্যক্তিগত তথ্য স্টোরের নির্ধারিত সময় পর মুছে যায় (বর্তমান ডিফল্ট ৩০ দিন)।</li>
          </ul>
        </section>
        <section>
          <h2>Telegram-এ অভ্যন্তরীণ নোটিফিকেশন</h2>
          <p>নতুন নিশ্চিত অর্ডার ও অসম্পূর্ণ চেকআউটের খবর আমাদের স্টাফের নিজস্ব প্রাইভেট Telegram চ্যাটে যায়, যাতে দ্রুত সাড়া দেওয়া যায়। অসম্পূর্ণ চেকআউটের বার্তায় থাকে নাম, মোবাইল নম্বর, পণ্য ও আনুমানিক মূল্য; নিশ্চিত অর্ডারের বার্তায় থাকে নাম, মোবাইল নম্বর, পণ্য, মোট মূল্য ও পেমেন্ট পদ্ধতি। ঠিকানা, লোকেশন বা পেমেন্ট পিন কখনো পাঠানো হয় না। এগুলো কোনো বিজ্ঞাপন বা মার্কেটিং বার্তা নয় — আপনাকে Telegram-এ কিছু পাঠানো হয় না।</p>
        </section>
        <section>
          <h2>অর্ডারের আপডেট, কুকি ও অ্যানালিটিক্স</h2>
          <p>অর্ডারের অবস্থা জানাতে আমরা SMS ও (দিলে) ইমেইল পাঠাই। ডেলিভারির জন্য প্রয়োজনীয় তথ্য কুরিয়ার সেবার সাথে শেয়ার হয়। সাইট ব্যবহার বুঝতে ও বিজ্ঞাপন উন্নত করতে আমরা Google (Tag Manager, Analytics) ও Meta (Facebook Pixel ও Conversions API)-এর কুকি ও প্রযুক্তি ব্যবহার করি; আপনি অর্ডার নিশ্চিত করলে ফোন নম্বরের মতো তথ্য hash (অপাঠযোগ্য) করে Meta ও Google-কে পাঠানো হয়। ব্রাউজারের সেটিং থেকে কুকি বন্ধ বা মুছে ফেলতে পারেন। আমরা আপনার তথ্য বিক্রি করি না।</p>
        </section>
        <section>
          <h2>তথ্য মুছে ফেলতে বা জানতে চাইলে</h2>
          <p>আপনার সংরক্ষিত তথ্য দেখতে বা মুছে ফেলতে <Link to="/contact" className="inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4">যোগাযোগ</Link> পেজে থাকা নম্বরে আমাদের জানান। ইতিমধ্যে পাঠানো অভ্যন্তরীণ Telegram বার্তা সবসময় মুছে ফেলা সম্ভব নাও হতে পারে; আমরা যতটা সম্ভব মুছে দিই।</p>
        </section>
      </PolicyLayout>
    </>
  );
}
