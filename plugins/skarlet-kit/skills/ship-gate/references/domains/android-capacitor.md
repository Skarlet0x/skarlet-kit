# Ship gate — Android (React + Capacitor)

Hybrid apps inherit **both** sets of failures: everything in `web.md`, plus the native store and packaging requirements in `android-kotlin.md` (signing, `versionCode`, target API deadline, data safety, permissions). Read all three.

This file covers only what is specific to shipping a web app inside a native shell — the traps that exist precisely because there are two worlds.

## The bundle is inside the APK

The most consequential difference from a web deploy: **the JS bundle ships to the device and stays there.**

- **Every secret in the bundle is extractable.** An APK is a zip; anyone can unzip it and read `assets/public/`. `VITE_*` / `NEXT_PUBLIC_*` values are not merely public, they are *permanently* public in every installed copy — you cannot rotate them by redeploying a server. Treat a leaked key here as compromised on every device already in the wild.
- No server-side rendering, no server-side environment. Anything that must stay private goes behind an endpoint.
- Source maps must not ship in the release bundle.
- Bundle size matters differently — it is install size and update size, not first-paint time.

## Web assets and native code get out of sync

- **Rebuild the web assets before syncing.** `npm run build` then `npx cap sync`. Shipping a release built from stale `dist/` is the most common hybrid mistake, and it produces an app that is silently one version behind with no error anywhere.
- `npx cap sync` after **every** plugin add or removal, and after any `capacitor.config` change. A plugin installed via npm but never synced is missing at runtime.
- Native project directories are generated but committed — review the diff after a sync rather than waving it through; it is where permissions and plugin registrations appear.
- Verify the plugin versions match the Capacitor major version. A mismatch usually fails at runtime on device, not at build time.

## Config and navigation

- `server.url` **must not** point at a dev server in a release build. A release shipped with a localhost or LAN URL is a blank screen on every device.
- `server.cleartext` off for release.
- `allowNavigation` scoped to domains you control. A wildcard turns the app's WebView into an open browser inside your trust boundary.
- External links open in the system browser or a Custom Tab, never in the app WebView — an external page in the app WebView shares the app's context and is a phishing surface.
- Deep links and the App Links intent filter tested on device, including a cold start from a link.

## Back button — the signature hybrid failure

Android has a hardware back gesture that the web has no equivalent for, and getting it wrong is the most common complaint about hybrid apps.

- Back navigates within the app history, and only exits from the root.
- Tab switches use history `replace`, so repeated tab taps do not pile up back stops.
- Back closes an open modal, sheet, or popover before navigating anywhere.
- Back from a section sub-route returns to that section's root, not to the previous tab.
- Test the full loop on a device, not in a browser — a browser back button does not reproduce it.

## WebView fragmentation

- The WebView is Android System WebView, updated through the Play Store and **often old on real devices**. It is not the Chrome you tested in.
- Test on the oldest API level you claim to support, with a stock WebView rather than an updated one.
- Check that your build target does not emit syntax the shipped WebView cannot parse. A modern JS feature that works in desktop Chrome can white-screen an older device with no error surfaced anywhere.
- Any browser API you depend on needs a capability check and a fallback.

## Native surface

- **Every permission in the merged manifest is one you can justify**, including ones a plugin pulled in transitively. Unused permissions get apps rejected and frighten users at the install prompt.
- Permission requests happen at the moment of use, with a rationale — never all at first launch.
- Data passed across the bridge is validated on the native side. The WebView is the least trusted part of the app.
- Large files cross the bridge as a path, not as base64, and a long plugin call does its work on its own thread: all plugin calls share one, so a slow one blocks the rest (`performance` → `references/compiled-hot-paths.md`).
- Plugins that ship `.so` files support 16 KB memory pages (`android-kotlin.md`, Store).
- Storage: `Preferences` for small values; never `localStorage` for anything that must survive, because the WebView can clear it.
- Secure values go in the Android Keystore, not in web storage.

## Layout on a real device

- Safe-area insets respected — notch, punch-hole, and gesture bar. Test on a device with a cutout.
- `100vh` is wrong inside a WebView. Use the app's screen-height utility.
- Keyboard behavior: confirm it does not push fixed navigation into the middle of the screen, and that the focused field stays visible.
- Both orientations, or orientation locked deliberately in the manifest.
- Pull-to-refresh and overscroll either disabled or wired to something real — an unhandled bounce reads as broken.

## Live updates, if used

- An over-the-air bundle channel bypasses store review. Only ship web assets that way; native changes still require a store release.
- The update is signature-verified. An unsigned OTA channel is remote code execution on every installed device.
- A failed update rolls back to the last working bundle rather than bricking the app.
- Confirm the channel complies with current store policy — silently changing app behavior after review is a policy risk.

## Before submitting

- Run the release build **on a physical device**, not only an emulator.
- Cold start from a killed state, then from a deep link.
- Airplane mode: the app opens and explains itself rather than hanging on a white screen.
- Confirm the version visible in the app matches the `versionName` you are submitting.
