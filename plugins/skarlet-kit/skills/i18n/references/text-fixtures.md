# Text fixtures

Reuse these strings in unit and DB tests for any code that normalises, compares, sorts, searches, measures or truncates user text. Each entry names what it breaks.

| Fixture | Breaks |
|---|---|
| `İ`, `I`, `ı`, `i`, `ß`, `ẞ`, `SS`, `ς`, `σ`, `Σ`, `ﬁ` | `lower()`/`upper()` comparison; Turkish locale casing; full vs simple case folding |
| `"1,5"` vs `"1,500"` | locale-blind number parsing (1.5 in de/fr, 1500 in en) |
| `é` as U+00E9 vs `e` + U+0301 | missing NFC at the boundary; byte-wise equality; filename lookup |
| `李明`, `ไทย` (no spaces) | `split(" ")`, `\w+`, word counts; search tokenisation |
| `👨‍👩‍👧` (ZWJ sequence) | `.length`, `[:n]` truncation, grapheme limits, DB validation |
| `שלום abc` (RTL mixed with LTR) | truncation, interpolation without bidi isolates, `dir` handling |
| `12<U+200B>34`, `１２３` (zero-width split, fullwidth digits) | PII masking and validators that run before NFKC |
| Cyrillic `а` inside a Latin word | username and identifier uniqueness without a confusable check |
| `O'Neil`, `van der Berg`, `Zoë`, `Łukasz` | name lowercasing, ASCII-only validators, apostrophe handling |
| Date strings "tomorrow", "next Friday" at 23:50, 00:10, a DST day, 29 Feb | relative-date anchors, zone handling |
