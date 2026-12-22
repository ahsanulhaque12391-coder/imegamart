import { useParams } from 'react-router-dom';
import OptimizedImage from '@/components/ui/optimized-image';
import { PHOTO_SIZES, PHOTO_WIDTHS } from '@/lib/productPhoto';

/**
 * A product page while its code or data loads, on the page's own grid.
 *
 * On the page a visitor lands on, boot.php has already put the photo on screen
 * and left its address here. Showing it again keeps it in place until the
 * gallery takes over, instead of blinking to grey and back.
 */
export default function ProductSkeleton() {
  const { slug } = useParams<{ slug: string }>();
  const boot = (window as { __imBootPhoto?: { slug: string; src: string } }).__imBootPhoto;
  const photo = boot && boot.slug === slug?.toLowerCase() ? boot.src : undefined;

  return (
    <div className="container py-4 md:py-6" aria-hidden="true">
      <div className="mb-4 h-6" />
      <div className="grid gap-6 md:grid-cols-2 md:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] xl:gap-14">
        {photo
          ? <OptimizedImage src={photo} alt="" priority widths={PHOTO_WIDTHS} sizes={PHOTO_SIZES} fit="cover" className="aspect-square rounded-card bg-photo" />
          : <div className="skeleton aspect-square rounded-card" />}
        <div className="space-y-4">
          <div className="skeleton h-8 w-4/5" />
          <div className="skeleton h-8 w-40" />
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-32 w-full" />
        </div>
      </div>
    </div>
  );
}
