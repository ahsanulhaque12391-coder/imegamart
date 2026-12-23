import { useEffect, useState, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { getTrackingConfig, loadTrackingConfigFromApi } from '@/lib/trackingConfig';
import { pushDataLayerEvent } from '@/lib/dataLayer';
import { generateEventId } from '@/lib/eventId';
import { sendServerSideEvent } from '@/lib/serverTracking';
import { primeTrackingIdentity } from '@/lib/trackingUtils';
import { getAdminPath } from '@/lib/adminPath';
import { HOME_TITLE } from '@/lib/homeTitle';

/** Which ids a config actually carries — the thing that decides what loads. */
const configKey = (c: ReturnType<typeof getTrackingConfig>) =>
  [c.fbPixelEnabled && c.fbPixelId, c.gtmEnabled && c.gtmId, c.ga4Enabled && c.ga4Id, c.tiktokPixelEnabled && c.tiktokPixelId,
    c.clarityEnabled && c.clarityId]
    .map((v) => v || '').join('|');

// The head PageView id is used by the first route only.
let headPageViewClaimed = false;

export default function TrackingScripts() {
  const location = useLocation();
  const [initialized, setInitialized] = useState(false);
  /**
   * What the last init actually ran with. A boolean "have we initialised"
   * is not enough: a visitor can press Accept BEFORE the config has arrived,
   * and then init runs with no ids, loads nothing, and marks itself done —
   * so the config landing a moment later would never load the pixels. Caught
   * on Firefox and WebKit, which are slow enough for that to be the normal
   * case rather than a race.
   */
  const applied = useRef<{ granted: boolean; ids: string } | null>(null);

  /**
   * `accepted` decides whether the THIRD-PARTY pixels may load. It does not
   * decide whether we measure at all.
   *
   * Before, nothing ran until someone pressed the cookie button — and most
   * people never press it. fbq and ttq were therefore never created, and
   * pixelEvents.ts silently no-ops when they are missing, so every PageView,
   * ViewContent, AddToCart and InitiateCheckout from those visitors went
   * nowhere. The shop was measuring only the minority who clicked Accept.
   *
   * Now GTM and GA4 always load and are told the real consent state through
   * Google Consent Mode, which is what it is for: denied means no cookies and
   * cookieless pings, not silence. Meta and TikTok have no equivalent, so
   * their browser pixels still wait for acceptance — but their server-side
   * CAPI runs either way, from our own first-party cookies and the server's
   * own IP and user-agent, so conversions are still attributable.
   */
  const initializeTracking = useCallback(() => {
    // No consent banner (owner decision 2026-12-22): consent default is
    // granted, exactly as live before Step 5; privacy policy discloses tags.
    const granted = true;
    const config = getTrackingConfig();

    // ── 1. Ensure dataLayer exists early ──
    window.dataLayer = window.dataLayer || [];

    // ── 2. Consent state, declared before GTM loads ──
    const cs = { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' } as const;
    pushDataLayerEvent('consent', {
      consent: {
        ...cs,
        personalization_storage: cs.ad_personalization,
        // Needed to run the site at all, so never withheld.
        functionality_storage: 'granted',
        security_storage: 'granted',
      },
    });

    // Consent Mode only reads gtag() commands, never a plain dataLayer object,
    // so GTM's consent checks need this whether or not GA4 is loaded directly.
    // A second run is an UPGRADE (the visitor just pressed Accept).
    const firstRun = typeof window.gtag !== 'function';
    const gtag = firstRun
      ? function gtag() {
          // gtag() must push the Arguments object itself, not an array copy.
          // eslint-disable-next-line prefer-rest-params
          (window.dataLayer as unknown[]).push(arguments);
        }
      : window.gtag!;
    window.gtag = gtag as typeof window.gtag;
    (gtag as (...args: unknown[]) => void)('consent', firstRun ? 'default' : 'update', cs);

    // Test/dev hosts never load third-party tags (index.html sets __immLive).
    const live = (window as { __immLive?: boolean }).__immLive !== false;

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

    // ── 5. Google Tag Manager (supports server-side container) ──
    if (live && config.gtmEnabled && config.gtmId) {
      // index.html already queued this container (its script element carries
      // id=gtm-script); Tag Gateway may also rewrite the request to the
      // first-party /8bil/ path. Either way, never inject a second copy.
      const gtmAlready = document.getElementById('gtm-script')
        || document.querySelector(`script[src*="gtm.js?id=${config.gtmId}"]`);
      if (!gtmAlready) {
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
    // Only when GTM is off: GTM's Google tag already configures this GA4 id,
    // and a second direct gtag config made Enhanced Measurement fire its
    // history page_view twice per route change.
    if (live && config.ga4Enabled && config.ga4Id && !(config.gtmEnabled && config.gtmId)) {
      if (!document.getElementById('ga4-script')
        && !document.querySelector(`script[src*="gtag/js?id=${config.ga4Id}"]`)) {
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
          gtag('js', new Date());
          gtag('config', '${config.ga4Id}', { send_page_view: false });
        `;
        document.head.appendChild(initScript);
      }
    }

    // ── 6. Facebook Pixel ──
    // Meta and TikTok have no consent-mode equivalent: the script either loads
    // and drops third-party cookies or it does not. So these two wait for a
    // yes. Their CAPI counterparts do not — see serverTracking.ts.
    if (live && granted && config.fbPixelEnabled && config.fbPixelId) {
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
    // The library itself waits for the first interaction (index.html's
    // __immWhenIdle); the queue stub in <head> holds every event until then.
    // historyObserver:false stops TikTok's own route-change Pageview: it has no
    // event_id, so it doubled the Pageview we send per route with the server copy.
    const whenIdle = (window as unknown as { __immWhenIdle?: (fn: () => void) => void }).__immWhenIdle || ((fn: () => void) => fn());
    if (live && granted && config.tiktokPixelEnabled && config.tiktokPixelId) {
      // Same interaction/7s gate as GTM and Meta: events queue in the head
      // stub and the server relay sends its copy immediately, so nothing is
      // lost; the 111 KiB library stays off the phone critical path. The GTM
      // TikTok tag also calls ttq.load for this pixel — PageSpeed showed
      // events.js twice — so skip if either route already loaded it.
      whenIdle(() => {
        const ttq = (window as unknown as { ttq?: { _i?: Record<string, unknown> } }).ttq;
        if (ttq?._i?.[config.tiktokPixelId]) return;
        if (document.querySelector('script[src*="analytics.tiktok.com/i18n/pixel/events.js"]')) return;
        if (!document.getElementById('tt-pixel-script')) {
        const script = document.createElement('script');
        script.id = 'tt-pixel-script';
        script.innerHTML = `
          !function (w, d, t) {
            w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var a=document.createElement("script");a.type="text/javascript";a.async=!0;a.src=r+"?sdkid="+e+"&lib="+t;var s=document.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};
            ttq.load('${config.tiktokPixelId}', { historyObserver: false });
          }(window, document, 'ttq');
        `;
        document.head.appendChild(script);
      } });
    }

    // ── 8. Microsoft Clarity (recordings + heatmaps) ──
    // Admin pages show customers' names and phones, so they are never recorded:
    // only PublicLayout mounts this component, and a page loaded at the admin
    // entry (the only load that registers admin routes) never starts Clarity.
    const w = window as unknown as { clarity?: ((...args: unknown[]) => void) & { q?: unknown[] } };
    if (live && !getAdminPath() && config.clarityEnabled && /^[a-z0-9]{6,20}$/.test(config.clarityId) && !document.getElementById('clarity-script')) {
      // The official queue stub: calls made before the library loads are replayed.
      w.clarity = w.clarity || function () {
        // eslint-disable-next-line prefer-rest-params
        (w.clarity!.q = w.clarity!.q || []).push(arguments);
      };
      whenIdle(() => { if (!document.getElementById('clarity-script')) {
        const script = document.createElement('script');
        script.id = 'clarity-script';
        script.async = true;
        script.src = `https://www.clarity.ms/tag/${config.clarityId}`;
        document.head.appendChild(script);
      } });
    }
    // Same consent as Google gets. Clarity requires an explicit signal for EEA/UK visitors.
    w.clarity?.('consentv2', { ad_Storage: cs.ad_storage, analytics_Storage: cs.analytics_storage });

    if (import.meta.env.DEV) {
      console.log('%c[Tracking] Initialized', 'color:#10b981;font-weight:bold', {
        fb: config.fbPixelEnabled ? config.fbPixelId : 'off',
        gtm: config.gtmEnabled ? config.gtmId : 'off',
        ga4: config.ga4Enabled ? config.ga4Id : 'off',
        tiktok: config.tiktokPixelEnabled ? config.tiktokPixelId : 'off',
        clarity: config.clarityEnabled ? config.clarityId : 'off',
      });
    }

    applied.current = { granted, ids: configKey(config) };
    setInitialized(true);
  }, []);

  // ── Start measuring ────────────────────────────────────────────────────────
  // No consent banner (owner decision 2026-12-22): tracking runs as before.
  useEffect(() => {
    const start = () => {
      // First-party identity cookies, set by the server so Safari cannot cut
      // them to seven days. Not gated on consent: these are the shop's own
      // first-party ids, and the server-side CAPI is useless without them.
      void primeTrackingIdentity();

      const anythingConfigured = (c: ReturnType<typeof getTrackingConfig>) =>
        Boolean(c.fbPixelId || c.gtmId || c.ga4Id || c.tiktokPixelId || c.clarityId);

      const cachedConfig = getTrackingConfig();
      if (anythingConfigured(cachedConfig)) {
        initializeTracking();
      }

      // Refresh the config from the API. Re-initialise if anything that matters
      // has moved since the last run, such as the ids arriving for the first time.
      loadTrackingConfigFromApi().then((freshConfig) => {
        if (!anythingConfigured(freshConfig)) return;
        const last = applied.current;
        if (!last || last.ids !== configKey(freshConfig)) {
          initializeTracking();
        }
      }).catch(() => {});
    };

    // The TikTok/GA4 tags this injects cost ~1.5s of phone main thread, which
    // was most of the Lighthouse TBT. Let the page paint and settle first; the
    // head's own GTM + Meta snippets (index.html) already cover the landing
    // PageView, and the route effect below waits for `initialized` anyway.
    const idle = () => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 2500 });
      else setTimeout(start, 1200);
    };
    if (document.readyState === 'complete') {
      idle();
      return;
    }
    window.addEventListener('load', idle, { once: true });
    return () => window.removeEventListener('load', idle);
  }, [initializeTracking]);

  // ── Track page views on route change ──
  useEffect(() => {
    if (!initialized) return;

    const config = getTrackingConfig();
    // index.html already sent the first PageView to the pixel; reuse its id once so
    // the server copy below deduplicates against it.
    const headId = (window as unknown as { __immFirstPageViewId?: string }).__immFirstPageViewId;
    const eventId = headId && !headPageViewClaimed ? headId : generateEventId();
    headPageViewClaimed = true;
    const testOpts = config.fbTestEventCode ? { eventID: eventId, test_event_code: config.fbTestEventCode } : { eventID: eventId };

    // Helmet sets the new page's <title> after this effect, and a product page
    // only once its data loads, so a page_view sent now carries the PREVIOUS
    // page's title. Send it when the title changes, after 1.5 s at most, or
    // when the visitor navigates on first — whichever comes first.
    const pagePath = location.pathname + location.search;
    const isFirstRoute = eventId === headId;
    const fallbackTitle = () => {
      const seg = location.pathname.split('/').filter(Boolean);
      if (!seg.length) return document.title;
      const name = seg[seg.length - 1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      return `${name} | I Mega Mart`;
    };
    const pageLocation = window.location.href;
    const titleBefore = document.title;
    const hasOwnTitle = () => document.title !== titleBefore && (location.pathname === '/' || document.title !== HOME_TITLE);
    let pageViewSent = false;
    const sendPageView = () => {
      if (pageViewSent) return;
      pageViewSent = true;
      titleObserver.disconnect();
      window.clearTimeout(titleTimer);
      pushDataLayerEvent('page_view', {
        event_id: eventId, // GTM's Meta PageView tag dedups against the CAPI PageView below
        page_path: pagePath,
        page_title: isFirstRoute || hasOwnTitle() ? document.title : fallbackTitle(),
        page_location: pageLocation,
      });
      // No direct gtag page_view: GTM's GA4 tag sends the dataLayer one above,
      // and GA4 Enhanced Measurement must have history page-views OFF (account setting).
    };
    const titleObserver = new MutationObserver(() => {
      if (hasOwnTitle()) sendPageView();
    });
    titleObserver.observe(document.head, { subtree: true, childList: true, characterData: true });
    const titleTimer = window.setTimeout(sendPageView, 1500);

    // No direct fbq PageView here: index.html sends the first (same eventId),
    // GTM's Meta tag sends route-change ones from the dataLayer push above.
    // A third copy here was the extra browser route in Events Manager.
    void testOpts;

    // TikTok PageView
    if (config.tiktokPixelEnabled && config.tiktokPixelId && typeof window.ttq !== 'undefined') {
      window.ttq.track('Pageview', {}, { event_id: eventId });
    }

    // Server-side PageView
    sendServerSideEvent('PageView', eventId);

    if (import.meta.env.DEV) {
      console.log(`%c[Tracking] PageView → ${location.pathname}`, 'color:#6366f1;font-weight:bold');
    }
    return sendPageView;
  }, [location.pathname, location.search, initialized]);

  return null;
}
