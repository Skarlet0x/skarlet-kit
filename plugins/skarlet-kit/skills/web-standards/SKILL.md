---
name: web-standards
description: Web app quality beyond accessibility — SEO, metadata, Core Web Vitals, bundle size, and the routing failures that only appear in production. Use when building or reviewing a web page or SPA, adding routes, setting meta tags or Open Graph, optimizing load performance, fixing layout shift, or when the user mentions Lighthouse, SEO, sitemap, sharing previews, or slow page loads.
---

# Web Standards

Accessibility lives in `a11y-contrast`; deploy checks in `ship-gate`. This is the rest of what makes a web app good.

## Metadata — per route, not per app

- **Unique `<title>` and meta description on every route.** Keep titles around 50-60 characters so they are not truncated in results. A single global title in `index.html` means every page of an SPA is identical to a crawler, which is the most common SEO failure in the category and invisible in development.
- Open Graph and Twitter tags with an image that **actually resolves on the deployed domain**. Check the built site, not the local path, and confirm no build-platform default branding survived.
- Canonical URLs set, especially where the same content is reachable at more than one path.
- `robots.txt` and `sitemap.xml` present and correct. Private routes (`/admin`, `/auth`, password reset) disallowed. Production indexable; **staging is not** — a staging environment in the index competes with production and is hard to unwind.
- Sitemap generated as a pre-build step rather than hand-maintained. A hand-edited sitemap is wrong within two releases.
- `<html lang>` matches the content and switches with locale.
- Favicon and app icons at all required sizes.

## Is there anything in the HTML?

**View source on the deployed page.** If the body is an empty `<div id="root">` and nothing else, every crawler that does not execute JavaScript sees a blank page — and that includes many social preview fetchers and most AI crawlers, whatever search engines manage.

- For anything that needs to be found, pre-render or server-render the content. A client-only SPA is a legitimate choice for an app behind a login; it is the wrong choice for a marketing or content page.
- Confirm what a crawler actually gets: fetch the URL with `curl` and read the response, rather than trusting the rendered browser view.
- **Exactly one `<h1>` per page**, describing that page. Zero is as bad as three, and generated layouts produce both.
- Heading levels descend without skipping — they are a document outline, not a type scale. Style with CSS, not by picking `<h4>` because it looks right.
- **Structured data** (JSON-LD) for anything with a schema type — article, product, event, organization, FAQ. It is how rich results are generated, and it is a few lines.
- Descriptive URLs over generated ids where the URL is user-visible.
- Internal links to the pages that matter; a page reachable from nothing is invisible to a crawler.

### AI crawlers
- Decide deliberately whether AI crawlers may read the site, and express it in `robots.txt`. Blocking them by accident — often copied from a template — removes you from AI-assisted search results entirely.
- Consider an `llms.txt` describing the site in plain text for model consumers.

## Response size

- **Compression on by default** (gzip or brotli) for HTML, CSS, JS and JSON. An uncompressed JSON response is often several times larger than it needs to be, and this is usually one line of server or CDN configuration.
- Return the fields the client uses. A list endpoint returning full nested objects to render three columns is bandwidth and leaked data at once.
- Check the deployed response headers rather than assuming the platform did it.

## Routing failures that only appear in production

- **Hard refresh on every route.** Client-side routing without a server rewrite gives a 404 on refresh — always found by a user, never by you.
- Deep links and a URL opened in a fresh tab both work.
- Back button behaves, including after a redirect.
- Previously indexed URLs still resolve or redirect after a route rename. Check for broken inbound links.
- 404 and error routes are styled and offer a way back.

## Core Web Vitals

- **LCP**: the largest element is usually a hero image or heading — preload it, and do not lazy-load it. Lazy-loading the LCP image is a common self-inflicted regression.
- **CLS**: explicit `width`/`height` or `aspect-ratio` on every image, video and embed. Reserve space for anything injected late — banners, ads, consent UI. A consent banner that pushes content down is a layout-shift failure and a UX one.
- **INP**: keep long tasks off the main thread; debounce expensive handlers.
- Fonts: preload the critical face and use `font-display: swap`, with a fallback stack whose metrics are close enough not to reflow.

## Bundle and loading

- Compare bundle size against the last release. An unexplained jump usually means a dependency got pulled into the main chunk.
- Routes code-split; the initial bundle is not shipping the whole app.
- Images compressed, served in a modern format, sized for their display size.
- Test with a **cold cache on a throttled connection**, and on a real device — not on your machine with everything warm.
- Degrade sanely when a third-party script is blocked. Ad blockers break analytics and sometimes take the page down with them.

## Resilience

- Every fetch has a timeout and a defined failure behavior.
- Loading, empty and error states for anything asynchronous the user can see. No infinite spinners.
- Error boundaries catch render crashes and show a recoverable UI rather than a white screen.
- Works in a private window — catches "it only works because my session was already warm".
- **Console clean on the deployed site** — no errors, no failed requests, no CSP violations. A console full of red is both a bug you have not noticed and the most visible tell of an unfinished app.
- Dark and light both render correctly if both are supported.

## Review output

Report by user impact: broken routing first, then Core Web Vitals with measured numbers, then metadata gaps. Every performance finding carries a number — a claim that something is slow without a measurement is not actionable.
