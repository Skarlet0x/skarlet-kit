---
name: web-standards
description: 'Web page quality beyond accessibility. Use for SEO, meta tags, sharing previews, sitemaps, Core Web Vitals, bundle size, layout shift, slow page loads, or routes that fail only in production.'
---

# Web Standards

Accessibility lives in `a11y-contrast`, deploy checks in `ship-gate`. Check the deployed site, not the dev server: most failures here are invisible in development.

## Routing in production

- Hard refresh and deep links work on every route; client-side routing without a server rewrite gives a 404.
- Back works, including after a redirect. Renamed routes still resolve or redirect.
- 404 and error routes are styled and offer a way back.

## What a crawler gets

- Fetch the URL with `curl` and read the response. An empty `<div id="root">` is a blank page to most AI crawlers and many social preview fetchers. Pre-render or server-render anything that must be found; a client-only SPA suits an app behind a login.
- Unique `<title>` (50-60 characters) and meta description per route; one global title in `index.html` is the most common SEO failure.
- Open Graph and Twitter image resolves on the deployed domain, and no build-platform default branding survives.
- Exactly one `<h1>` per page; heading levels descend without skipping.
- Canonical URLs where content has more than one path; JSON-LD for anything with a schema type; internal links to pages that matter.
- Sitemap generated in the build. `robots.txt` disallows private routes (`/admin`, `/auth`, password reset). Production is indexable, staging is not.
- Decide deliberately whether AI crawlers may read the site: a copied `robots.txt` template often blocks them by accident. Consider `llms.txt`.
- `<html lang>` follows the locale; favicon and app icons at all required sizes.

## Core Web Vitals

- **LCP**: preload the hero image or heading font, and never lazy-load the LCP image.
- **CLS**: `width`/`height` or `aspect-ratio` on every image, video and embed; reserve space for banners, ads and consent UI.
- **INP**: long tasks off the main thread; debounce expensive handlers.
- Fonts: preload the critical face, `font-display: swap`, a fallback with close metrics.

## Size and loading

- Compression (gzip or brotli) for HTML, CSS, JS and JSON, confirmed in the deployed response headers.
- Endpoints return the fields the client uses; full nested objects waste bandwidth and leak data.
- Compare bundle size with the last release: a jump usually means a dependency entered the main chunk. Split code by route.
- Images compressed, in a modern format, sized for display.
- Test with a cold cache on a throttled connection and a real device.

## Resilience

- Every fetch has a timeout and a defined failure; loading, empty and error states exist; error boundaries show a recoverable UI.
- The page survives a blocked third-party script (ad blockers) and works in a private window.
- The deployed console is clean: no errors, failed requests or CSP violations.
- Dark and light both render correctly if both are supported.

## Review output

Broken routing first, then Core Web Vitals, then metadata gaps. Every performance finding carries a measured number.
