---
runs: 1
max_turns: 6
tags: [trigger, review]
allowed_tools: [Read, Glob, Grep, Skill]
---

Review this payment code before I merge it: every call to the payment provider is wrapped in `try: ... except Exception: return None`.
