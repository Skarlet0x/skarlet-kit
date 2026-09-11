# Mobile App Shell — component blueprint

The concrete structure every mobile app (React + Capacitor) inherits. These are not suggestions; they are the shared components. A new app starts by copying this shell, not by designing one.

Tokens, typography and motion come from the main blueprint. This file covers structure.

---

## `MobileLayout` — the frame

Every screen renders inside it. Three slots plus a nav toggle:

```tsx
<MobileLayout header={...} footer={...} hideNav={false}>
  {children}
</MobileLayout>
```

| Slot | Behavior |
|---|---|
| `header` | Fixed above the scroll area. Never scrolls. `px-6 pt-3`. |
| `children` | The only scrollable region. |
| `footer` | Pinned above the nav, **outside** the scroll area — for a primary action button. |
| `hideNav` | Hides the nav and lets content fill the space (full-screen timer, game, media). |

Container:

```
relative h-app-screen w-full
max-w-[412px] sm:max-w-[480px] md:max-w-2xl lg:max-w-3xl mx-auto
flex flex-col overflow-hidden bg-background safe-x
```

Rules that matter:

- **`max-w-[412px]` base.** The app stays phone-width on a tablet or desktop rather than stretching. Stepped breakpoints widen it deliberately.
- **`h-app-screen`, not `h-screen`.** `100vh` is wrong on mobile browsers and inside a WebView — the toolbar makes it lie.
- **Safe areas are utilities**: `safe-x`, `safe-top`, `safe-bottom`, and `var(--bottom-safe)`. Never hardcode notch padding.
- `main` gets `flex-1 min-h-0 overflow-y-auto overscroll-y-contain` — `min-h-0` is what actually makes the flex child scroll, and `overscroll-y-contain` stops the pull-to-refresh bounce leaking to the WebView.
- A spacer `div` of `h-[calc(4rem+var(--bottom-safe))]` reserves nav height. Content is never merely padded to clear the nav — padding can scroll out of view, a spacer cannot.
- **Nav hides when the keyboard is up**, via a `useKeyboardVisible` hook. On Android the keyboard otherwise pushes the nav into the middle of the screen.

## `BottomNav` — primary navigation

Five tabs maximum. Icons only, no labels.

```
absolute bottom-0 left-0 right-0 safe-bottom
bg-background/90 backdrop-blur-sm border-t border-border
transition-transform duration-200 ease-out
```

- Bar `h-16`; each tab a `w-14 h-14` button.
- Icons at **`size={22} strokeWidth={1.5}`**.
- **Active state is a 1px rule above the tab**, not a filled pill or a colored background:
  ```
  absolute -top-px left-2 right-2 h-px bg-foreground
  ```
  Active icon `text-foreground`; inactive `text-muted-foreground`. Consistent with the achromatic system — state reads through lightness, never hue.
- Hidden state slides down: `translate-y-full pointer-events-none`, plus `aria-hidden` and `tabIndex={-1}` so it leaves the a11y tree and the tab order together.
- Press feedback `active:scale-95 active:transition-none`.
- Every tab carries an `aria-label` from the translation key — icon-only controls always have an accessible name.
- **Tab navigation uses `navigate(path, { replace: true })`** so repeated tab taps do not pile up back-button stops. Tapping the current tab is a no-op; tapping a section tab from one of its sub-routes pops to that section's root. Getting this wrong makes the Android back button feel broken, which is the most common complaint about hybrid apps.

## `CollapsibleCard` — the standard content container

The default way to group anything on a screen.

```
border border-border bg-card          ← no radius, no shadow
```

Header button:
```
w-full flex items-center justify-between px-4 py-3
hover:bg-accent/50 transition-colors duration-150
```

- Leading icon `size={14} strokeWidth={1.5} text-muted-foreground`.
- Title `text-xs font-display uppercase tracking-wider text-foreground`.
- Trailing `ChevronDown` `size={14}`, rotating `180deg` over `duration-200` when open.
- Body `px-4 pb-4 flex flex-col gap-px` — **`gap-px`** produces hairline separation between rows rather than gaps, so a stack of rows reads as one object.

## Icons — lucide-react

**`strokeWidth={1.5}` everywhere.** The default 2 is too heavy for this system and is the fastest way to make a screen look off.

| Context | Size |
|---|---|
| Bottom nav | `22` |
| Card headers, inline, row affordances | `14` |
| Buttons | match the text size |

Shared vocabulary — use these before reaching for alternatives, so the same concept never has two icons across apps:

| Meaning | Icon |
|---|---|
| Close / dismiss | `X` |
| Navigate into a row | `ChevronRight` |
| Expand / collapse | `ChevronDown` |
| Back | `ArrowLeft` |
| Confirm / selected | `Check` |
| Add | `Plus` |
| Delete | `Trash2` |
| Edit | `Pencil` |
| Loading | `Loader2` (spinning) |
| Help | `Info` |
| Start | `Play` |
| Settings | `Settings` |
| Profile | `User` |
| Home | `Home` |
| Progress / trend | `TrendingUp` |

## Overlays — pick by size, not by habit

The house order, from lightest to heaviest. Use the lightest that fits.

| Component | Use for | Note |
|---|---|---|
| `Popover` | contextual choice anchored to a control | **the default** — most-used overlay |
| `Select` | choosing one value from a list | most-used input overlay |
| `Sheet` | multi-field input from the bottom edge | thumb-reachable on a phone |
| `Dialog` | a decision that must interrupt | use sparingly |

**`DropdownMenu` is not used** — `Popover` or `Select` covers it, and mixing both creates two visual languages for the same action. `AlertDialog` and `Drawer` are likewise absent: a destructive confirmation is a `Dialog`, and a bottom panel is a `Sheet`.

All of them inherit Radix focus trapping and restore. Do not rebuild that.

## Pickers

- **`WheelPicker`** for bounded numeric input (durations, weights, counts). Better than a keyboard on a phone and keeps the numeric keypad off the screen.
- **`NumberStepper`** for small adjustments around a current value.
- **`Calendar`** for dates, in a `Popover`.
- Never a raw `<input type="number">` for a bounded range — it opens a keyboard, obscures the layout, and permits nonsense values.

## Onboarding

`OnboardingCarousel` — a swipeable first-run sequence, skippable, shown once and recorded. Never a blocking wall of text.

## Building a new mobile app

1. Copy `MobileLayout`, `BottomNav`, `CollapsibleCard`, `WheelPicker`, `OnboardingCarousel`.
2. Define at most five tabs, icons from the table above.
3. Every screen renders inside `MobileLayout`; primary actions go in the `footer` slot.
4. Group content in `CollapsibleCard`.
5. Check the safe-area utilities and `h-app-screen` exist in the theme before building anything.

When a genuinely new pattern is needed, add it here first so the next app inherits it rather than reinventing it.
