# Qt / PySide patterns

Toolkit-specific mechanics behind the general rules in the skill. Applies to PySide6 and PyQt6; C++ Qt differs only where noted.

## Object ownership — the trap in PySide

Qt has its own ownership model, and in Python it collides with reference counting. This produces the two most confusing bugs in a PySide app.

- **A `QObject` with a parent is deleted by its parent.** Setting a parent transfers ownership to C++.
- **A widget with no parent and no Python reference is garbage collected immediately.** A dialog created in a function and not stored in an attribute vanishes before it is shown — the symptom is "the window flashes and disappears", and it is not a race.
- **Keep a Python reference to anything you create without a parent.** Assign it to `self`.
- The mirror failure: holding a Python reference to an object C++ has already deleted gives `RuntimeError: Internal C++ object already deleted`. It usually means you kept a reference to a child whose parent died.
- Adding a widget to a layout reparents it. Do not also keep manual ownership assumptions about it.
- `deleteLater()` rather than `del` for objects involved in the event loop; deleting during signal dispatch corrupts it.

## Signals and slots

- Use the new-style syntax: `button.clicked.connect(self.on_click)`. Never the string-based form — it fails at runtime rather than at import.
- **Signals are the thread-safe way to talk to the UI.** A queued connection marshals the call onto the receiving object's thread; that is the mechanism, not a convenience.
- Define custom signals on the class, typed: `progress = Signal(int)`. Typed signals catch mistakes at connect time.
- **Beware binding a lambda that captures `self`** in a long-lived connection — it keeps the object alive. Prefer a bound method.
- Disconnect when the lifetime of sender and receiver differ, or use a parent relationship so Qt disconnects for you.
- Do not emit a signal from a slot connected to that same signal. Qt will happily recurse.
- `blockSignals()` around programmatic widget updates, or setting a value in code triggers the handler meant for user edits — the classic infinite-loop-on-a-spinbox bug.

## Threading

Two correct patterns; pick per case.

**Worker object moved to a thread** — for a long-lived worker with several operations:

```python
self.thread = QThread()
self.worker = Worker()                    # no parent
self.worker.moveToThread(self.thread)
self.thread.started.connect(self.worker.run)
self.worker.finished.connect(self.thread.quit)
self.worker.progress.connect(self.on_progress)   # queued automatically
self.thread.start()
```

**`QRunnable` on `QThreadPool`** — for fire-and-forget tasks. Simpler; prefer it when there is no ongoing state.

Rules either way:

- **Never subclass `QThread` and put work in `run()` while also using its slots** — the object lives in the *creating* thread, so its slots run there. This is the most common Qt threading mistake.
- **Never touch a widget from a worker.** Emit a signal; the slot runs on the UI thread.
- Keep references to both thread and worker (`self.thread`, `self.worker`) or they are collected mid-run.
- Cancellation is a flag the worker checks between units of work. There is no safe way to kill a thread.
- `QTimer.singleShot(0, ...)` to defer work to the next event-loop turn — useful for letting the UI paint before starting something heavy.

## Model/view

Once a list holds more than a few hundred rows, or the same data appears in two places, move to model/view.

- Subclass `QAbstractTableModel`/`QAbstractListModel` rather than filling a `QTableWidget` row by row. Widget-item classes copy your data, so you then have two copies that drift.
- Implement `rowCount`, `columnCount`, `data`, `headerData`; add `setData` and `flags` for editing.
- **Wrap structural changes in `beginInsertRows`/`endInsertRows`** and their siblings. Skipping them corrupts the view's internal state, and the crash appears later and elsewhere.
- `dataChanged` with a narrow range, not a full reset — a full `beginResetModel` loses selection and scroll position.
- `QSortFilterProxyModel` for sorting and filtering; do not re-query or re-sort the underlying data.
- Views are virtualized, so a large model stays fast — which is the point.

## Layouts

- Always a layout; never absolute positioning. Fixed coordinates break with a different font, a longer translation, or a different DPI.
- Stretch factors and spacers express intent; `setFixedSize` on anything containing text is a bug waiting for a translation (see `i18n`).
- `QSplitter` for user-resizable regions; save and restore its state with the window geometry.
- Size hints from the widget, not hardcoded pixels.

## Settings and resources

- `QSettings` for preferences — it uses the correct per-platform location automatically. Set `organizationName` and `applicationName` once at startup or it writes somewhere unexpected.
- Save and restore `saveGeometry`/`saveState`, but **validate on restore** — see the skill: a window restored onto a disconnected monitor is invisible.
- Do not put documents in `QSettings`; it is for preferences.
- Qt's resource system, or files beside the executable resolved via the frozen-build path — never a relative path from the working directory.
- Icons as SVG or multi-resolution so they survive high DPI.

## Dialogs

- `exec()` for genuinely modal decisions; `show()` plus signals for anything the user should be able to work around.
- A dialog collects input and returns it; the work happens elsewhere (see the skill's domain/GUI separation).
- `QMessageBox` for simple confirmations — but prefer undo over confirmation where the action is reversible.
- Standard buttons (`QDialogButtonBox`) so button order matches platform convention.

## Painting and custom widgets

- Override `paintEvent` and draw with `QPainter`; never draw outside a paint event.
- Keep `paintEvent` cheap — it runs often. Precompute; do not parse or query inside it.
- `update()` to request a repaint, never call `paintEvent` directly. `update()` coalesces; `repaint()` forces and can stutter.
- For heavy static content, render to a `QPixmap` once and blit it.
- `QGraphicsView` for many interactive items — it handles hit-testing, transforms and culling that you would otherwise hand-roll.

## Testing

- `pytest-qt` gives `qtbot` for driving widgets and `waitSignal` for async assertions.
- Run headless in CI with the `offscreen` platform plugin: `QT_QPA_PLATFORM=offscreen`.
- Test models directly — they are plain classes, and this is where the logic should be.
- Keep widget tests to a smoke test; the real coverage belongs in the domain layer.
