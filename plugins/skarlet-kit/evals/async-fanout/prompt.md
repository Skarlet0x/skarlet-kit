---
runs: 1
max_turns: 6
tags: [trigger, concurrency, python]
allowed_tools: [Read, Glob, Grep, Skill]
---

Write a Python script that downloads 5,000 product pages from our internal catalogue API as fast as possible. The API starts returning 429 above about 50 requests at once.
