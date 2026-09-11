# I Mega Mart

Production e-commerce storefront and admin panel for **I Mega Mart** — a Bangladesh-focused online shop with cash-on-delivery, bKash/Nagad payments, and Pathao/RedX/Steadfast courier integrations.

## Tech stack

**Frontend**

- Vite 5 + React 18 + TypeScript
- Tailwind CSS + shadcn/ui (Radix primitives)
- Zustand (client state) + TanStack Query (server state)
- React Router 6, React Hook Form + Zod

**Backend**

- PHP + MySQL REST API under `public/api/`
- Served alongside the built SPA on cPanel/shared hosting

## Local development

Requires Node.js 18+ (or Bun). Install dependencies and start the dev server:

```sh
npm install
npm run dev
```

The app runs on `http://localhost:8080`. API calls are proxied to `/api` — point `VITE_API_URL` at a live PHP host, or run the PHP backend locally, since the API is not executed by the Vite dev server.

### Useful scripts

| Script | Purpose |
| ------ | ------- |
| `npm run dev` | Start Vite dev server |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run ESLint |
| `npm test` | Run the Vitest suite |

## Production deployment (cPanel / shared hosting)

```sh
npm install
npm run build
```

Upload **the contents of `dist/`** (not the folder itself) into the domain document root (e.g. `public_html`), and upload the `public/api/` PHP files to the matching `api/` path.

### Go-live checklist

1. Confirm `dist/index.html` references hashed assets like `/assets/index-xxxx.js` and `/assets/index-xxxx.css`.
2. Ensure the `.htaccess` from `dist/` is uploaded (required for SPA routing + correct JS MIME types).
3. Configure `public/api/config.local.php` with production DB credentials and secrets (never commit real secrets).
4. Delete stale files in the document root before uploading the new build.
5. Purge server cache (e.g. LiteSpeed) and hard-refresh the browser (`Ctrl/Cmd + Shift + R`).

## Project structure

```
src/
  components/   UI, layout, product, checkout, admin, home, seo
  pages/        Public pages + admin/ subtree
  contexts/     Cart, customer auth, mobile menu
  hooks/        Data + UI hooks (products, categories, settings)
  lib/          API client, tracking, courier, security, i18n, utils
  services/     Backend API service layer
  types/        Shared TypeScript types
public/
  api/          PHP + MySQL backend
```
