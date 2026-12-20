# Ship gate — desktop (Electron / Tauri)

## Signing and distribution
- Binaries signed per platform, and notarized on macOS. An unsigned build is a scary warning dialog on first launch.
- Certificate expiry date noted — an expired cert breaks new installs silently while existing ones keep working.
- Auto-update tested by actually updating from the previous released version, not by reading the config.
- Update feed served over HTTPS with signature verification. An unsigned update channel is remote code execution by design.

## Process boundaries
- Electron: `nodeIntegration` off, `contextIsolation` on, `sandbox` on. Renderer gets a narrow preload bridge, never the whole `ipcRenderer`.
- Every IPC handler validates its arguments. The renderer is where a compromised page runs.
- No `shell.openExternal` on a URL that came from content. That is a straight path to arbitrary command execution.
- Tauri: allowlist scoped to the commands you use, `dangerousRemoteDomainIpcAccess` not enabled.

## Filesystem and state
- File writes confined to app data directories, with path traversal rejected.
- App state survives being killed mid-write — an interrupted save should not corrupt the file it was writing.
- Uninstall leaves no credentials behind.

## Runtime
- Launch tested on a clean machine without your toolchain installed.
- Electron with native modules: rebuilt for this Electron version, `.node` files unpacked from the asar, and the feature that uses them opened in the packaged app.
- Tauri: commands that do real work are `async`; the others run on the main thread and freeze the window.
- Works on the oldest OS version you claim.
- Multiple instances, and multi-monitor with mixed DPI, both behave.
