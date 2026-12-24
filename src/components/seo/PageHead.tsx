import { Helmet } from 'react-helmet-async';
import pages from '../../../public/api/utils/page_head.json';
import { useShareImage } from '@/lib/shareImage';
import { SITE_ORIGIN } from '@/lib/siteOrigin';

type PagePath = keyof typeof pages.head;

/**
 * Title, description and address of one of the shop's fixed pages. boot.php sends the same ones in
 * the first HTML, from the same file. A page of the visitor's own (cart, profile, an order) also
 * tells search engines to leave it out.
 */
export default function PageHead({ path, title, noindex }: { path: PagePath; title?: string; noindex?: boolean }) {
  const shareImage = useShareImage();
  const [ownTitle, description] = pages.head[path];
  const shown = title ?? ownTitle;
  const address = `${SITE_ORIGIN}${path}`;
  const robots = (pages.private as Partial<Record<string, string>>)[path] ?? (noindex ? 'noindex, follow' : undefined);
  return (
    <Helmet>
      <title>{shown}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={address} />
      {robots && <meta name="robots" content={robots} />}
      <meta property="og:title" content={shown} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={address} />
      <meta property="og:image" content={shareImage} />
      <meta property="og:type" content="website" />
      <meta name="twitter:card" content="summary_large_image" />
    </Helmet>
  );
}
