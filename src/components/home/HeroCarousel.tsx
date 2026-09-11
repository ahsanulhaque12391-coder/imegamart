import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useHeroSlides } from '@/hooks/useSettings';
import { motion, AnimatePresence } from 'framer-motion';
import OptimizedImage from '@/components/ui/optimized-image';
import { useSiteSettings } from '@/lib/siteSettings';
import type { HeroSlide } from '@/types';

export default function HeroCarousel() {
  const { data: slides = [] } = useHeroSlides();
  const siteSettings = useSiteSettings();
  const overlay = siteSettings.heroOverlay || { enabled: true, blurLevel: 'sm', bgOpacity: 20 };
  const activeSlides = slides.filter((s: HeroSlide) => s.isActive);
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);

  // Preload first slide image (skip data URIs - they're already inline)
  useEffect(() => {
    if (activeSlides.length > 0 && activeSlides[0].image && !activeSlides[0].image.startsWith('data:')) {
      const link = document.querySelector('link[data-hero-preload]');
      if (!link) {
        const preload = document.createElement('link');
        preload.rel = 'preload';
        preload.as = 'image';
        preload.href = activeSlides[0].image;
        preload.setAttribute('data-hero-preload', 'true');
        document.head.appendChild(preload);
      }
    }
  }, [activeSlides]);

  const overlayClasses = useMemo(() => {
    if (!overlay.enabled) return '';
    const blurMap: Record<string, string> = { none: '', sm: 'backdrop-blur-sm', md: 'backdrop-blur-md', lg: 'backdrop-blur-lg', xl: 'backdrop-blur-xl' };
    const blur = blurMap[overlay.blurLevel] || 'backdrop-blur-sm';
    const opacityMap: Record<number, string> = { 0: 'bg-foreground/0', 5: 'bg-foreground/5', 10: 'bg-foreground/10', 15: 'bg-foreground/[0.15]', 20: 'bg-foreground/20', 25: 'bg-foreground/[0.25]', 30: 'bg-foreground/30', 35: 'bg-foreground/[0.35]', 40: 'bg-foreground/40', 45: 'bg-foreground/[0.45]', 50: 'bg-foreground/50' };
    const bg = opacityMap[overlay.bgOpacity] || 'bg-foreground/20';
    return `${bg} ${blur} rounded-2xl p-6 md:p-10`;
  }, [overlay.enabled, overlay.blurLevel, overlay.bgOpacity]);

  useEffect(() => {
    if (activeSlides.length > 0 && current >= activeSlides.length) setCurrent(0);
  }, [current, activeSlides.length]);

  const next = useCallback(() => {
    if (activeSlides.length <= 1) return;
    setCurrent(i => (i + 1) % activeSlides.length);
  }, [activeSlides.length]);

  const prev = useCallback(() => {
    if (activeSlides.length <= 1) return;
    setCurrent(i => (i - 1 + activeSlides.length) % activeSlides.length);
  }, [activeSlides.length]);

  useEffect(() => {
    if (paused || activeSlides.length <= 1) return;
    const timer = setInterval(next, 5000);
    return () => clearInterval(timer);
  }, [paused, next, activeSlides.length]);

  if (activeSlides.length === 0) {
    return (
      <section className="relative w-full overflow-hidden" aria-label="প্রমোশনাল ব্যানার">
        <div className="relative aspect-[16/10] sm:aspect-[2/1] md:aspect-[5/2] lg:aspect-[2.8/1] bg-gradient-to-br from-secondary via-background to-secondary/50">
          <div className="absolute inset-0 bg-gradient-to-r from-foreground/50 via-foreground/15 to-transparent" />
          <div className="absolute inset-0 flex items-center">
            <div className="container">
              <motion.div
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.9, ease: [0.25, 0.46, 0.45, 0.94] }}
                className="max-w-xl"
              >
                <h2 className="text-3xl md:text-6xl font-heading font-extrabold text-background mb-5 leading-[1.05] tracking-tight">নতুন অফার আসছে</h2>
                <p className="text-sm md:text-lg text-background/70 mb-8 leading-relaxed max-w-md">শপ থেকে সেরা পণ্য দেখে নিন।</p>
                <Link to="/shop" className="inline-flex items-center px-8 py-3.5 md:px-12 md:py-4 bg-primary text-primary-foreground font-semibold text-sm md:text-base rounded-full hover:bg-primary/90 transition-all duration-500 shadow-lg hover:shadow-xl hover:-translate-y-0.5">
                  শপে যান
                </Link>
              </motion.div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const slide = activeSlides[current];

  return (
    <section
      className="relative w-full overflow-hidden"
      aria-label="প্রমোশনাল ব্যানার"
      aria-roledescription="carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="relative aspect-[16/10] sm:aspect-[2/1] md:aspect-[5/2] lg:aspect-[2.8/1]">
        <AnimatePresence mode="wait">
          <motion.div
            key={current}
            initial={{ opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.7, ease: [0.25, 0.46, 0.45, 0.94] }}
            className="absolute inset-0"
            role="group"
            aria-roledescription="slide"
            aria-label={`স্লাইড ${current + 1} / ${activeSlides.length}`}
          >
            <OptimizedImage
              src={slide.image}
              alt={slide.title || 'প্রমোশনাল ব্যানার'}
              widths={[640, 960, 1280, 1920]}
              priority={current === 0}
              loading={current === 0 ? 'eager' : 'lazy'}
              placeholder={false}
              className="w-full h-full"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-foreground/70 via-foreground/20 to-foreground/5 md:bg-gradient-to-r md:from-foreground/60 md:via-foreground/20 md:to-transparent" />
            <div className="absolute inset-0 flex items-center">
              <div className="container">
                <motion.div
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.25, duration: 0.8, ease: [0.25, 0.46, 0.45, 0.94] }}
                  className={`max-w-xl ${overlay.enabled ? overlayClasses : ''}`}
                >
                  {slide.title && (
                    <h2 className="text-2xl md:text-5xl lg:text-6xl font-heading font-extrabold text-background mb-4 md:mb-5 leading-[1.05] tracking-tight drop-shadow-lg">
                      {slide.title}
                    </h2>
                  )}
                  {slide.subtitle && (
                    <p className="text-sm md:text-lg text-background/80 mb-6 md:mb-8 line-clamp-2 leading-relaxed max-w-md">
                      {slide.subtitle}
                    </p>
                  )}
                  {slide.ctaText && slide.ctaLink && (
                    <Link
                      to={slide.ctaLink}
                      className="inline-flex items-center px-8 py-3.5 md:px-12 md:py-4 bg-primary text-primary-foreground font-semibold text-sm md:text-base rounded-full hover:bg-primary/90 transition-all duration-500 shadow-lg hover:shadow-xl hover:-translate-y-0.5"
                    >
                      {slide.ctaText}
                    </Link>
                  )}
                </motion.div>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Nav arrows */}
        <button
          onClick={prev}
          className="absolute left-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-background/10 backdrop-blur-xl hover:bg-background/20 hidden md:flex items-center justify-center transition-all duration-500 border border-background/10 hover:scale-105"
          aria-label="আগের স্লাইড"
        >
          <ChevronLeft className="w-5 h-5 text-background" />
        </button>
        <button
          onClick={next}
          className="absolute right-6 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-background/10 backdrop-blur-xl hover:bg-background/20 hidden md:flex items-center justify-center transition-all duration-500 border border-background/10 hover:scale-105"
          aria-label="পরের স্লাইড"
        >
          <ChevronRight className="w-5 h-5 text-background" />
        </button>

        {/* Dots */}
        <div className="absolute bottom-5 md:bottom-8 left-1/2 -translate-x-1/2 flex gap-2.5" role="tablist" aria-label="স্লাইড নেভিগেশন">
          {activeSlides.map((_: HeroSlide, i: number) => (
            <button
              key={i}
              onClick={() => setCurrent(i)}
              role="tab"
              aria-selected={i === current}
              className={`rounded-full transition-all duration-700 ${
                i === current
                  ? 'bg-background w-8 h-2'
                  : 'bg-background/25 w-2 h-2 hover:bg-background/50'
              }`}
              aria-label={`স্লাইড ${i + 1}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
