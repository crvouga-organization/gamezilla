# Open apps update themselves

Each web build publishes a static `/release.json` naming the client program, so
a server-only release restarts nobody.
[Open web pages](../product/app-shell/app-root-client/src/wall-live-update.ts)
read it every ten seconds and download the changed files beside the running
ones. [Installed apps](../product/app-shell/app-root-client/src/wall-mobile-live-updates.ts)
read the same file, ask the native updater only when it names another commit
and come back to the screen people were on.

A restart takes about a second. Chrome, Edge and Safari
[keep the old screen up](../platform/ui/ui-shared/src/held-screen-page.ts)
until the new release shows at least 90% of its text and all its pictures, then
swap them, so nothing moves. The old screen stays five seconds at most. A tap on
it reaches the same place in the new release, and a tap, key or scroll ends the
wait once half the text is there. Firefox, installed apps and a second try at
the same release restart plainly and blank the screen for about half a second.
[The restart rule](../product/app-shell/app-root-client/src/live-update.ts) still
waits for a moment when nobody is busy:

| Situation | Restart |
| --- | --- |
| App hidden for five seconds on Spaces, Search, Notifications, Profile, More or a More page without a form | Yes |
| The same screens on show but untouched for one minute, or five where the restart can be seen | Yes |
| Back after a minute away, within ten seconds and before the first touch, where unseen | Yes |
| Any game, match, match search, dialog, focused field, full screen or sound | Not until untouched or hidden for thirty minutes |
| An empty field left focused for a minute, or in a hidden app | Does not count as busy |
| A match in another tab | No |
| Unsent words, unsaved changes or temporary storage | Never |
| The app has crashed | At once |
| The app is opened or reloaded | Opens on the downloaded release |

Scroll position and screen survive a restart, and old release files stay
available. [The worker](../product/app-shell/app-shell-vite-server/src/offline-worker.js)
opens the downloaded release itself. A page that cannot start waits for the next
release with [code that loads nothing else](../product/app-shell/app-root-client/src/release-rescue.ts).
A rollback reaches open pages after three readings. A release that does not
arrive is retried after a minute, doubling up to an hour.

Check a held restart in plain Chrome: Playwright's launch flags never show the
next page, which looks like a perfect restart on film.
