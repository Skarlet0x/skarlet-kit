# Ship gate — native desktop (Python / C++ / Qt)

For Electron and Tauri, use `desktop-electron.md` instead.

## Packaging and distribution

- Built on a clean machine, or in a container, without your development toolchain present. "Works on my machine" is the entire failure mode of desktop distribution.
- Every runtime dependency is bundled or declared. Check with `ldd` (Linux), `otool -L` (macOS), or Dependency Walker / `dumpbin /dependents` (Windows). A missing MSVC redistributable or `libstdc++` version is the most common first-launch crash.
- Python: pinned interpreter version, and the frozen build (PyInstaller / Nuitka / briefcase) tested rather than the `python -m` run. Frozen builds break on dynamic imports, `__file__` paths, and data files — every time, and only when frozen.
- Python with `multiprocessing`: `freeze_support()` is the first line under the main guard, and the worker path is exercised in the frozen build. Windowed builds have no `sys.stdout` or `sys.stderr`, so logging goes to a file.
- The release binary is an optimised build that runs on the oldest CPU you support: no `-march=native` or `target-cpu=native` in the release flags (`performance` → `references/compiled-hot-paths.md`).
- Data files, models, icons and translations resolve from the *installed* location, not the source tree. Resolve paths against `sys._MEIPASS`, the bundle resource path, or an equivalent — never a relative path from the working directory.
- Binaries signed per platform, and notarized on macOS. Unsigned means a warning dialog on first launch, or a silent refusal.
- Certificate expiry noted — an expired certificate breaks new installs while existing ones keep working, so nobody notices until downloads stop converting.

## Updates

> Hosting, feeds, signing options and per-stack updaters are in the `desktop-app` skill (`references/distribution.md`). The gate items below are what must be true at release time.


- Auto-update tested by updating **from the previous released version**, not by reading the config.
- Update feed over HTTPS with signature verification. An unsigned update channel is remote code execution by design.
- A failed update leaves a working installation. Test by interrupting one.

## Memory and resource safety (C++)

- Built and run once under sanitizers: `-fsanitize=address,undefined`. A leak or an out-of-bounds write that never surfaces in testing surfaces on a user's machine.
- Warnings enabled and treated seriously: `-Wall -Wextra`. A new warning in this diff is a finding.
- No raw `new`/`delete` pairs where a smart pointer or container fits. Ownership stated in the type.
- Bounds checked on every buffer fed by a file, network response, or user input — this is where memory-safety bugs become security bugs.
- Static analysis run (`clang-tidy`, `cppcheck`) and new findings triaged.

## Python specifics

- Locked dependencies (`requirements.txt` with hashes, `poetry.lock`, `uv.lock`) committed.
- No dependency on a system Python or a globally installed package.
- `subprocess` calls use an argument list, never `shell=True` with interpolated input.
- `pickle` never loads untrusted data — it executes code by design. Use JSON or a schema-validated format.

## Runtime

- Launches on the oldest OS version you claim to support.
- Survives being killed mid-write: an interrupted save must not corrupt the file it was writing. Write to a temp file and rename atomically.
- Multi-monitor with mixed DPI, and window state restored sanely when a monitor is gone.
- Long operations run off the UI thread, are cancellable, and show progress. A frozen window reads as a crash.
- Filesystem writes confined to proper app-data directories, with path traversal rejected.
- Crash reporting wired up, with symbols retained for this build — a stripped binary produces unreadable reports.

## Uninstall

- Removes binaries and caches, leaves user documents, and leaves no credentials behind.
