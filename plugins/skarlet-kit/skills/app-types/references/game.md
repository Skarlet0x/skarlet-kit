# Small or mid-size game (web, mobile, desktop)

Checked 2026-12-27; open the source before relying on a date, price, limit or law. A number in brackets is a source below, a line without one is judgement. A named product marks where a number comes from; the rule holds for others too. Frame time and memory: `performance`.

## Checklist

### Before building

- One playable loop with placeholder art, shown to people who do not know it, before any content pipeline, account system or editor.
- Pick the weakest device to support and set budgets on it: 16.7 ms per frame at 60 fps, 33.3 ms at 30, plus memory, download size and draw calls.
- Multiplayer or a leaderboard with prizes: decide now who owns the truth. An authoritative server cannot be added cheaply later. [1]
- Steam: $100 per app, returned after $1,000 adjusted gross revenue; the store page must be public as "coming soon" for at least 2 weeks, and its review usually takes 3 to 5 business days, so submit at least 7 ahead. Start the page long before the build. [2][3]
- Licences of fonts, music, models and plug-ins recorded as each is added, with the right to redistribute.

### While building

- Fixed simulation step with an accumulator, rendering interpolated between the last two states, frame time capped (the well-known example uses 0.25 s). [4]
- No allocation per frame in the hot loop: pool bullets, particles and text; reuse arrays. In Unity on the web the collector runs only at the end of a frame, so garbage inside a long loop piles up. [5][6]
- Pause simulation, sound and network timers when the tab or app is hidden: `requestAnimationFrame` stops there and timers are throttled. [7]
- Web sound starts in the first tap or key press; check that the context is running, and resume it after an interruption. [8]
- Web graphics: handle `webglcontextlost` and rebuild resources, delete textures and buffers yourself, never call `getError` or `readPixels` in the frame loop. [9]
- Saves have a version number, are written whole or not at all with the previous one kept, and one old save per released version is a test file.
- Web saves: Safari deletes script-written data after 7 days of browser use without interaction with the site. Offer an export or an account. [10]
- Random numbers from a seed that is logged, so that a bug report can be replayed.
- Input through actions, not keys: remapping, controller, touch and other keyboard layouts then cost little.
- Basic accessibility from the start, as it is expensive later: remapping, subtitles, separate volumes, no information by colour or sound alone, no flicker, readable text. [11]

### Before launch

- A 30-minute run on the weakest phone: heat lowers the clock, and minute 25 is the real frame rate.
- Google Play counts a session as slow when over 25% of frames take more than 50 ms (20 fps); it plans to steer users away from such games. [12]
- Random paid items: odds shown before purchase, on both mobile stores. [13][14]
- Steam build: default branch live, redistributables included, started through Steam on a clean machine, everything listed on the page in the build, at least 5 gameplay screenshots and one gameplay trailer. [15]
- Steam Deck: 30 fps at 800p with the default settings, text at least 9 px high at 1280x800, all of it usable with the controller, no launcher that needs a mouse. [16]
- The first 5 minutes watched with new players, without helping them.

### Once it runs

- Crashes, frame-time percentiles and load time per device class and level; where players stop, per level.
- Cloud saves: a folder per user, no graphics settings in them, tested on two machines with one offline. [17]
- A patch never breaks running saves or replays; balance values are data that can be changed without a store review.

## Detect: problem and solution

Do the look first, then take the first solution that fits what it showed. The fourth column says when the usual answer is wrong.

| Problem | Look at first | Solutions, cheapest first | Cost, or when it is wrong | Source |
|---|---|---|---|---|
| Low frame rate | Lower the resolution: faster means the GPU fills too many pixels, unchanged means CPU or draw calls | GPU: lower render scale, less overdraw, simpler shaders. CPU: batch and atlas, cull, fewer updates | More threads or a new engine before a profile is the wrong start | [9] |
| Regular hitches with a good average | Do the spikes match garbage collection, loading or shader compilation? | Pool and preallocate → load in the background → warm up shaders behind a loading screen | A pool that is not reset brings back old state; cap its size | [5][6] |
| Smooth at 60 Hz, stutters or runs faster at 144 Hz | Is movement tied to the frame? | Fixed step → interpolation between states | Interpolation shows the world up to one step late | [4] |
| Game freezes harder after a hiccup | Steps per frame rising | Cap frame time → cap steps per frame → cheaper simulation | The game then runs in slow motion for a moment, which multiplayer must correct | [4] |
| Uneven motion on Android although fps is fine | Histogram of present-to-present times | Frame pacing library (a switch in Unity and Unreal) → steady 30 instead of an unsteady 45 | A lower cap feels worse in fast games; offer a choice | [12] |
| Fine at first, slow after 15 minutes on a phone | Thermal state, clock speed | Cap the frame rate → lower render scale by thermal signal → less background work | Testing on a cold device or on a charger hides or distorts it | [12] |
| No sound in the browser | `AudioContext.state` is `suspended` | `resume()` in the first tap → a "tap to start" screen | Retrying in a timer does not work, it needs a user action | [8] |
| Player falls through the floor or time jumps after switching tabs | Frame time after coming back | Pause on hide → cap the first step → server time for offline progress | Device time for rewards invites changing the clock | [7] |
| Black canvas after a while on mobile web | `webglcontextlost` event; memory of textures | Handle and restore → compressed textures (Basis Universal) → smaller atlases, delete per level | JPG and PNG are small only on disk: 2048x2048 RGBA is 16 MB in GPU memory | [9] |
| Web build crashes while loading on phones | Heap growth, size of the data file | Smaller first data file → asset bundles per level → initial memory near typical use | A larger maximum heap does not help when no continuous block is free | [6] |
| Players leave during loading | Bytes and time to the first input | First level only, stream the rest → compress textures and audio → cache for the next visit | A nicer loading bar shortens nothing |  |
| Save lost or corrupted | Written on exit only? Killed in the background? | Save at checkpoints and on hide → temporary file and replace → keep the last 3 | Saving on `unload` or quit is unreliable on phones and the web | [7] |
| Old progress overwrites new with cloud saves | Two devices, one offline | Counter and play time in the save → ask the player on conflict → merge what only grows | "Newest timestamp wins" loses hours when one clock is wrong | [17] |
| Movement feels late online | Round-trip time; does the own character wait for the server? | Apply own input at once and replay unconfirmed input on each server state → interpolate others | Do not predict what cannot be undone, such as a death. Bigger servers do not shorten the distance | [1] |
| Impossible scores or cheating | Is the score sent by the client? | Plausibility limits → send inputs and replay on the server → authoritative server | Hiding or encrypting client code only delays it; for a small free game limits are enough | [1] |
| Bug cannot be reproduced | Seed, version and inputs in the report? | Log seed and inputs → replay in a test → debug menu for state | Replays need the same build and a deterministic step; floating point differs between platforms |  |

## Sources

1. Client-side prediction and server reconciliation, https://gabrielgambetta.com/client-side-prediction-server-reconciliation.html
2. Steam app fee, https://partner.steamgames.com/doc/gettingstarted/appfee
3. Steam release process, https://partner.steamgames.com/doc/store/releasing
4. Fix Your Timestep, https://gafferongames.com/post/fix_your_timestep/
5. Unity managed memory, https://docs.unity.com/en-us/engine/6000.0/manual/analysis/performance-memory/managed-memory/optimizing-code-managed-memory
6. Unity Web memory, https://docs.unity.com/en-us/engine/6000.0/manual/platform-specific/webgl/develop/memory
7. Page Visibility API, https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API
8. Autoplay guide, https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay (the suspended state is own knowledge)
9. WebGL best practices, https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
10. Storage quotas and eviction, https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
11. Game accessibility guidelines, basic, https://gameaccessibilityguidelines.com/basic/
12. Slow sessions, https://developer.android.com/games/optimize/vitals/slow-session
13. App Review Guidelines 3.1.1, https://developer.apple.com/app-store/review/guidelines/
14. Play Payments policy, https://support.google.com/googleplay/android-developer/answer/9858738
15. Steam review process, https://partner.steamgames.com/doc/store/review_process
16. Steam Deck compatibility, https://partner.steamgames.com/doc/steamdeck/compat
17. Steam Cloud, https://partner.steamgames.com/doc/features/cloud
