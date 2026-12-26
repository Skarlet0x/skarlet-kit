---
name: a11y-contrast
description: 'Accessibility audit and fixes for UI, with contrast computed by script. Use for WCAG, a11y, contrast ratios, screen readers, keyboard navigation, or when adding icon-only buttons, inputs or color tokens.'
---

# Accessibility & Contrast

Compute contrast with the script; an eyeballed review once flagged a token at 5.01:1 and missed three real failures. Audit the call sites as well as the component: a primitive that accepts `aria-label` does not supply one.

## Contrast

```bash
node scripts/contrast.mjs "#767676" "#ffffff"              # a pair
node scripts/contrast.mjs "#767676" "#ffffff" --alpha 0.6  # opacity modifier
node scripts/contrast.mjs --file src/index.css             # list CSS variables, to check by pair
node scripts/contrast.mjs --selftest                       # if this fails, trust no ratio it prints
```

Thresholds: **4.5:1** body text; **3:1** large text (18.66px bold or 24px) and non-text UI; **7:1** for AAA if claimed. `--file` gives no verdict, since a ratio needs the pair that is actually rendered.

What fails most, and a token-level audit cannot see:
- **Opacity modifiers.** `text-muted-foreground/60` is in no CSS variable and lands near 2.5:1. Grep `/[0-9]0` suffixes on text utilities and compute each against its real background.
- **Non-text contrast.** Borders, input outlines, dividers and focus rings need 3:1. Faint input borders are the most commonly missed failure, and a page scan may not flag them.
- **Semantic colours used as text.** A `--destructive` red on a dark ground must meet 4.5:1.

## Names, roles, keyboard

- Fix shared components first: an error component used in 66 places without `role="alert"` and an id is 66 inaccessible forms.
- Every icon-only button has an accessible name. Grep `size="icon"`, `<IconButton`, a lone `<svg>` in a `<button>`; lightbox and toolbar icons are the usual misses.
- Images have descriptive `alt`, or `alt=""` when decorative; inputs have a `<label>` or `aria-label`; interactive elements are real `<button>` and `<a>`.
- Drag handles, crop frames and sliders need `role`, `tabIndex`, a label and a working `onKeyDown`.
- The primary flow works by keyboard alone, in logical order. Modals trap focus and restore it on close. `outline-none` only together with a visible `focus-visible:ring-*`.
- One sensible heading hierarchy; a unique `<title>` per route; `<html lang>` follows the locale.
- Errors are announced. Colour is never the only carrier of meaning (errors, status badges, chart series).
- `prefers-reduced-motion` is respected for non-essential animation.

## Charts

Data marks 3:1 against the ground, labels 4.5:1, a second cue per series, and a check in greyscale and colour-vision simulation, because thin lines and small points blur even in a safe palette. Detail: `design-preferences` → `references/charts.md`.

## Scan and report

Run axe or Lighthouse on every route. Automated tools catch about a third of real issues, so a clean scan starts the manual pass.

```
ACCESSIBILITY — <scope>
FAIL|WARN  <file:line>  <rule>  <measured ratio vs required, or why it matters>
PASS  <n> checks · <m> routes scanned
```
