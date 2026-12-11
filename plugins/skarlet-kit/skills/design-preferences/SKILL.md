---
name: design-preferences
description: The house design blueprint — palette, typography, geometry, and motion that every app follows. Use when creating or restyling any UI, setting up a new project's theme, choosing colors or fonts, building components, designing charts, dashboards or data tables, or when the user asks for something to look right, on-brand, or consistent with their other work.
---

# Design Blueprint

A single visual system, extracted from the existing body of work and generalized so every future app inherits it. This is not a menu of options — it is the house style. Deviate deliberately and say why.

**The identity in one line:** monochrome, near-black, sharp-cornered, with letterspaced uppercase type doing the work that color usually does.

Precedence: **the user's words in the moment → an existing project's established tokens → this blueprint → general good practice.** Never overwrite a project's live design system with this; apply it to new work and to projects with no system of their own. A repo's `docs/DESIGN.md` supersedes the palette and chart colour below.

---

## Color — achromatic by default

This palette is for Skarlet Forge items; a repo's `docs/DESIGN.md` supersedes it. The palette is deliberately greyscale, and hue appears in exactly one place.

| Token | HSL | OKLCH | Role |
|---|---|---|---|
| `background` | `0 0% 3%` | `oklch(0.145 0 0)` | near-black ground |
| `foreground` | `0 0% 90%` | `oklch(0.94 0 0)` | body text |
| `primary` | `0 0% 100%` | `oklch(1 0 0)` | pure white — the emphasis color |
| `accent` | `0 0% 14%` | `oklch(0.26 0 0)` | a raised *surface*, not a hue |
| `muted-foreground` | `0 0% 50%` | `oklch(0.6 0 0)` | secondary text |
| `border` | see below | see below | separation |
| `ring` | `0 0% 100%` | `oklch(1 0 0)` | focus — white, always visible |
| `destructive` | `0 70% 45%` | `oklch(0.55 0.22 25)` | **the only chromatic color** |

Three rules follow, and they are the ones that matter:

**1. `accent` is a surface, not an accent color.** There is no brand hue to spend. Emphasis comes from **white**, from **weight**, from **space**, and from **scale** — never from introducing a color. If a design feels like it needs a color to create hierarchy, the hierarchy is weak and color would be hiding it.

**2. Red is reserved.** It means destructive or error, nowhere else. A red used decoratively destroys the one signal the palette has.

**3. Separation is lightness, so lightness must be sufficient.** This is the structural consequence of going achromatic, and it is where this system fails if you are careless. In a palette with hue, a border reads as separate even at low contrast because it differs in *color*. Here it differs only in lightness, so a border at `0 0% 16%` on `0 0% 3%` measures **1.38:1** against a 3:1 requirement — the field boundary is invisible to a low-vision user.

> **Borders need roughly `0 0% 28%` or lighter on a 3% ground to clear 3:1.** Compute it, never estimate it — use the `a11y-contrast` skill and its script.

The same trap applies to opacity modifiers: `text-muted-foreground/60` lands near **2.47:1** and is invisible to any token-level audit because it never appears in the CSS variables. Avoid opacity on text entirely; pick a lighter token instead.

## Typography — the real signature

Two faces, and a strong convention about how they are set.

| Role | Face | Notes |
|---|---|---|
| Display | **Audrey** | self-hosted `woff`, cache-busted; headings, titles, brand moments |
| Body / UI | **Inter** | weights **100–500 only** |

**Inter never goes above 500.** No 600, no 700. Emphasis is carried by size, case, letter-spacing and color — not by bold. A bold weight in this system reads as a foreign element, and loading one is the fastest way to make a screen look like it belongs to a different product.

**Uppercase with wide tracking is the house voice.** It is the dominant treatment across the body of work, and it is what makes the system recognizable:

- Labels, buttons, nav, section headers, badges, table headers: **uppercase**.
- Uppercase always carries tracking. Never set uppercase at normal tracking — it reads cramped and unconsidered.
  - `tracking-widest` for small labels and eyebrows — the workhorse
  - `tracking-wider` / `tracking-wide` for mid-size uppercase
  - `tracking-tight` for large display type only, where the default is too loose
- **Body copy stays sentence case.** Uppercase is for chrome and structure, never for paragraphs — it destroys readability past a few words.

Keep running text near 65 characters. Set a type scale and stay on it.

## Geometry — sharp

**`--radius: 0px`.** Everywhere. Buttons, cards, inputs, modals, images.

This is the most visible single decision in the system and the easiest to break by accident — a stray `rounded-lg` from a pasted component or a UI library default will look wrong immediately. When adding any library component, the first thing to check is its radius.

Separation comes from **borders and spacing**, not from rounding or shadow. Use shadow sparingly and only to lift something genuinely floating (a modal, a popover); a shadow stamped on every card flattens the hierarchy it was meant to create.

## Motion — restrained

- **Duration 200ms** for UI state (open, close, expand). **500ms** for entrances.
- **`ease-out`.** Things arrive quickly and settle. No bounce, no spring, no elastic — they read as playful, and this system is not.
- Animate `opacity` and `transform` only. Anything that triggers layout will judder.
- Motion clarifies a state change or it does not exist. Decorative animation is off-brand here.
- Respect `prefers-reduced-motion` for everything non-essential.

The `animate` and `review-animations` skills cover craft; these are the constraints they work inside.

## Components

For mobile apps (React + Capacitor), read `references/mobile-app-shell.md`. Every mobile app inherits the same shell — `MobileLayout`, `BottomNav`, `CollapsibleCard`, `WheelPicker`, `OnboardingCarousel` — with a fixed icon vocabulary, `strokeWidth={1.5}` throughout, and a defined overlay order (`Popover` → `Select` → `Sheet` → `Dialog`, with `DropdownMenu` deliberately unused). A new mobile app copies that shell rather than designing one.

For any screen that draws data (charts, dashboards, tables), read `references/charts.md`, `references/dashboards-and-tables.md` and `references/playbooks-charts.md`. Chart integrity applies to personal tools too; chart colour comes from the repo's `docs/DESIGN.md` Data visualisation section (palette, series order, number formats), and on Forge items stays achromatic.

UI tables: no vertical or row rules, text left-aligned, numbers right-aligned with equal decimals, header alignment matching its column.

General component rules:

- Base on shadcn/ui primitives with Radix underneath — accessible behavior is inherited rather than rebuilt.
- Icon-only controls carry an accessible name, because the primitive does not supply one. It is the most-repeated defect in the category; the primitive accepts `aria-label`.
- Focus ring is white and always visible. `outline-none` is acceptable only when paired with a visible `focus-visible:ring`.
- Density: comfortable, not cramped. The uppercase-and-tracking treatment needs air to read.
- `font-variant-numeric: tabular-nums` anywhere digits align in columns.

## Never

- On Skarlet Forge items: a brand hue, a gradient, or a second chromatic color. If a design needs one, the hierarchy is the problem. Other repos follow their own `docs/DESIGN.md`.
- Bold Inter (600+).
- Rounded corners.
- Uppercase body copy.
- Opacity modifiers on text.
- Emoji as section markers.
- Bounce or spring easing.

## Applying this to a new project

1. Copy the token table into the theme file (Forge items; elsewhere use the repo's `docs/DESIGN.md`) in whichever format the stack uses — both HSL triplets and OKLCH are given above and are equivalent.
2. Set `--radius: 0px`.
3. Load Inter at `100;200;300;400;500`. Self-host Audrey with a cache-busting query.
4. Raise `border` to clear 3:1 before writing a single component: default-theme values fail, and retrofitting touches every surface.
5. If the project draws data, add a Data visualisation section (chart palette, series order, number formats) to its `docs/DESIGN.md`.
6. Run the contrast script over the finished token set, including every opacity-modified pair, before the first review.

## A note on scope

This blueprint describes client-facing and public work. Personal tooling and throwaway utilities are not held to it — apply structural and accessibility standards there, and skip the aesthetic layer. When a project is exempt, say so in that project's own `CLAUDE.md`; this file stays general.
