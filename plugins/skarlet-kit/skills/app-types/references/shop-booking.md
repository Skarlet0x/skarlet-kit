# Online shop, booking or marketplace

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Legal lines describe EU rules as engineering requirements, not legal advice; national law can add to them. Money: `database-design`. Card data: `security-gate`.

## Checklist

### Before building

- Write down when stock is taken: at cart, at start of payment, or at payment. Default: hold at start of payment, with an end time; a cart promises nothing.
- Hold and stock ledger live in the same database so that both change in one transaction; Shopify moved its holds from Redis to MySQL for this reason. [1]
- Bookings: the database refuses the overlap (Postgres exclusion constraint on resource and time range, `btree_gist`), with half-open ranges `[start, end)` so that back-to-back fits. [2]
- Countries decided: VAT rate by the buyer's country, unless the seller is established in one member state only and its cross-border EU consumer sales (goods plus digital services, net) stayed at or below EUR 10,000 in this and the previous calendar year; from 2027-01-01 that exception holds only for goods sent from the seller's own country. Prices shown to consumers include tax. [3][33]
- Goods sent from outside the EU in consignments up to EUR 150: from 1 July 2026 until 1 July 2028 EUR 3 duty per item (per tariff class, not per piece; some origins exempt), so the landed price has to include it. [4]
- Marketplace: collect and check trader identity, register number, payment account and self-certification before the first offer, and show the trader on the offer; platforms that are micro or small enterprises are exempt. [5]

### While building

- An order stores its own copy of name, price, tax rate, discount, address and terms version; later catalogue edits change no old order.
- The final order button says only "order with obligation to pay" or something equally clear (German: "zahlungspflichtig bestellen"); otherwise the consumer is not bound. "Continue" says nothing about paying. [6][7]
- Directly above it: main features, total with all costs, duration and termination where they apply. Delivery limits and accepted payment types are shown at the latest when checkout begins. No pre-ticked extras. [6][8]
- Withdrawal function, in force since 19 June 2026 for contracts made online that carry a withdrawal right: prominent, available for the whole period, labelled "withdraw from contract here" or equivalent; asks for name, contract and where to send the receipt; a second step "confirm withdrawal"; then an acknowledgement with content, date and time. [9][10]
- That function works for guests and for part of an order, and does not demand a reason or a login the purchase did not need.
- Withdrawal lasts 14 days, for goods from delivery of the last parcel, for services and digital content from the contract; missing information about it adds a year. Refund within 14 days including standard delivery, by the same means of payment; for goods it may wait for the return or proof of dispatch. [8][11]
- Each product carries a flag for its withdrawal rule: dated leisure, accommodation, car hire, goods transport and perishable goods are exempt; custom-made and unsealed hygiene or media goods have their own rules; digital content loses the right only once supply has begun, after express consent and the buyer's acknowledgement that the right is lost, both repeated in the confirmation. [8][12]
- "Was" prices come from a stored price history: the reference is the lowest price of at least the 30 days before the reduction, not the list price; countries differ on growing reductions, perishable and new goods. [13]
- Product offers show manufacturer name, postal and electronic address (or the EU responsible person), a picture and identifiers, and warnings in the buyer's language; feeds need these fields. [14]
- Visitors from other EU countries are not blocked, nor redirected without explicit consent, and the version they first asked for stays reachable; a card is not refused for its country of issue. [15]

### Before launch

- Accessibility act: consumer e-commerce is covered since 28 June 2025, including sign-in and payment steps, with a published accessibility statement; service providers under 10 people and up to EUR 2 million turnover or balance sheet are exempt. Test checkout by keyboard and screen reader. [16][17]
- Payment form embedded in your page (iframe): the short PCI questionnaire (SAQ A) needs protection against scripts on that page or the provider's confirmation; a full redirect does not. [18]
- Test in parallel: 200 buyers for 10 pieces sells exactly 10; payment arriving after the hold ended has a defined result (re-reserve, else refund by itself).
- Links to the EU online dispute platform are removed from footer, terms and mails: it was closed on 20 July 2025. [19]

### Once it runs

- Daily: paid without order, order without payment, negative stock, holds past their end, refunds older than 10 days.
- Checkout watched as a funnel per step, country and payment type, with an alert on completed orders per hour against the same hour last week; most checkout faults throw no error.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Sold more than in stock | Read, then write in two statements; or stock kept in two systems | One conditional update `set stock = stock - n where id = ? and stock >= n`, check that one row changed → hold with end time → ledger with holds | Checking stock in code before writing never closes the gap. Offline channels need a safety margin as well | [20] |
| One hot item: checkouts queue, database CPU low | Lock waits on a single row; connections used up | Shorten the transaction (no provider call inside) → one row per piece with `SKIP LOCKED` and a bounded pool (Shopify: at most 1,000 rows per item and place) | Rows and a refill job to run; watch lock order and isolation level. Needless below real contention. A Redis counter is fast but cannot commit together with the ledger | [1] |
| Flash sale takes the whole shop down | Is it browsing, stock check or payment that saturates | Serve product pages from the CDN and only availability live → drop search extras → waiting room in front of checkout → purchase limit per account → load test | A waiting room protects, it does not add stock or fairness against bots. Set its rate to what checkout was measured to carry. Autoscaling cannot help one locked row | [21] |
| Two guests have the same room or slot | Overlap check in code, no constraint | Exclusion constraint → catch the violation and offer other slots → short hold during payment → for outside calendars, re-check at confirmation | A unique key on start time misses partial overlap. Calendar feeds lag, so channels can still collide: use an API with confirmation or keep a buffer | [2] |
| Booking is an hour off, or a day is missing | Stored as UTC only, or without the venue's zone; around the clock change | Store the instant plus the venue's IANA zone → for future appointments keep local time as well → nights as dates, not timestamps | UTC alone is wrong for future local appointments when zone rules change |  |
| Stock blocked by people who never pay | Age of holds; provider session still open | End time on the hold → end the provider's session too → release on its expiry event and by an own sweep | Stripe Checkout sessions last 24 h by default and at least 30 min, so a 10-minute hold must expire the session by API or accept late payments | [22] |
| Paid, but no order | Fulfilment only on the return page; webhook failures | Create the order as pending before payment → fulfil from the webhook → call the same repeat-safe function from the return page → daily comparison | Return page alone loses everyone who closes the tab. Delayed methods complete the session before the money arrives: check payment status and handle the later success and failure events (`async_payment_succeeded`, `async_payment_failed`) | [23] |
| Charged or shipped twice | Same order, two payment attempts or two runs of fulfilment | Key per order attempt, stored before the call → unique constraint on fulfilment → event ids recorded | Stripe v1 keys can be removed after 24 h: later retries need your own record. Events arrive unordered and repeated, for up to three days | [24][25] |
| Many leave at checkout | Step where they leave, by device and country | Show total cost and an honest delivery date early → guest checkout → fewer fields (12 to 14 elements are enough, average is 23) → local payment types | Survey: 40 % extra costs, 20 % delivery too slow, 19 % no trust with card data, 18 % forced account, 17 % too long. A redesign before showing costs early treats the smaller cause | [26] |
| Total differs by a cent between cart, invoice and provider | Rounding per line against per total; float; discount before or after tax | Whole minor units → one pricing function on the server used everywhere → rule written down → provider receives the computed lines | Not every currency has two decimals (JPY none; ISK is sent with two). Recomputing in the browser brings the difference back | [27] |
| Price or stock on the page is out of date | Age of the cached part | Cache the page, load price and availability separately → check again at start of payment and show the change | No cache at all makes the catalogue slow for a value that matters only at payment. Changing the price silently at the end loses trust and may breach the duty to show the total |  |
| Search returns nothing for things you sell | Zero-result queries, sorted by count | Synonyms, units and abbreviations ("13in") → typo tolerance → attributes indexed as fields → pages such as "returns" in the results → a search engine | 56 % of tested sites fail on query types. Vector search as the first step is weak on model numbers: exact match has to win | [28] |
| Filters are slow | Plan of the slowest combination; is it the list or the counts per filter | Index for the common combinations → counts for visible filters only, cached or capped ("1000+") → identifiers as keywords → a search engine | A search engine is a second copy with delay and a re-index job. An index per combination slows each write | [29] |
| Crawlers request millions of filter URLs | Logs: parameters by bot | Block filter parameters in `robots.txt` → fixed parameter order → 404 for empty combinations → keep an unfiltered list crawlable | `canonical` and `nofollow` still let them crawl. Do not block category pages you want ranked | [30] |
| Search listing shows the wrong price | Markup built by script; expired `priceValidUntil` | Product markup in the first HTML from the same value as the page → correct availability → feed | A past end date can remove the listing | [31] |
| Sold-out product: delete the page? | Coming back or gone for good | Coming back: keep it, mark out of stock, offer alternatives. Gone: 301 to a true successor, otherwise 404/410 | Redirecting all to the category is treated like a missing page and annoys buyers | [32] |
| Bots buy everything or test stolen cards | Many small payments, high decline rate, same network or device | Limits per card, account, address and device → provider's fraud rules → bot check at payment only → hold releases quickly | A puzzle for everyone costs orders. Limits per IP alone hit offices and mobile networks |  |
| Marketplace: refund after the seller was paid | Balance per seller | Pay out after delivery plus a reserve → ledger per seller → negative balance taken from the next payout | Holding money for others can need a licence: use the provider's marketplace product, not your own account |  |

## Sources

1. Shopify Engineering, Scaling inventory reservations, https://shopify.engineering/scaling-inventory-reservations
2. PostgreSQL range types, https://www.postgresql.org/docs/current/rangetypes.html
3. EU VAT One Stop Shop, https://vat-one-stop-shop.ec.europa.eu/index_en
4. European Commission, temporary flat fee, https://taxation-customs.ec.europa.eu/news/guidance-and-legal-text-temporary-flat-fee-low-value-imports-which-will-apply-until-1-july-2028-2026-06-08_en
5. Digital Services Act Art. 30, https://www.eu-digital-services-act.com/Digital_Services_Act_Article_30.html : trader traceability. Unofficial copy of the text; exemption of micro and small platforms in Art. 29 of the same copy.
6. Directive 2011/83/EU Art. 8, https://www.legislation.gov.uk/eudr/2011/83/article/8 : button, information, confirmation. Official UK archive of the EU text, without later EU amendments.
7. BGB § 312j, https://www.gesetze-im-internet.de/bgb/__312j.html
8. Your Europe, e-commerce and distance selling, https://europa.eu/youreurope/business/selling-in-eu/selling-goods-services/ecommerce-distance-selling/index_en.htm
9. Directive (EU) 2023/2673, http://publications.europa.eu/resource/cellar/ba0121b2-8d8f-11ee-8aa6-01aa75ed71a1.0006.03/DOC_1 : Art. 11a labels, steps, scope; national rules apply from 2026-06-19. National laws may have come later in some countries (unconfirmed).
10. BGB § 356a, https://www.gesetze-im-internet.de/bgb/__356a.html
11. Directive 2011/83/EU Art. 13, https://www.legislation.gov.uk/eudr/2011/83/article/13 : refund rules. Same archive.
12. Directive 2011/83/EU Art. 16, https://www.legislation.gov.uk/eudr/2011/83/article/16 : exceptions. Same archive.
13. PAngV § 11, https://www.gesetze-im-internet.de/pangv_2022/__11.html : 30-day lowest price in German law, with exceptions. EU article behind it (98/6/EC Art. 6a): https://www.legislation.gov.uk/eudr/2019/2161/article/2
14. Regulation (EU) 2023/988, http://publications.europa.eu/resource/cellar/b5f5fb53-f906-11ed-a05c-01aa75ed71a1.0006.03/DOC_1
15. Regulation (EU) 2018/302, https://www.legislation.gov.uk/eur/2018/302/article/3/adopted
16. Directive (EU) 2019/882, https://www.legislation.gov.uk/eudr/2019/882/article/2 , /article/4 and /annex/I : scope, date, exemption, identification and payment functions.
17. BFSG, https://www.gesetze-im-internet.de/bfsg/BJNR297010021.html
18. PCI SSC, SAQ A eligibility, https://blog.pcisecuritystandards.org/faq-clarifies-new-saq-a-eligibility-criteria-for-e-commerce-merchants
19. European Commission, ODR closure, https://consumer-redress.ec.europa.eu/site-relocation_en
20. PostgreSQL transaction isolation, https://www.postgresql.org/docs/current/transaction-iso.html
21. Cloudflare Waiting Room, https://developers.cloudflare.com/waiting-room/about/
22. Stripe, limited inventory, https://docs.stripe.com/payments/checkout/managing-limited-inventory.md?ui=full-page
23. Stripe, fulfilment, https://docs.stripe.com/checkout/fulfillment.md?ui=full-page
24. Stripe, idempotent requests, https://docs.stripe.com/api/idempotent_requests
25. Stripe, webhooks, https://docs.stripe.com/webhooks
26. Baymard, cart abandonment, https://baymard.com/lists/cart-abandonment-rate
27. Stripe, currencies, https://docs.stripe.com/currencies
28. Baymard, search query types, https://baymard.com/blog/ecommerce-search-query-types
29. Elastic, tune for search speed, https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/search-speed
30. Google, faceted navigation, https://developers.google.com/search/docs/crawling-indexing/crawling-managing-faceted-navigation
31. Google, merchant listing markup, https://developers.google.com/search/docs/appearance/structured-data/merchant-listing
32. Google, pause an online business, https://developers.google.com/search/docs/crawling-indexing/pause-online-business
33. VAT threshold, https://www.legislation.gov.uk/eudr/2017/2455/article/2 (Art. 59c); change from 2027 by Directive (EU) 2025/516, https://eur-lex.europa.eu/eli/dir/2025/516/oj/eng (read in an unofficial copy).
