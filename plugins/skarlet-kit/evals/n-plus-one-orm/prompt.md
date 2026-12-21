---
runs: 1
max_turns: 6
tags: [trigger, database, python]
allowed_tools: [Read, Glob, Grep, Skill]
---

A Django view lists 500 orders and shows each order's customer name and item count. The page takes four seconds and the query log shows hundreds of queries. Fix it.
