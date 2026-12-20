---
name: desktop-app
description: Architecture and UX for native desktop applications — Qt/PySide, Tkinter, WinForms, or any GUI toolkit. Use when building or reviewing a desktop app, adding a window dialog or menu, handling file open/save or a document format, running long work without freezing the UI, persisting settings, or when the user mentions PySide, PyQt, Qt, a frozen build, or an app that hangs or loses work.
---

# Desktop Applications

Packaging, signing and distribution are in `ship-gate` (`references/domains/desktop-native.md`); language-level rules are in `native-code-standards`. This is the application itself.

Shipping it to machines you do not control? `references/distribution.md` covers hosting artifacts, the update feed, code signing (both the 2023 hardware-key rule and the 2024 change that makes EV certificates largely pointless), per-stack updaters, and the rules an updater must follow so a failed update never leaves someone without a working app.

Using Qt or PySide? `references/qt-patterns.md` carries the toolkit mechanics behind these rules — object ownership (the PySide parent/refcount collision that makes dialogs vanish), signals and slots, the two correct threading patterns, model/view, and headless testing.

Desktop apps fail differently from web apps in three ways worth holding onto: **there is no server to look at when something breaks**, **the user's unsaved work lives only in your process**, and **a frozen window is indistinguishable from a crash**.

## Never block the UI thread

The defining desktop failure. A web app that stalls shows a spinner; a desktop app that stalls stops repainting, greys out, and the operating system offers to kill it. Users do kill it, and they lose their work.

- **Any operation that can exceed ~100ms goes on a worker thread.** File parsing, export, network calls, PDF and image generation, large computations — all of it.
- The worker reports **progress** and accepts **cancellation**. A determinate progress bar beats a spinner; a cancel button beats both.
- **Only the UI thread touches widgets.** Cross-thread widget access is undefined behaviour in most toolkits and manifests as a rare, unreproducible crash. Communicate with the toolkit's own mechanism — signals/slots in Qt, an event-loop callback elsewhere.
- Never `sleep` or busy-wait on the UI thread, including in a "just for a moment" workaround.
- Batch UI updates. Emitting a progress signal per row of a large job spends more time repainting than working; throttle to a readable rate.

## Separate the domain from the GUI

The single structural decision that determines whether the app stays testable, because GUI code is expensive to test and domain code is cheap.

```
core/     domain logic — no toolkit imports, ever
io/       parsers, writers, persistence
ui/       windows, dialogs, widgets — thin
```

- **No business logic in a dialog.** A dialog collects input and returns it; the work happens in `core`. Logic that lives in a widget can only be tested by driving the widget.
- `core` must not import the GUI toolkit. Grep for it — that import is the first sign the boundary is eroding.
- The UI layer translates domain errors into messages; the domain raises typed errors and knows nothing about presentation.
- This also makes a CLI or a batch mode nearly free, which is how you test the pipeline end to end without a screen.

## Document lifecycle

For any app where the user opens, edits and saves something, these are the requirements — and the ones most often missing:

- **Track dirty state honestly.** The title bar shows it, and closing with unsaved changes prompts. Nothing loses a user's trust faster than silently discarding an afternoon.
- **Save atomically**: write to a temporary file in the same directory, fsync, then rename over the original. A crash mid-save must never leave a truncated file where a working document used to be — and a plain "open and overwrite" does exactly that.
- **Autosave to a recovery file**, separate from the document, and offer recovery on next launch after an unclean exit. Delete it on clean close.
- Recent-files list, and re-open the last session where it makes sense.
- Save-as, and a clear distinction between the working format and an export. An export is a one-way artifact; the project file is the thing you can continue from.

### Version the file format from day one

A document format is a permanent API. Once a user has saved a file, you are responsible for opening it forever.

- **Write a schema version field in version 1**, before you think you need it. Retrofitting one means guessing at what unversioned files contain.
- On load, read the version first and branch. Refuse a newer version with a clear message rather than misparsing it.
- Prefer adding optional fields over changing existing ones. Preserve unknown fields on round-trip where the format allows, so an older build does not silently strip data written by a newer one.
- Keep a fixture file per released version in the test suite, and assert each still opens. This is the only way to know you have not broken it.

## Undo, and why it beats confirmation

For anything document-shaped, undo is not a feature — it is the error-handling strategy. A user who can undo does not need to be careful, and does not need a dialog asking whether they meant it.

- **Implement edits as commands**, each knowing how to apply and how to reverse itself. Push onto an undo stack; redo is popping the other way. Most toolkits ship one (`QUndoStack`, `QUndoCommand`).
- **Every user-visible mutation goes through the stack.** One that does not silently corrupts history — undo past it produces a state that never existed, which is worse than no undo at all.
- Merge trivially repeated commands (typing, dragging) so one undo does not rewind one character.
- The stack's clean marker is your dirty state — that is exactly what it is for.
- **Prefer undo to a confirmation dialog.** Confirmations are clicked through reflexively and do not prevent the mistake; undo actually reverses it. Reserve dialogs for the genuinely irreversible.
- Name commands ("Undo Delete Section") so the menu says what will happen.

## Platform integration

What separates an app that feels native from one that feels ported:

- **Keyboard shortcuts** for every common action, using platform conventions. Desktop users expect Ctrl/Cmd+S, +O, +Z, +W, and expect Escape to close a dialog.
- **Menus** that mirror the available actions, with items disabled rather than hidden when unavailable.
- Native file dialogs, never a hand-rolled file browser.
- **Drag and drop onto the window** to open a file, if opening files is the point of the app.
- **Persist window geometry and state** — but validate it on restore. A window restored onto a monitor that is no longer connected is invisible, and the app looks like it failed to start.
- **High-DPI and mixed-DPI multi-monitor**: enable the toolkit's DPI awareness, ship vector or multi-resolution icons, and test by dragging the window between displays.
- Respect the OS dark/light preference if you theme at all.
- Write to the proper per-user application-data directories, never beside the executable — a program-files directory is not writable, and that failure only appears on a real install.

## Errors and diagnostics

There are no server logs. If you did not write it to a file on the user's machine, the information is gone.

- **A rotating local log file** in the app-data directory, with a way for the user to find it — a "show log" menu item saves hours of back-and-forth.
- A global exception handler so an unhandled error shows a dialog and is logged, rather than the window vanishing.
- Crash reporting with symbols retained for the shipped build.
- User-facing errors say what failed and what to do; the stack trace goes in the log, not the dialog.
- Log the app version, OS and locale at startup — you will need all three on the first support request.

## Long-running and background work

- Make the app usable while work runs where you can, and clearly modal where you cannot.
- Long jobs report which stage they are in, not just a percentage. "Parsing geometry" tells the user the app is alive.
- Support cancellation that actually stops the work, and leaves state consistent.
- Never lose queued work on cancel or quit without asking.

## Testing

GUI tests are slow and brittle; structure the app so you barely need them.

- **Test `core` and `io` exhaustively** — they are plain functions over plain data.
- Round-trip tests for the document format: save, load, assert equality.
- Golden-file tests for exports, comparing against a checked-in reference.
- Smoke-test the GUI only: it launches, the main window appears, the primary flow completes.
- **Test the frozen build, not only the source tree.** Frozen builds break on dynamic imports, resource paths and missing data files — every time, and only when frozen. See `ship-gate`.
- Two more failures appear only in the frozen Python build: an app that uses `multiprocessing` without `freeze_support()` keeps opening itself, and a windowed app has no `sys.stdout`, so a stray `print` or console log handler raises (`concurrency` → `references/per-language.md`).

## Dependencies and reproducibility

Desktop builds are shipped artifacts, so an undeclared dependency is a build that cannot be reproduced.

- **A real dependency manifest** (`pyproject.toml` or a hashed requirements file), committed. A packaging spec file is a build recipe, not a dependency declaration — if the only record of what the app needs is a frozen environment on one machine, the build is not reproducible.
- Pin the interpreter/runtime version.
- Build on a clean machine or in a container to prove it.
- Exclude what you do not use from the bundle — toolkit frameworks ship far more than an app needs, and the excess costs download size, disk, and antivirus scan time on first launch.
- Prefer a one-folder build over a single file unless single-file distribution is a requirement: it starts faster, and it lets you see what actually shipped when something is missing on a clean machine.

## Review output

Report in this order: anything that can **lose user work** (non-atomic saves, missing dirty-state guard, no recovery), then UI-thread blocking with the operation named, then boundary violations between domain and GUI, then platform-integration gaps.
