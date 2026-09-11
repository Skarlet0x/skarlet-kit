---
name: design-preferences
description: Petra's personal design standards — palette, typography, motion, and component conventions to apply when building or restyling any UI. Use when creating or redesigning an interface, choosing colors or fonts, building components, or when the user asks for something to look good, on-brand, or consistent with their other projects.
---

# Design Preferences

> **This file is deliberately a skeleton.** It is the one skill in the kit that only Petra can write, because it encodes taste rather than practice. Fill the sections below and delete this note. Until then, treat the general guidance at the bottom as the default and ask before making a strong aesthetic call.

Precedence when these conflict with anything else: **the user's words in the moment → the project's existing design system → this file → general good practice.** Never override a project's established tokens with preferences from here; this fills gaps, it does not overwrite.

---

## Palette

<!-- Name 4-6 hex values with roles. Include both themes if you ship both. -->

| Role | Light | Dark | Notes |
|---|---|---|---|
| Ground | | | |
| Surface | | | |
| Ink | | | |
| Muted | | | |
| Accent | | | |
| Destructive | | | |

**Neutrals:** <!-- pure grey, or biased toward the accent? -->

**Accent rules:** <!-- where it is allowed to appear, and where it is not -->

## Typography

| Role | Family | Weights | Notes |
|---|---|---|---|
| Display | | | |
| Body | | | |
| Mono / data | | | |

**Type scale:** <!-- the ratio or the explicit steps -->

**Never use:** <!-- faces that read as generic to you -->

## Motion

<!-- Emil Kowalski's skills are installed and cover craft; record your preferences here. -->

- Default duration:
- Default easing:
- What should animate:
- What should never animate:

## Components

- Border radius:
- Shadow usage:
- Border vs fill for separation:
- Density (compact / comfortable):
- Icon set:
- Default UI library:

## Things I always want

<!-- e.g. dark mode by default; tabular figures in tables; no emoji as section markers -->

## Things I never want

<!-- e.g. gradient hero on white; centered everything; purple-to-blue; Inter as a "safe" pick -->

---

## Defaults until this file is filled

Apply these only where the project has no system of its own:

- **Match the treatment to the job.** A tool is scanned and operated; a document is read. Most pages need polish and hierarchy, not a flashy hero.
- **Ground choices in the subject.** Distinctive design comes from the subject's own world — its materials, vocabulary, and conventions — not from a template.
- **Spend boldness in one place** and keep everything around it quiet.
- **Design both themes as sets.** Define every token in the base scope first; never let a color exist only inside a dark-mode block.
- **Structure encodes meaning.** Numbered markers only for real sequences; dividers and labels only where they say something true.
- **Avoid the current AI-design defaults**: warm cream with a serif and terracotta accent; near-black with one acid-green pop; purple-to-blue gradient hero; Inter or Space Grotesk as the safe face; emoji section markers; everything centered; one radius and one shadow stamped on every block.
- **Accessibility is part of design, not a later pass.** Contrast computed rather than eyeballed — use the `a11y-contrast` skill and its script.
