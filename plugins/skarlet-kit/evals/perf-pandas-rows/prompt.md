---
runs: 1
max_turns: 6
tags: [trigger, performance, python]
allowed_tools: [Read, Glob, Grep, Skill]
---

Our report script loops over a pandas DataFrame with `iterrows()` to compute a discounted price per row, and it is the slowest step of the job. Rewrite it so it scales to a few million rows.
