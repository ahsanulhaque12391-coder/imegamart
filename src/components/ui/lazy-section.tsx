import { useEffect, useRef, useState, type ReactNode } from 'react';

interface LazyLoadProps {
  children: ReactNode;
  /** Root margin for intersection observer (default: '200px') */
  rootMargin?: string;
  /** Minimum height placeholder (default: '200px') */
  minHeight?: string;
  /** CSS class for the wrapper */
  className?: string;
}

/**
 * Renders children only when the container is near the viewport.
 * Reduces initial page load by deferring below-fold content.
 */
export default function LazySection({ children, rootMargin = '200px', minHeight = '200px', className }: LazyLoadProps) {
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
        <div className="animate-fade-in">{children}</div>
      ) : (
        <div style={{ minHeight }} />
      )}
    </div>
  );
}
