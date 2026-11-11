import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';

interface LazyLoadProps {
  children: ReactNode;
  /** Root margin for intersection observer (default: '600px', about one screen, so a fast scroll never meets the placeholder) */
  rootMargin?: string;
  /** Minimum height placeholder (default: '200px') */
  minHeight?: string;
  /** CSS class for the wrapper */
  className?: string;
}

/**
 * Renders children only when the container is near the viewport.
 * Reduces initial page load by deferring below-fold content.
 *
 * The children get their own Suspense boundary: a lazy section whose chunk is
 * still loading must not suspend the whole page (that replaced the home page
 * with its skeleton and jumped the scroll).
 */
export default function LazySection({ children, rootMargin = '600px', minHeight = '200px', className }: LazyLoadProps) {
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);

  return (
    <div ref={ref} className={className}>
      {visible ? (
        <Suspense fallback={<div style={{ minHeight }} aria-hidden="true" />}>
          <div className="animate-fade-in">{children}</div>
        </Suspense>
      ) : (
        <div style={{ minHeight }} />
      )}
    </div>
  );
}
