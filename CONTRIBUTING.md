# Contributing to Dayfold

A small fix, a reproducible bug report or clearer setup instructions are all welcome. Use the [issue tracker](https://github.com/jorisgeis/dayfold/issues) for ordinary bugs and proposals. For anything that might expose someone’s activity, follow the [security policy](SECURITY.md).

## Start with the website

The landing page and the dashboard run as static files. Open [site/index.html](site/index.html) in a browser to work on the page, or [site/dashboard/index.html](site/dashboard/index.html) to work directly on the dashboard. The demo generates its sessions locally.

To run checks on macOS, Linux or Windows, use Node.js 22 and npm from the repository root.

```sh
npm ci
npx playwright install chromium
npm run test:web
npm run format:check
```

The web suite exercises the sample data, extension window selection, layouts, navigation and download link. It needs no Apple tools, local history or disk image. It writes screenshots to `build/`.

For hosting, run `npm run build:web` and publish `build/site/`. It bundles the fonts into two cacheable stylesheets so the browser can draw the first frame with the final typefaces. The page and the demo share DM Sans. Build the Mac app first for a release with a working download.

## Work on the Mac app

Use an Apple silicon Mac running macOS 14 or newer, Xcode with the macOS SDK, and Python 3.11 or newer. The first build installs the [pinned packaging tools](scripts/dmg-requirements.txt) in `build/dmg-env/`.

```sh
npm run build
open build/Dayfold.app
```

The development build uses the same Application Support folder as the installed app. Quit any other copy first. Use the isolated tests below for experiments with recording or deletion.

| What changed | Check |
| --- | --- |
| Tracking, database, browser bridge, packaging | `npm test` runs the Swift tests, web checks, Helium integration and DMG install check. It rebuilds the preview. |
| Hover, keyboard, dialogs or downloads | After building the DMG, run `npx playwright install webkit` and `npm run test:ui`. Both browser engines download the built image and compare the bytes. |
| Mac window and title bar | Run `npm run test:desktop -- --window-only` to check the native controls, drag area and menu bar on a single display. This check uses an isolated app and leaves tracking paused. |
| Settings and idle detection | Run `npm run test:desktop -- --settings` to check preferences, pauses, idle return and persistence in the real Mac dashboard with a simulated input clock. |
| Browser handoff and AFK on a busy desktop | `npm run test:desktop -- --headless` runs the Mac dashboard and Helium in isolation. It simulates the foreground app and input age while checking real browser messages, playback and SQLite totals. Add `--settings` to run the settings checks without bringing windows forward. |
| Window switching, displays or native controls | With Helium installed, run `npm run test:desktop` for two displays or `npm run test:desktop -- --single-display` for two windows on one display. Leave the desktop free for the test. It brings windows to the front, uses synthetic sites and deletes only its own temporary data. |
| In-app updates | After building, `node tests/upgrade.cjs` uses a disposable key and local feed to test a real upgrade and relaunch. It also checks that a modified feed or DMG is rejected. This is included in `npm test`. |

The browser integration defaults to Helium in Applications. Set `HELIUM` to another Chromium executable that supports unpacked extensions for `npm test`. The two-display test specifically requires Helium. Set `CHROMIUM` to override the browser used by the static site tests.

## How the parts fit together

- [Tracker](App/Tracker.swift) observes the frontmost app. [Core](App/Core.swift) assigns the display and writes intervals to SQLite. [The app delegate](App/main.swift) controls the menu bar and the local WebKit view.
- [The extension](extension/background.js) checks window focus, queries one active tab and extracts the hostname. [The content script](extension/video.js) answers a yes or no question about playback for the idle timeout. [The native host](App/Host.swift) relays reports over a per-user Unix datagram socket.
- The extension manifest contains a **public** key to keep the unpacked extension ID stable. Changing it also requires updating the allowed origin in [Setup](App/Setup.swift) and the [integration test](tests/extension.cjs). Keep private signing keys out of the repo.
- [The dashboard](site/dashboard/app.js) is shared by the demo and the Mac app. [Data helpers](site/dashboard/data.js) calculate totals and generate sample sessions. Use the demo for screenshots.
- [Settings](site/dashboard/settings.js) uses a native bridge for preferences and [update checks](App/Updates.swift). The browser demo keeps its own temporary state and has no access to the Mac.
- The [sun mark](site/dashboard/mark.svg) is the source for the app icon and browser icons. Run `swift scripts/icon.swift --extension` to regenerate the committed PNGs. The app icon is built during packaging.

## Publishing a Mac update

Each push to `main` in the upstream repository starts the [release workflow](.github/workflows/release.yml). It tests the code, builds the app with [pinned Sparkle tools](scripts/sparkle.sh), checks the mounted image, signs and verifies both assets and publishes a GitHub release. The latest release supplies `appcast.xml` and `Dayfold-Mac.dmg`. Use a clear commit subject because it appears in the update prompt.

The public version lives in [Info.plist](App/Info.plist). The build number is 1000 plus the workflow run number. Keep it increasing if you replace or rename the workflow. Sparkle can offer a newer build even when the public version stays the same.

The signing step uses the `DAYFOLD_ED_KEY` secret in the `dayfold-releases` environment, restricted to the main branch. Only the matching public key belongs in the app. Never commit the private key or expose it to pull requests. Forks distributing their own builds should configure a separate bundle identifier, feed, signing key and release destination. Developer builds use the upstream feed by default.

## Before opening a pull request

1. Keep changes focused. Explain the problem, how you verified the fix and any checks you could not run. Add a regression test when practical.
2. Keep the time of one focused app counted once. Never send real browsing history, tab titles, typed text or full URLs to a test fixture or issue. Use reserved names such as `work.example`.
3. Run `npm run format:check` for web code. Format individual files with `npx prettier --write path/to/file`. For Swift use `xcrun swift-format lint --strict App/*.swift scripts/*.swift tests/*.swift`.
4. Check `git diff --check` and `git status --short`. Exclude builds, personal paths, local databases, secrets and screenshots of real activity.

Contributions are covered by the [MIT license](LICENSE). Keep third-party notices with any assets you add.
