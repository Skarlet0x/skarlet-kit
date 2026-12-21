---
runs: 1
max_turns: 6
tags: [trigger, concurrency, javascript]
allowed_tools: [Read, Glob, Grep, Skill]
---

Our Express handler reads a 40 MB JSON file with readFileSync on every request and the server stalls under load. Fix the handler.
