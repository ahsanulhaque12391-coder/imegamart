import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

function setupChunkLoadRecovery() {
  const RECOVERY_KEY = "imegamart_chunk_recovery_ts";
  const ATTEMPTS_KEY = "imegamart_chunk_recovery_n";
  const MAX_ATTEMPTS = 2; // then stop: a server that keeps serving stale chunks must not reload forever

  const recover = () => {
    try {
      const now = Date.now();
      const attempts = Number(sessionStorage.getItem(ATTEMPTS_KEY) || 0);
      if (attempts >= MAX_ATTEMPTS) {
        console.error("[App] chunk load failed repeatedly; not reloading again");
        return;
      }
      sessionStorage.setItem(ATTEMPTS_KEY, String(attempts + 1));
      const lastRecovery = Number(sessionStorage.getItem(RECOVERY_KEY) || 0);
      const recoveredRecently = now - lastRecovery < 15000;

      if (recoveredRecently) {
        sessionStorage.removeItem(RECOVERY_KEY);
        window.location.replace("/");
        return;
      }

      sessionStorage.setItem(RECOVERY_KEY, String(now));
    } catch {
      // ignore storage access issues
    }

    window.location.reload();
  };

  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    recover();
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const message = typeof reason === "string" ? reason : reason?.message;

    if (
      typeof message === "string" &&
      (message.includes("Failed to fetch dynamically imported module") ||
        message.includes("Importing a module script failed"))
    ) {
      event.preventDefault();
      recover();
    }
  });
}

try { setupChunkLoadRecovery(); } catch (e) { console.warn("Chunk recovery setup failed:", e); }

// Lazy-init to avoid circular dependency issues in production bundles
function lazyInit() {
  try {
    import("./lib/siteSettings").then(m => m.applyFavicon()).catch(() => {});
  } catch (e) { console.error('[App] Error:', e); }
  try {
    import("./lib/themeEngine").then(m => m.initTheme()).catch(() => {});
  } catch (e) { console.error('[App] Error:', e); }
  try {
    import("./lib/security").then(m => m.generateCSRFToken()).catch(() => {});
  } catch (e) { console.error('[App] Error:', e); }
}

lazyInit();

// NOTE: CSP is handled via .htaccess HTTP header — do NOT inject CSP meta tag

// The boot shell (index.html) paints the hero banner before the bundle runs; it
// is the page's Largest Contentful Paint. Committing React before that paint
// would replace the shell and make React's own copy the LCP, 1-2 s later on a
// phone. index.html resolves this once the image is on screen (2 s cap).
const heroPainted = (window as unknown as { __immHeroPaint?: Promise<void> }).__immHeroPaint ?? Promise.resolve();
// The stylesheet loads without blocking (vite.config "async-css"). Mounting before it
// has arrived paints unstyled markup with the footer on screen, then shifts the whole page.
const cssReady = new Promise<void>((resolve) => {
  const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/assets/"]');
  if (!link || link.sheet) return resolve(); // dev server has no such link
  link.addEventListener("load", () => resolve());
  link.addEventListener("error", () => resolve());
  setTimeout(resolve, 4000); // a stalled stylesheet must not keep the shop blank
});
void Promise.all([heroPainted, cssReady]).then(() => { createRoot(document.getElementById("root")!).render(<App />); });
