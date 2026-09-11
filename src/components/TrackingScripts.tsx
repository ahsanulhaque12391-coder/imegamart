import { useEffect, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { getTrackingConfig, loadTrackingConfigFromApi } from '@/lib/trackingConfig';
import { pushDataLayerEvent } from '@/lib/dataLayer';
import { generateEventId } from '@/lib/eventId';
import { sendServerSideEvent } from '@/lib/serverTracking';
import { hasTrackingConsent, getConsentStatus } from '@/lib/cookieConsent';
import { getFirstPartyCookie, getFbc, getTtclid } from '@/lib/trackingUtils';
import CookieConsent from '@/components/CookieConsent';

export default function TrackingScripts() {
  const location = useLocation();
  const [initialized, setInitialized] = useState(false);
  const [showConsent, setShowConsent] = useState(true);

  const initializeTracking = useCallback(() => {
    const config = getTrackingConfig();

    // ── 1. Ensure dataLayer exists early ──
    window.dataLayer = window.dataLayer || [];

    // ── 2. Consent defaults (before GTM loads) ──
    pushDataLayerEvent('consent', {
      consent: {
        ad_storage: 'granted',
        analytics_storage: 'granted',
        functionality_storage: 'granted',
        personalization_storage: 'granted',
        security_storage: 'granted',
      },
    });

    // ── 3. Facebook Domain Verification ──
    if (config.fbDomainVerification) {
      let metaTag = document.querySelector('meta[name="facebook-domain-verification"]');
      if (!metaTag) {
        metaTag = document.createElement('meta');
        metaTag.setAttribute('name', 'facebook-domain-verification');
        document.head.appendChild(metaTag);
      }
      metaTag.setAttribute('content', config.fbDomainVerification);
    }

    // ── 4. Initialize first-party cookies ──
    getFirstPartyCookie();
    getFbc();
    getTtclid();

    // ── 5. Google Tag Manager (supports server-side container) ──
    if (config.gtmEnabled && config.gtmId) {
      if (!document.getElementById('gtm-script')) {
        // Use server-side GTM URL if configured, otherwise default Google
        const gtmHost = config.gtmServerUrl
          ? config.gtmServerUrl.replace(/\/$/, '')
          : 'https://www.googletagmanager.com';

        const script = document.createElement('script');
        script.id = 'gtm-script';
        script.innerHTML = `
          (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
          new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
          j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
          '${gtmHost}/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
          })(window,document,'script','dataLayer','${config.gtmId}');
        `;
        document.head.appendChild(script);

        const noscript = document.createElement('noscript');
        noscript.id = 'gtm-noscript';
        const iframe = document.createElement('iframe');
        iframe.src = `${gtmHost}/ns.html?id=${config.gtmId}`;
        iframe.height = '0';
        iframe.width = '0';
        iframe.style.display = 'none';
        iframe.style.visibility = 'hidden';
        noscript.appendChild(iframe);
        document.body.insertBefore(noscript, document.body.firstChild);
      }
    }

    // ── 5. Google Analytics 4 (gtag.js) ──
    if (config.ga4Enabled && config.ga4Id) {
      if (!document.getElementById('ga4-script')) {
        const gtagScript = document.createElement('script');
        gtagScript.id = 'ga4-script';
        gtagScript.async = true;
        gtagScript.src = `https://www.googletagmanager.com/gtag/js?id=${config.ga4Id}`;
        document.head.appendChild(gtagScript);

        const initScript = document.createElement('script');
        initScript.id = 'ga4-init';
        initScript.innerHTML = `
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('consent', 'default', {
            'ad_storage': 'granted',
            'analytics_storage': 'granted'
          });
          gtag('js', new Date());
          gtag('config', '${config.ga4Id}', { send_page_view: false });
        `;
        document.head.appendChild(initScript);
      }
    }

    // ── 6. Facebook Pixel ──
    if (config.fbPixelEnabled && config.fbPixelId) {
      if (!document.getElementById('fb-pixel-script')) {
        const script = document.createElement('script');
        script.id = 'fb-pixel-script';
        script.innerHTML = `
          !function(f,b,e,v,n,t,s)
          {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
          n.callMethod.apply(n,arguments):n.queue.push(arguments)};
          if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
          n.queue=[];t=b.createElement(e);t.async=!0;
          t.src=v;s=b.getElementsByTagName(e)[0];
          s.parentNode.insertBefore(t,s)}(window,document,'script',
          'https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '${config.fbPixelId}');
        `;
        document.head.appendChild(script);

        const noscript = document.createElement('noscript');
        noscript.id = 'fb-pixel-noscript';
        noscript.innerHTML = `<img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${config.fbPixelId}&ev=PageView&noscript=1"/>`;
        document.body.appendChild(noscript);
      }
    }

    // ── 7. TikTok Pixel ──
    if (config.tiktokPixelEnabled && config.tiktokPixelId) {
      if (!document.getElementById('tt-pixel-script')) {
        const script = document.createElement('script');
        script.id = 'tt-pixel-script';
        script.innerHTML = `
          !function (w, d, t) {
            w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var a=document.createElement("script");a.type="text/javascript";a.async=!0;a.src=r+"?sdkid="+e+"&lib="+t;var s=document.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};
            ttq.load('${config.tiktokPixelId}');
            ttq.page();
          }(window, document, 'ttq');
        `;
        document.head.appendChild(script);
      }
    }

    if (import.meta.env.DEV) {
      console.log('%c[Tracking] Initialized', 'color:#10b981;font-weight:bold', {
        fb: config.fbPixelEnabled ? config.fbPixelId : 'off',
        gtm: config.gtmEnabled ? config.gtmId : 'off',
        ga4: config.ga4Enabled ? config.ga4Id : 'off',
        tiktok: config.tiktokPixelEnabled ? config.tiktokPixelId : 'off',
      });
    }

    setInitialized(true);
  }, []);

  // ── Load config: initialize tracking based on consent status ──
  useEffect(() => {
    const cachedConfig = getTrackingConfig();
    const consent = getConsentStatus();

    if (consent === 'accepted') {
      setShowConsent(false);
      // Full tracking — user already consented
      if (cachedConfig.fbPixelId || cachedConfig.gtmId || cachedConfig.ga4Id || cachedConfig.tiktokPixelId) {
        initializeTracking();
      }
    } else if (consent === 'declined') {
      setShowConsent(false);
      // Only essential (first-party cookies for session) — NO third-party scripts
      getFirstPartyCookie();
    } else {
      // No decision yet — initialize first-party cookies only, show consent banner
      // Scripts will load after user accepts
      getFirstPartyCookie();
      getFbc();
      getTtclid();
    }

    // Refresh config from API in background (updates cache for next page)
    loadTrackingConfigFromApi().then((freshConfig) => {
      const currentConsent = getConsentStatus();
      if (currentConsent === 'accepted' && !initialized && (freshConfig.fbPixelId || freshConfig.gtmId || freshConfig.ga4Id || freshConfig.tiktokPixelId)) {
        initializeTracking();
      }
    }).catch(() => {});
  }, [initializeTracking]);

  const handleConsentAccept = useCallback(() => {
    initializeTracking();
    setShowConsent(false);
  }, [initializeTracking]);

  // ── Track page views on route change ──
  useEffect(() => {
    if (!initialized) return;

    const config = getTrackingConfig();
    const eventId = generateEventId();
    const testOpts = config.fbTestEventCode ? { eventID: eventId, test_event_code: config.fbTestEventCode } : { eventID: eventId };

    // GTM dataLayer page_view
    pushDataLayerEvent('page_view', {
      page_path: location.pathname + location.search,
      page_title: document.title,
      page_location: typeof window !== 'undefined' ? window.location.href : '',
    });

    // GA4 page_view
    if (config.ga4Enabled && config.ga4Id && typeof window.gtag === 'function') {
      window.gtag('event', 'page_view', {
        page_path: location.pathname + location.search,
        page_title: document.title,
        page_location: window.location.href,
      });
    }

    // FB Pixel PageView
    if (config.fbPixelEnabled && config.fbPixelId && typeof window.fbq === 'function') {
      window.fbq('track', 'PageView', {}, testOpts);
    }

    // TikTok PageView
    if (config.tiktokPixelEnabled && config.tiktokPixelId && typeof window.ttq !== 'undefined') {
      window.ttq.track('Pageview', {}, { event_id: eventId });
    }

    // Server-side PageView
    sendServerSideEvent('PageView', eventId);

    if (import.meta.env.DEV) {
      console.log(`%c[Tracking] PageView → ${location.pathname}`, 'color:#6366f1;font-weight:bold');
    }
  }, [location.pathname, location.search, initialized]);

  return showConsent ? <CookieConsent onAccept={handleConsentAccept} /> : null;
}
