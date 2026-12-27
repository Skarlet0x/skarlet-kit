# Content or marketing site (landing page, blog, docs)

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Speed and metadata: `web-standards`. Consent: `privacy-consent`.

## Checklist

### Before building

- Every indexable page answers with its text, title, canonical and links in the first HTML (static or server-rendered); rendering by Google is queued, and many other bots run no JavaScript. [1]
- URL scheme decided once: one host, one trailing-slash rule, one language prefix; no `#/route` paths, since fragments are not indexed. [1]
- Replacing an existing site: export all old URLs first (sitemap, logs, search console, backlinks) and map each to its nearest new page; sending them all to the home page is not a move. [2]
- Decide who publishes and how fast it must be live; that picks static build, on-demand regeneration or server rendering.

### While building

- The hero image is a real `<img>` in the HTML, never lazy, with `fetchpriority="high"` on that one only; not a CSS background, `data-src` or client-rendered. [3]
- `width` and `height` on every image, reserved height for embeds, ads and banners; collapsing an empty ad slot is a shift too. [4]
- Fonts: WOFF2 only, subset, one or two preloaded at most, fallback tuned with `size-adjust`; preload ignores `unicode-range`, so it can fetch subsets nobody needs. [5]
- An unknown URL gives a real 404, not a 200 with "not found"; a client-only app redirects to a server URL that returns 404 or adds `noindex`. [1]
- `noindex` is never in the initial HTML to be removed later by script: Google may skip rendering and never see the removal. [1]
- Languages: `hreflang` sets are identical on all versions, include the page itself, use absolute URLs, and point both ways, otherwise they are ignored; `en-GB`, not `en-UK`. [6]
- Sitemap: only canonical, indexable, absolute URLs, at most 50,000 or 50 MB per file; `lastmod` changes only when the content does. `priority` and `changefreq` do nothing. [7]
- Paged lists: each page has its own URL and its own canonical (not page 1), reachable by `<a href>`; a "load more" button alone hides the rest. [8]
- Text from a CMS or Markdown is sanitised at render, and preview routes need a secret and send `noindex` and `no-store`.
- Consent banner and hero never load through the tag manager: they arrive late, and blockers remove them. [9]

### Before launch

- Staging is behind a password. `robots.txt` does not keep it out of the index, and a blocked page's `noindex` is never read. [10]
- The staging `noindex`, `Disallow` and canonical host are gone in production: check the live response headers too, `X-Robots-Tag` is invisible in the page source. [10]
- Redirects are 301 or 308, straight to the final URL (at most 3 hops, Googlebot stops at 10), tested from the exported list, and kept at least a year. [2]
- With tags off and then on, compare LCP, INP and CLS on a mid-range phone; targets at p75 are 2.5 s, 200 ms, 0.1. [3][4][11]
- No analytics, embed, map or font request leaves the browser before consent where consent is needed; check the network tab in a fresh profile.
- The contact or newsletter form is sent once for real and arrives; its failure raises an alert, because nobody else will report it.

### Once it runs

- `robots.txt` answers 200 or 404, never 5xx or 429: errors there stop crawling for the first 12 hours, so the rate limiter leaves it out. Its content is cached for up to 24 h. [12]
- Maintenance answers 503 with `Retry-After` for one or two days at most, with `robots.txt` still served; 403, 404 or `noindex` remove pages. [13]
- Each quarter: broken links, tags without an owner (pausing a tag removes its code, a blocking trigger does not), pages nobody maintains. [9]

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Main content appears late | Split LCP in four: server time (~40 %), load delay (<10 %), download (~40 %), render delay (<10 %) | Large load delay: take off `lazy`, put the image in HTML, prioritise. Large render delay: defer scripts, cut CSS. Large server time: CDN cache. Large download: AVIF/WebP, right size | Compressing the image is the usual reflex and moves nothing when the delay is discovery or JavaScript | [3] |
| First byte slow, page the same for everybody | Cache status and `Age` at the CDN; time at origin | Prerender → a lifetime at the CDN (its own setting or header, or `max-age`) with `stale-while-revalidate` → purge on publish → faster origin | Any `Set-Cookie` or per-visitor HTML prevents or poisons shared caching. `s-maxage` stops Cloudflare and Google's CDN from serving stale. More servers do not help a page that need not be computed | [14][17] |
| Origin falls over when a post goes viral | Share of requests reaching the origin; query strings such as `utm_*`, `fbclid` splitting the cache key | Drop tracking parameters from the key → cache HTML → collapse simultaneous misses → `stale-if-error` (without `s-maxage`) → scale | Autoscaling reacts after the peak and pays for identical pages | [14] |
| Editor published, visitors see the old text | Which layer is old: browser, CDN, build, CMS API | HTML `no-cache` in the browser, short at the CDN → purge by page tag from the publish webhook → rebuild only touched pages | Turning caching off. Purging everything on each edit sends the whole load to the origin | [14] |
| After a deploy, some visitors get a blank page | 404s for old hashed scripts | Keep the previous releases' assets for some days → HTML never cached long → reload once on a failed chunk | A reload without a once-only guard loops |  |
| Layout jumps, lab score is fine | Field CLS above lab CLS: shifts after load, from scrolling, consent bar, late ads | Reserve space → overlay the banner → matched fallback font → animate `transform` | `font-display: optional` ends font shifts but slow first visits never see the brand font | [4][5] |
| Page is there but typing and tapping lag | Long tasks by script origin; repeat with tags blocked | Remove tags → load after `load` event → replace chat and video embeds with a click-to-load preview → ship less hydration | Moving tags to a manager changes the owner, not the cost. Marketing must agree to the removals | [9] |
| Page missing from search | URL inspection: blocked, `noindex`, other canonical, or crawled and not indexed | Unblock so that the rule can be read → fix canonical → link internally → improve or merge thin pages | Resubmitting the sitemap does not fix a page judged not worth indexing | [1][10] |
| Traffic halves after a relaunch | Old URLs in the logs: 404, chain, or home page; staging `noindex` left | Restore the mapping one to one → direct 301 → new sitemap → own links updated | A few weeks of movement is normal for small sites; a second restructure during that time hides the cause | [2] |
| Wrong language or country version ranks | Return links and self reference in `hreflang`; canonical pointing to another language | Fix the pairs → canonical per language → add `x-default` → show a suggestion instead of redirecting by IP | Redirecting by IP or `Accept-Language` can keep crawlers and travellers from the other versions | [6] |
| Hundreds of machine-made pages, ranking falls | Do the pages say something the visitor cannot get elsewhere | Remove or `noindex` the bulk → merge → add own data → human editor | Google counts mass pages without added value as spam whichever tool wrote them | [15] |
| Form or comments fill with spam | Which channel: bot posting directly, or people | Hidden field and minimum time → rate limit → server-side bot check → moderation before publishing → `rel="ugc"` | A visual puzzle as first step costs real enquiries and is an accessibility barrier | [15] |
| Back button reloads slowly or loses the position | DevTools back/forward cache test | Remove `unload` listeners (`pagehide` instead) → no `no-store` on public pages → close connections on `pagehide` | About 1 in 5 mobile navigations are back or forward, so this is often cheaper than any speed work. Current Chrome, except on iOS, no longer fires `unload` at all. Refresh personal state on `pageshow` | [16] |
| Build takes 40 minutes at 20,000 pages | Time split: data fetch, image processing, rendering | Cache images and fetched data between builds → build only changed pages → render the long tail on demand and cache it | On-demand rendering brings back a server that can fail and a cache to purge |  |
| Site search in docs finds nothing | Log of queries without a result | Prebuilt client index for a few thousand pages → synonyms from the log → a hosted search | A search server for 200 pages. A client index over a few MB hurts phones |  |

## Sources

1. JavaScript SEO basics, https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
2. Site moves with URL changes, https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes
3. Optimize LCP, https://web.dev/articles/optimize-lcp
4. Optimize CLS, https://web.dev/articles/optimize-cls
5. Font best practices, https://web.dev/articles/font-best-practices
6. Localized versions, https://developers.google.com/search/docs/specialty/international/localized-versions
7. Build a sitemap, https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
8. Pagination and incremental loading, https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading
9. Tag best practices, https://web.dev/articles/tag-best-practices
10. Block indexing, https://developers.google.com/search/docs/crawling-indexing/block-indexing
11. INP, https://web.dev/articles/inp
12. robots.txt specification, https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt
13. Pause an online business, https://developers.google.com/search/docs/crawling-indexing/pause-online-business
14. Cache-Control, https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control : shared-cache and stale directives. Modified 2026-12-16. The cookie, cache-key and purge remarks are own judgement.
15. Spam policies, https://developers.google.com/search/docs/essentials/spam-policies : scaled content, user-generated spam. No date read. `rel="ugc"`: https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links
16. Back/forward cache, https://web.dev/articles/bfcache
17. CDN rules on stale answers, https://developers.cloudflare.com/cache/concepts/cache-control/ and https://docs.cloud.google.com/cdn/docs/caching
