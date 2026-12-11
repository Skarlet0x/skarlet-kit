---
name: a11y-contrast
description: Accessibility audit for UI, with contrast measured arithmetically rather than estimated. Use when auditing or fixing accessibility, checking WCAG compliance or contrast ratios, reviewing colors and design tokens for legibility, adding icon-only buttons or form inputs, or when the user mentions a11y, axe, Lighthouse accessibility, screen readers, or keyboard navigation.
---

# Accessibility & Contrast

Two findings from real audits shape this whole skill:

1. **An eyeballed contrast review got it backwards** — it flagged a token that actually measured 5.01:1 (a comfortable pass) and missed three real failures entirely. Contrast is arithmetic. Do the arithmetic.
2. **The primitive passes; the call site fails.** A design-system button implements focus rings correctly and accepts `aria-label` — it just doesn't supply one. Auditing the component tells you the ceiling, not the reality.

## Contrast — compute it

Use `scripts/contrast.mjs`. It self-validates before reporting anything: white on black must return exactly 21:1 and `#767676` on white ~4.54:1. If those two fail, every other number it prints is wrong, so fix the conversion before trusting output.

```bash
node scripts/contrast.mjs "#767676" "#ffffff"          # a pair
node scripts/contrast.mjs --selftest                    # validate the converter
node scripts/contrast.mjs --file src/index.css          # list the CSS variables, to check by pair
```

Thresholds: **4.5:1** body text · **3:1** large text (18.66px bold or 24px) and all non-text UI · **7:1** for AAA if you claim it.

`--file` lists; it does not pass or fail. Nothing can, automatically: a ratio needs a *pair*, and no scan of a stylesheet knows which foreground is rendered on which background. That is why this stays a skill and is not enforced by a hook the way commit-time secrets are — there is no verdict to compute without knowing the call site.

### The two things that actually fail

Neither is visible in a token-level audit, so both need per-call-site work:

- **Opacity modifiers.** `text-muted-foreground/60` does not exist in your CSS variables — a scan of `:root` cannot see it — and it composites to roughly 2.5:1, well under half the requirement. Grep for `/[0-9]0` opacity suffixes on text utilities and compute each against its real background.
- **Non-text contrast.** Borders, input outlines, dividers and focus rings need 3:1. Barely-visible input borders are the single most commonly missed failure in this entire category: a form whose field boundaries sit at 1.45:1 has no visible inputs for a low-vision user, and a page scan may not flag it.

Also check semantic colors used *as text* — a `--destructive` red on a dark ground is text, and 3.64:1 fails the 4.5:1 bar it must meet.

## Names and roles

- Every icon-only button needs an accessible name. Grep the call sites: `size="icon"`, `<IconButton`, a lone `<svg>` inside a `<button>`. Lightbox close/next/previous and toolbar icons are the usual misses.
- Every image has descriptive `alt`, or `alt=""` when decorative. The primitive cannot write it for you.
- Every input has an associated `<label>` or `aria-label`.
- Interactive elements are real `<button>` and `<a>`, never `<div onClick>`.
- Custom widgets — drag handles, crop frames, sliders — need `role`, `tabIndex`, a label, and a real `onKeyDown`. A mouse-only drag is unusable without a pointer.

### Fix shared components first
An error component used in 66 places that lacks `role="alert"` and an id is 66 inaccessible forms. Fixing the component fixes all of them — this is the highest-leverage move in the category, so look for it before starting a call-site sweep.

## Keyboard and focus

- Full primary flow operable by keyboard alone; tab order logical; no traps.
- Modals trap focus deliberately and restore it on close.
- Focus indicators visible. `outline-none` is acceptable only when paired with `focus-visible:ring-*` or equivalent; bare removal is a failure.

## Structure and motion

- Sensible heading hierarchy; unique descriptive `<title>` per route.
- `<html lang>` matches the content and switches with locale on multilingual sites.
- Errors announced, not just colored red. Color is never the only carrier of meaning — error states, chart series, status badges.
- `prefers-reduced-motion` respected for non-essential animation.

## Charts

- Check charts in greyscale and under colour-vision-deficiency simulation; a colour-vision-safe palette alone is not enough, since thin lines and small points still blur together (Wilke ch19).
- Data marks need 3:1 against the ground and labels 4.5:1 *(derived)*; use dark shades for text and lines, light shades for fills.
- Give series a second cue (direct label, marker shape) so colour is never the only key. Detail in `design-preferences` → `references/charts.md`.

## Automated scan

Run axe or Lighthouse per route, because a landing-page scan misses the rest. Spot-checking two components and finding them clean is not an accessibility pass. Automated tools catch perhaps a third of real issues, so treat a clean scan as the start of the manual pass rather than the end of the work.

## Report format

```
ACCESSIBILITY — <scope>

FAIL  <file:line>  <rule>  <measured value vs required>
WARN  <file:line>  <rule>  <why it matters>
PASS  <n> checks · <m> routes scanned
```

Every contrast finding carries its computed ratio and the required threshold. A finding without a number is an opinion.
