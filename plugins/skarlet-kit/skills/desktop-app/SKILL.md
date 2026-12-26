---
name: desktop-app
description: 'Native desktop apps (Qt/PySide, Tkinter, WinForms). Use for windows, dialogs, menus, file open/save, document formats, saved settings, frozen builds, or a UI that hangs during long work.'
---

# Desktop Applications

There is no server to look at when something breaks, unsaved work lives only in your process, and a frozen window looks like a crash.

| Working on | Read |
|---|---|
| Hosting, update feed, code signing, per-stack updaters, updates that cannot strand a user | `references/distribution.md` |
| Qt/PySide: object ownership (vanishing dialogs), signals, threading, model/view, headless tests | `references/qt-patterns.md` |
| Packaging and release gate | `ship-gate` → `references/domains/desktop-native.md` |
| Language-level rules | `native-code-standards` |

## Never block the UI thread

- Anything that can exceed ~100ms runs on a worker: parsing, export, network, PDF and image generation. No `sleep` or busy-wait on the UI thread.
- The worker reports progress (naming the stage, not only a percentage) and accepts cancellation that really stops the work and leaves consistent state.
- Only the UI thread touches widgets; cross-thread access is a rare, unreproducible crash. Use signals/slots or an event-loop callback.
- Throttle progress updates; one signal per row spends more time repainting than working.
- Never drop queued work on cancel or quit without asking.

## Separate the domain from the GUI

```
core/     domain logic, no toolkit imports
io/       parsers, writers, persistence
ui/       windows, dialogs, widgets; thin
```

A dialog collects input and returns it; the work happens in `core`, which raises typed errors that the UI turns into messages. Grep `core` for toolkit imports: that is the first sign of erosion. A CLI or batch mode then comes nearly free and tests the pipeline without a screen.

## Document lifecycle

- Track dirty state: the title bar shows it, and closing with unsaved changes prompts.
- Save atomically: temporary file in the same directory, fsync, rename over the original. Open-and-overwrite leaves a truncated file after a crash.
- Autosave to a separate recovery file, offer it after an unclean exit, delete it on clean close.
- Keep the project file distinct from one-way exports. Offer save-as and recent files.

### Version the file format from day one

- Write a schema version field in version 1. On load read it first and branch; refuse a newer version with a clear message.
- Add optional fields rather than change existing ones, and preserve unknown fields on round trip so an older build does not strip newer data.
- Keep a fixture file per released version and assert each still opens.

## Undo

- Edits are commands that apply and reverse themselves, on one stack (`QUndoStack` or equivalent). Every user-visible mutation goes through it: one that does not makes undo produce a state that never existed.
- Merge repeated commands (typing, dragging). Name commands ("Undo Delete Section"). The stack's clean marker is the dirty state.
- Prefer undo to a confirmation dialog, which people click through; keep dialogs for the irreversible.

## Platform integration

- Platform-convention shortcuts (Ctrl/Cmd+S, O, Z, W; Escape closes a dialog), menus with unavailable items disabled rather than hidden, native file dialogs, drag and drop to open files.
- Persist window geometry but validate it on restore: a window on a disconnected monitor is invisible and looks like a failed start.
- Enable DPI awareness, ship vector or multi-resolution icons, and test by dragging between displays of different scale.
- Write to per-user application-data directories, never beside the executable; that fails only on a real install.
- Respect the OS dark/light preference if you theme.

## Errors and diagnostics

- A rotating local log file in app data, with a "show log" menu item; app version, OS and locale logged at startup.
- A global exception handler shows a dialog and logs, so the window does not just vanish. The dialog says what failed and what to do; the trace goes in the log.
- Crash reporting, with symbols kept for each shipped build.

## Testing

- Test `core` and `io` exhaustively: save/load round trips, golden files for exports. Smoke-test the GUI: it launches, the main window appears, the primary flow completes.
- Test the frozen build, not only the source tree: dynamic imports, resource paths and data files break only when frozen.
- Frozen Python only: `multiprocessing` without `freeze_support()` keeps reopening the app, and a windowed app has no `sys.stdout`, so a stray `print` or console log handler raises (`concurrency` → `references/per-language.md`).

## Builds

- Commit a real dependency manifest with the runtime version pinned; a packaging spec file is a build recipe, not a dependency declaration. Prove it by building on a clean machine or container.
- Exclude unused toolkit modules: they cost download size and antivirus scan time on first launch.
- Prefer a one-folder build over a single file unless single-file is required: it starts faster and shows what shipped.

## Review output

Order: anything that can lose user work, then UI-thread blocking with the operation named, then domain/GUI boundary violations, then platform gaps.
