---
name: design-preferences
description: 'The house design blueprint: palette, typography, geometry and motion for every app. Use when creating or restyling UI, choosing colors or fonts, or designing components, charts, dashboards or tables.'
---

# Design Blueprint

The house style, inherited by every app: monochrome, near-black, sharp-cornered, with letterspaced uppercase type doing the work colour usually does. Deviate deliberately and say why.

Precedence: **the user's words in the moment → the project's established tokens → this blueprint → general good practice.** Never overwrite a project's live design system with this. The palette is for Skarlet Forge items; a repo's `docs/DESIGN.md` supersedes palette and chart colour. Personal tooling and throwaway utilities skip the aesthetic layer but keep structure and accessibility; note the exemption in that project's `CLAUDE.md`.

| Working on | Read |
|---|---|
| Mobile app (React + Capacitor): copy this shell rather than design one | `references/mobile-app-shell.md` |
| Any chart, personal tools included | `references/charts.md` |
| Dashboards and data tables | `references/dashboards-and-tables.md` |
| Step-by-step chart, dashboard and table recipes | `references/playbooks-charts.md` |

## Color: achromatic

| Token | HSL | OKLCH | Role |
|---|---|---|---|
| `background` | `0 0% 3%` | `oklch(0.145 0 0)` | near-black ground |
| `foreground` | `0 0% 90%` | `oklch(0.94 0 0)` | body text |
| `primary` | `0 0% 100%` | `oklch(1 0 0)` | pure white, the emphasis color |
| `accent` | `0 0% 14%` | `oklch(0.26 0 0)` | a raised surface, not a hue |
| `muted-foreground` | `0 0% 50%` | `oklch(0.6 0 0)` | secondary text |
| `border` | see below | see below | separation |
| `ring` | `0 0% 100%` | `oklch(1 0 0)` | focus, always visible |
| `destructive` | `0 70% 45%` | `oklch(0.55 0.22 25)` | the only chromatic color |

- No brand hue, gradient or second chromatic color. Emphasis comes from white, weight, space and scale; a design that seems to need a color has a weak hierarchy.
- Red means destructive or error, nowhere else.
- Borders differ from the ground only in lightness, so they need about `0 0% 37%` or lighter on the 3% ground to clear 3:1; a border at 16% measures 1.38:1 and is invisible to a low-vision user. Compute it with the `a11y-contrast` script.
- No opacity modifiers on text: `text-muted-foreground/60` lands near 2.47:1 and no token audit sees it. Pick a lighter token.

## Typography

- Display: **Audrey**, self-hosted `woff` with a cache-busting query, for headings, titles and brand moments. Body and UI: **Inter**, weights 100–500 only. Never load 600+; emphasis is size, case, tracking and lightness.
- Labels, buttons, nav, section headers, badges and table headers are uppercase, always with tracking: `tracking-widest` for small labels, `tracking-wider`/`tracking-wide` for mid-size, `tracking-tight` for large display type only.
- Body copy stays sentence case, near 65 characters a line, on one type scale.
- `font-variant-numeric: tabular-nums` wherever digits align in columns.

## Geometry

`--radius: 0px` everywhere: buttons, cards, inputs, modals, images. Check the radius first when adding any library component, since a stray `rounded-lg` arrives with pasted code. Separate with borders and spacing; shadow only lifts something floating (modal, popover). Density is comfortable, because tracked uppercase needs air.

## Motion

200ms for UI state, 500ms for entrances, `ease-out`, no bounce, spring or elastic. Animate `opacity` and `transform` only. Motion clarifies a state change or is left out; respect `prefers-reduced-motion`.

## Components

- shadcn/ui on Radix primitives, so accessible behavior is inherited. Icon-only controls still need an `aria-label` at the call site.
- `outline-none` only with a visible white `focus-visible:ring`.
- UI tables: no vertical or row rules, text left-aligned, numbers right-aligned with equal decimals, headers aligned like their column.
- Icons `strokeWidth={1.5}`. Overlays in order `Popover` → `Select` → `Sheet` → `Dialog`; `DropdownMenu` is not used.
- No emoji as section markers.

## New project

1. Copy the token table into the theme file (Forge items; elsewhere `docs/DESIGN.md`), HSL or OKLCH to match the stack.
2. Raise `border` to clear 3:1 before writing a component: default themes fail, and retrofitting touches every surface.
3. Set `--radius: 0px`; load Inter `100;200;300;400;500` and Audrey.
4. If the project draws data, add a Data visualisation section (chart palette, series order, number formats) to `docs/DESIGN.md`.
5. Run the contrast script over every rendered token pair before the first review.
