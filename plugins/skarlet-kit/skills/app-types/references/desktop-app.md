# Desktop app

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Architecture and Qt: `desktop-app`. Signing and updates: `ci-cd` → `mobile-and-desktop-release.md`.

## Checklist

### Before building

- Choose the distribution first, it decides signing, updating and sandboxing: a store (signed by the store, no SmartScreen prompt) or an own download. [1]
- Budget for signing on day one. Windows: an OV certificate, the Store, or Microsoft's Artifact Signing (from $9.99 a month; individuals only in the US and Canada, companies in listed countries; identity check of 1 to 30 business days). EV no longer skips SmartScreen, so do not pay extra for that. macOS: a Developer ID and notarization. [1][2]
- Web-based shell: a bundled engine must be updated by you; the system web view must be checked for at install. A fixed WebView2 adds over 250 MB and does not update itself. [3][4]
- Give the document format a version number and a rule for files from a newer version (open read-only or refuse, never save over them).

### While building

- Save to a temporary file on the same volume, flush, then replace. On Windows `ReplaceFile` keeps permissions and creation time; pass a backup name, and after error 1177 the old file is only under that backup name: restore it, and look for a backup at start. [5]
- No blocking call on the UI thread: Windows marks a window as hung after 5 s without message handling. Anything over 1 s gets cancel or runs in the background. [6]
- Workers never touch widgets: pass results by queued signal or message, delete with `deleteLater`. A blocking queued connection inside one thread deadlocks. [7]
- Windows manifest: per-monitor DPI awareness V2 and `longPathAware`. Long paths also need a registry value on the machine, so keep own paths under 260 characters anyway. [8][9]
- Electron: context isolation, sandbox and no Node in the renderer stay on (defaults since 12, 20 and 5). Set a permission handler, as all requests are approved without one; check the sender of each IPC message; never give untrusted URLs to `shell.openExternal`. [3]
- Secrets in the system store, and test Linux: Electron's `safeStorage` falls back to a hard-coded password (`basic_text`) when no keyring exists. On Windows other programs of the same user can read them. [10]
- Settings, cache and logs in the per-user folders of the system, never beside the program.
- A second start hands its file to the running instance, or two instances are safe on the same settings and database.

### Before launch

- macOS: sign every executable inside the bundle, hardened runtime, secure timestamp, no `get-task-allow`, notarize with `notarytool` (`altool` refused since 2023-11-01), staple. Test offline on a Mac that never saw the app. [2]
- Windows: sign installer and all binaries on every release with the same identity, and change nothing afterwards. Expect prompts for weeks and hundreds of installs with a new identity. Smart App Control can block unsigned files outright. [1]
- Update tested from the last public version to the new one, as a standard user, with the app open and with the network cut halfway.
- Update key kept off the download server and backed up. Sparkle compares `CFBundleVersion`, so it must rise each time. [11]
- Tried with two monitors at different scales, changing scale while running, and docking. [8]

### Once it runs

- Update share per version watched; an updater that is broken in one release can only be fixed by a manual download, so it gets its own test in each release.
- Engine and runtime updates on a schedule: Electron one major version at a time; long-running WebView2 apps ask for a restart on `NewBrowserVersionAvailable`, otherwise they stay on the old engine. [3][4]
- Certificate and account expiry dates in a calendar with two months of lead time.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| "Windows protected your PC" on download | Signed? Publisher name shown? New identity? | Sign everything with one identity → tell early users what they will see → publish in the Store | An EV certificate does not remove the prompt. No form speeds it up for consumers | [1] |
| "App is damaged" or cannot be opened on macOS | `spctl --assess -vv`, then `notarytool log` | Sign nested binaries → hardened runtime → notarize → staple | Telling users to strip the quarantine flag trains them to skip protection | [2] |
| Window freezes, "Not Responding" | Stack of the UI thread during the hang: computing, waiting on a lock, or on I/O | Move the call to a worker → asynchronous I/O → cancel button → smaller locks | Pumping events inside a long loop allows re-entry and new bugs. Switching ghosting off makes it worse | [6][7] |
| Random crash in GUI code | Does a worker thread appear in the stack? | Queued signal → `deleteLater` → object owned by its thread | A lock around widgets does not help: they are main-thread only | [7] |
| File empty or half after a crash or full disk | Is the target opened for writing directly? | Temporary file and replace → keep one backup → journal or SQLite for big documents | Replace fails across volumes. A sync client or virus scanner can hold the file: retry briefly, then tell the user | [5] |
| Blurry on the second monitor | DPI awareness in Task Manager | Manifest PMv2 → lay out again on DPI change with the suggested rectangle → bitmaps per scale | Other rectangles can cause a loop of DPI changes. Old dialogs may stay system-scaled per window | [8] |
| "File not found" for a file that exists | Path length over 260? | Shorter own folders → `longPathAware` → `\\?\` prefix | The prefix takes no relative paths and no forward slashes; the shell may still fail on them | [9] |
| Slow start of a web-based shell | Main process profile: time in `require` | Load modules on use → bundle into one file → create the window early, fill later | A splash window adds a process and delays the real one | [12] |
| Memory grows over the day | Memory after opening and closing 100 documents; number of windows and renderers | Remove listeners with the window → reuse one hidden window → cap undo and thumbnail caches | A scheduled restart is a stopgap and needs saved state |  |
| Update never arrives | Version field, signature error in the log, read-only location or translocated app | Raise the build number → sign with the known key → ask users to move the app to Applications | Sparkle stays silent by default when an update cannot run. Replace either the certificate or the update key in one release, never both | [11] |
| Blank window on some Windows 10 machines | Is the WebView2 runtime installed (registry `pv` or the version call)? | Bootstrapper in the installer (about 2 MB) → offline installer → fixed version | Fixed version: over 250 MB, own security updates, does not run from a network path, and unpackaged apps on Windows 10 need two documented folder permissions | [4] |
| Works for you, fails for a standard user | Does it write beside the program or to machine-wide registry keys? | Move data to the user folder → install per user → ask for elevation for that one step | Always running as administrator breaks drag and drop from Explorer and widens every bug |  |
| Linux users lose stored logins or find them readable | `getSelectedStorageBackend()` | Warn and keep the login for the session only → portal or Secret Service → own passphrase | Encrypting with a key in the binary is not protection | [10] |
| Crash on a customer machine only, no details | Version, OS, GPU driver, symbols available? | Rotating log and "copy diagnostics" → crash dumps with consent → symbols kept per release | Without kept symbols a dump is close to useless; dumps can hold personal data |  |

## Sources

1. SmartScreen reputation, https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
2. Notarizing macOS software, https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution (`spctl` and `notarytool log` are own knowledge)
3. Electron security, https://www.electronjs.org/docs/latest/tutorial/security
4. WebView2 distribution, https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution
5. ReplaceFile, https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilea
6. Preventing hangs, https://learn.microsoft.com/en-us/windows/win32/win7appqual/preventing-hangs-in-windows-applications
7. Qt threads and QObjects, https://doc.qt.io/qt-6/threads-qobject.html
8. High DPI on Windows, https://learn.microsoft.com/en-us/windows/win32/hidpi/high-dpi-desktop-application-development-on-windows
9. Maximum path length, https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation
10. Electron safeStorage, https://www.electronjs.org/docs/latest/api/safe-storage
11. Sparkle documentation, https://sparkle-project.org/documentation/
12. Electron performance, https://www.electronjs.org/docs/latest/tutorial/performance
