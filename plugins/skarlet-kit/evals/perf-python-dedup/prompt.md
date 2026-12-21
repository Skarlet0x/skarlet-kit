---
runs: 1
max_turns: 6
tags: [trigger, performance, python]
allowed_tools: [Read, Glob, Grep, Skill]
---

In this project, `orders.py` has a function that drops duplicate orders by checking `if order.id in seen` where `seen` is a list. It takes minutes on our 200,000-row nightly export. Make it fast.
