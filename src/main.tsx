import { startTransition } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { cn } from "./lib/utils";
import { landingReady } from "./publicPages";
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

// NOTE: CSP is handled via .htaccess HTTP header — do NOT inject CSP meta tag

/** Whatever keeps the app waiting may do so only for so long. */
const within = (ms: number, ready: Promise<unknown>) => Promise.race([ready, new Promise((resolve) => setTimeout(resolve, ms))]);

// The stylesheet loads without blocking (vite.config "async-css"). Mounting before it
// has arrived paints unstyled markup with the footer on screen, then shifts the whole page.
const cssReady = new Promise<void>((resolve) => {
  const link = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href^="/assets/"]');
  if (!link || link.sheet) return resolve(); // dev server has no such link
  link.addEventListener("load", () => resolve());
  link.addEventListener("error", () => resolve());
});

/** Goes on in a task of its own, so that a tap in between is answered. */
const turn = () => new Promise<void>((resolve) => setTimeout(resolve));

// The first HTML (index.html, boot.php) already shows this page. The app takes its place in one
// go: once Google's "largest paint" of the first HTML has been reported (index.html), with the
// styles, the web fonts and the page's own content at hand. It is drawn in slices
// (startTransition), what is below a phone's screen after the rest (Later.tsx).
async function start() {
  const shellPainted = (window as unknown as { __immShellPaint?: Promise<void> }).__immShellPaint;
  const fontsReady = Promise.all(["400 16px Inter", "700 16px Montserrat"].map((font) => document.fonts?.load(font))).catch(() => undefined);
  await turn();
  const ready = within(4000, Promise.all([cssReady, fontsReady, landingReady()]));
  await turn();
  cn("p-0"); // its tables are built at the first call: here rather than in the middle of the first drawing
  await Promise.all([shellPainted, ready]);
  const root = createRoot(document.getElementById("root")!);
  startTransition(() => root.render(<App />));
}
void start();
