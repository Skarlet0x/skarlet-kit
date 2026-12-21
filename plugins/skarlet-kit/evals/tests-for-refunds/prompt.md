---
runs: 1
max_turns: 6
tags: [trigger, testing]
allowed_tools: [Read, Glob, Grep, Skill]
---

Add unit tests for the refund calculation in `billing/refunds.py`: partial refunds, refunds larger than the captured amount, and currency rounding.
