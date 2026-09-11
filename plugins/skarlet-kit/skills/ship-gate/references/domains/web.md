# Ship gate — web

## Before the build
- Environment variables that reach the browser are **public**. Anything in `VITE_*`, `NEXT_PUBLIC_*`, `REACT_APP_*` ships to every visitor. A service-role or admin key in that namespace is `BLOCKED`, always.
- Source maps: either not deployed, or deployed deliberately and you accept that your source is readable.
- Bundle size checked against last release. An unexplained jump usually means a dependency got pulled into the main chunk.

## Runtime
- Works with a cold cache on a throttled connection — not just on your machine with everything warm.
- Handles a hard refresh on every route. Client-side routing without a server rewrite gives a 404 on refresh, and it is always found by a user rather than by you.
- Handles the back button, and the same URL opened in a new tab.
- Degrades sanely when a third-party script is blocked. Ad blockers break analytics and sometimes take the page down with them.

## Access control
- Row-level security or equivalent is enabled on every table the client can reach directly. With a client-side database SDK, the client is untrusted input.
- Authorization is enforced server-side. A hidden button is not access control.
- Test one request as an anonymous user and one as a non-owner user. Confirm both are refused.

## Accessibility and quality
- Keyboard-only pass through the primary flow. Every interactive element reachable, focus always visible.
- Contrast meets WCAG AA on both themes if you ship two.
- Images have dimensions set, so layout does not shift as they load.
- `prefers-reduced-motion` respected by anything that animates.

## Meta
- Title and description per route, not one set inherited from the shell.
- Favicon and share-preview image resolve — check the deployed URL, not the local path.
- 404 and error routes are styled and give a way back.
