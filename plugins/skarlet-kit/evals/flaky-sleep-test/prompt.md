---
runs: 1
max_turns: 6
tags: [trigger, testing]
allowed_tools: [Read, Glob, Grep, Skill]
---

One of our end-to-end tests fails about one run in ten. It clicks Save, waits with `sleep(2)`, then checks the toast. Make it reliable.
