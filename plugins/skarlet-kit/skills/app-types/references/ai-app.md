# AI app (chat, assistant, document search, agents)

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Evals, prompts, retrieval: `llmops-eval`. Untrusted text: `security-gate` → `llm.md`. Limits, prices and stop reasons are examples from one provider; look up your own.

## Checklist

### Before building

- Try the smallest form first: one call with the right context, then a fixed chain of calls, then an agent; an agent only where the number of steps cannot be known. [1]
- Knowledge under about 200,000 tokens (some 500 pages): put all of it in the prompt with caching before building retrieval. [2]
- 20 to 50 test cases from real failures exist before the prompt is tuned, each with a clear pass or fail. [3]
- For each agent, tick: reads private data, reads untrusted text, can send something out. All three together is the design to refuse; take one away. [4]
- Written down: what a wrong answer costs and who notices; this decides on sources shown, human approval, or no launch.

### While building

- Access rights are applied inside the retrieval query, from the session, not by the prompt and not after the search; deleted or unshared documents leave the index in minutes, with a test.
- Links and images in answers count as sending out: a rendered image URL can carry private data without a click. Allow only known hosts, show the target of links. [4]
- Every ending is handled, not only the normal one: cut off by length, context full, refusal, paused tool loop, schema failure. A refusal can come with HTTP 200. [5][6]
- Streams can fail after the 200: after a lost connection or the length limit, keep the partial text, mark it unfinished and offer "continue" or "again". After a refusal, discard the partial answer and run none of its tool calls, complete ones included. Structured output that was cut off is discarded and requested again. [6][7]
- Stable parts first (tools, system text, documents), changing parts last; no time stamp, user name or random order in front. Verify by cache-read tokens in the response, since a prompt that is too short is skipped without an error. [8]
- Tools: few, with clear borders and examples, absolute identifiers, errors that say what to do next; a write tool is safe to repeat. [1]
- Loops end by step count, time and money, and by "same call with same arguments twice"; the user sees what was done up to then. [1]
- Every answer from documents names passages that the server checked to exist; "not found in the documents" is a designed and tested result.
- The embedding model and chunking version are stored with each vector; a change means a second index beside the first and a switch, never a mixture.

### Before launch

- Each case run several times: 75 % per run means about 42 % for three in a row, and users meet the second number. [3]
- People are told at the first contact that they talk to an AI, unless obvious (EU AI Act Art. 50, in force since 2 August 2026); generated media and text are machine-readably marked by the provider of the system, since 2 December 2026 also for systems that were on the market before. Whoever publishes deepfakes, or AI text on matters of public interest that no person reviewed, has to say so as well. [9][10][11]
- Attack cases in the test set: instructions in a document, web page, file name, image and tool result; another tenant's document asked for by name. [12]
- Load test with real token sizes: limits are per minute for input and output, and a sudden rise can give 429 while below them. [13]
- Data path written down: what the provider stores and for how long, region, training use, and deletion of chats, files, vectors and logs together.

### Once it runs

- A person reads a sample of full transcripts weekly; scores alone hide a broken judge. [3]
- Model id fixed in configuration with its retirement date in the calendar (Anthropic gives at least 60 days, after that requests fail); the test set runs on the successor well before. [14]
- Measured per feature: cost per solved task, time to first word, cache-hit share, refusals and cut-offs, share of answers without a source, thumbs down with transcript.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Wrong answers from documents | Was the right passage among those retrieved? No: search. Yes: prompt or model | Search: repair parsing (tables, scans), add keyword search, add context to chunks, rerank. Answer: fewer, better passages, demand citations, stronger model | A bigger model cannot use a passage it never got. Measured by Anthropic, top-20 misses fell from 5.7 % to 3.7 % with contextual embeddings, 2.9 % with keyword search added, 1.9 % with reranking | [2] |
| Names, codes, error numbers not found | Exact term in the query, similar but wrong passages | Keyword and vector search merged by rank → metadata filter → rerank | Changing the embedding model rarely helps and forces a full re-index | [2][15] |
| Search with a filter returns too few results | Approximate index searched first, filter applied after | Exact search when the filter leaves few rows → partial index or partition per tenant → iterative scan → higher `ef_search` | pgvector looks at 40 candidates by default; iterative scan is on by default only from 1.0, and only for HNSW. Raising the number slows every query | [15] |
| Someone sees content from a document they may not open | Where the filter is; shared answer cache; old permissions in the index | Filter in the query from the session → key the cache by tenant and rights → sync revocations → re-check at display | "Only answer from allowed documents" in the prompt is no protection. An index per user is safe but expensive | [12] |
| Long wait before anything appears | Time to first token against total; prompt size; steps before the answer | Stream → show real steps → cache the prefix → shorter prompt → parallel searches → smaller model for routing | Streaming improves the feeling, not the total, and shows text before a check can stop it | [8] |
| Streaming works locally, arrives in one piece in production | Proxy or CDN buffering, compression | `X-Accel-Buffering: no` or buffering off for this route → no compression there → regular pings | nginx buffers by default and closes after 60 s without data; a silent tool call needs pings | [16] |
| Bill rises faster than use | Tokens by feature, step and user; cache-read share; long chats sent whole each turn | Fix the prefix → trim tool results → batch for work that can wait → lower effort setting → cap output and steps → summarise history → smaller model where the test set agrees | Cheaper model first is the reflex; an uncached prefix or a loop is often the cause. Summaries lose details and rebuild the cache | [8][17] |
| Cache is on, hit share near zero | Compare two consecutive requests byte by byte | Move time and user data to the end → fixed order of tools and JSON keys → mark the last stable block → send parallel requests only after the first answer has begun | Claude: 5 minutes by default, writes cost 1.25 times (1 hour: 2 times), so rare prompts get dearer. Changing tools empties all of it | [8] |
| 429 at peaks | Which limit: requests, input, output, ramp, or monthly spend | Honour `retry-after` → queue with priority for people over jobs → spread jobs → raise cache share → higher tier → second provider | A spend-cap 429 has no `retry-after` and retrying never helps; at Claude, a limit you set yourself answers 400 instead, so handle both. A second provider needs its own prompts and tests | [13] |
| Agent runs in circles | Transcript: same call repeated, unclear tool error, missing "done" | Better tool errors → repeat detection → step and cost cap → explicit finish condition → a fixed flow for the known part | Raising the step limit buys more circles. More agents multiply tokens and hide the fault | [1] |
| Agent did something nobody wanted | Which text triggered it; which right allowed it | Remove the right → user's own token instead of a service account → draft, then confirm with the exact effect shown → undo | A filter for injected text misses some, and one miss is enough. Confirming everything trains people to click yes | [4][12] |
| Text in a file or page steers the assistant | Same task with and without the file | No outgoing channel while untrusted text is in context → separate step that returns only typed fields → host allow list | Stern wording in the prompt and delimiters lower the rate, they do not close the hole | [4][12] |
| JSON is sometimes broken | Stop reason: length, refusal, or shape | Provider's schema mode → higher output limit → simpler schema → one retry with the error | A valid shape says nothing about true values: check ranges and ids against the database. Repairing cut-off JSON invents data | [5] |
| Quality fell and nobody changed anything | Model alias, provider change, new documents, other kinds of question | Pin the model → run the test set on a schedule → compare transcripts by version → roll back prompt and index separately | Without a stored version per answer the cause cannot be found afterwards |  |
| Test scores rise, users stay unhappy | Read failed and passed transcripts; compare judge with a person | Cases from real complaints → calibrate the judge → several runs → score the result, not the path | 0 % over many runs usually means a broken test. A judge tends to favour text from its own model | [3][18] |
| Long chats become worse or stop with an error | Tokens per turn; context-full stop reason | Remove old tool output → summarise with fixed fields (goal, decisions, open points) → offer a new chat → keep facts in a store | A larger window costs more on every turn and does not repair a cluttered context | [5] |
| Same question asked thousands of times | Share of near-identical questions; do answers depend on the user | Suggested questions with reviewed answers → exact-match cache → cache by similarity | Similarity caching mixes "with" and "without", and tenants: high threshold, key by tenant and document version |  |
| A few users burn the budget | Tokens per account and day; automated clients | Daily budget per account checked before the call → sign-in before expensive features → provider cap as last net | The provider cap stops everybody, so it must not be the only limit | [12][13] |

## Sources

1. Anthropic, Building effective agents, https://www.anthropic.com/engineering/building-effective-agents
2. Anthropic, Contextual retrieval, https://www.anthropic.com/engineering/contextual-retrieval : 200,000-token threshold, miss rates. 2024-09-19; vendor's own measurement, and windows have grown since.
3. Anthropic, Demystifying evals for AI agents, https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
4. S. Willison, The lethal trifecta, https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/
5. Claude docs, stop reasons, https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
6. Claude docs, refusal responses, https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback/reference/responses : refusal as a 200 response.
7. Claude docs, streaming, https://platform.claude.com/docs/en/build-with-claude/streaming
8. Claude docs, prompt caching, https://platform.claude.com/docs/en/build-with-claude/prompt-caching
9. AI Act Art. 50, https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50
10. AI Act Art. 113, https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-113
11. AI Act Art. 111, https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-111
12. OWASP Top 10 for LLM applications 2026, https://raw.githubusercontent.com/GenAI-Security-Project/GenAI-LLM-Top10/main/README.md : list only (injection, disclosure, excessive agency, unbounded consumption, vector weaknesses). 2026-08-04. The full entries were not read.
13. Claude docs, rate limits, https://platform.claude.com/docs/en/api/rate-limits
14. Claude docs, model deprecations, https://platform.claude.com/docs/en/about-claude/model-deprecations
15. pgvector README, https://github.com/pgvector/pgvector
16. nginx proxy module, https://nginx.org/en/docs/http/ngx_http_proxy_module.html
17. Claude docs, optimizing for cost and intelligence, https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence : batch at half price for work that can wait 24 h.
18. LLM evaluators favour their own generations, https://arxiv.org/abs/2404.13076 (excerpt read)
