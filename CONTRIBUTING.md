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
| Window switching, displays or native controls | With two displays and Helium installed, run `npm run test:desktop` while the desktop is free. The test brings windows to the front, uses synthetic sites and deletes only its own temporary data. |

The browser integration defaults to Helium in Applications. Set `HELIUM` to another Chromium executable that supports unpacked extensions for `npm test`. The two-display test specifically requires Helium. Set `CHROMIUM` to override the browser used by the static site tests.

## How the parts fit together

- [Tracker](App/Tracker.swift) observes the frontmost app. [Core](App/Core.swift) assigns the display and writes intervals to SQLite. [The app delegate](App/main.swift) controls the menu bar and the local WebKit view.
- [The extension](extension/background.js) checks window focus, queries one active tab and extracts the hostname. [The content script](extension/video.js) answers a yes or no question about playback for the idle timeout. [The native host](App/Host.swift) relays reports over a per-user Unix datagram socket.
- The extension manifest contains a **public** key to keep the unpacked extension ID stable. Changing it also requires updating the allowed origin in [Setup](App/Setup.swift) and the [integration test](tests/extension.cjs). Keep private signing keys out of the repo.
- [The dashboard](site/dashboard/app.js) is shared by the demo and the Mac app. [Data helpers](site/dashboard/data.js) calculate totals and generate sample sessions. Use the demo for screenshots.
- The [sun mark](site/dashboard/mark.svg) is the source for the app icon and browser icons. Run `swift scripts/icon.swift --extension` to regenerate the committed PNGs. The app icon is built during packaging.

## Before opening a pull request

1. Keep changes focused. Explain the problem, how you verified the fix and any checks you could not run. Add a regression test when practical.
2. Keep the time of one focused app counted once. Never send real browsing history, tab titles, typed text or full URLs to a test fixture or issue. Use reserved names such as `work.example`.
3. Run `npm run format:check` for web code. Format individual files with `npx prettier --write path/to/file`. For Swift use `xcrun swift-format lint --strict App/*.swift scripts/*.swift tests/*.swift`.
4. Check `git diff --check` and `git status --short`. Exclude builds, personal paths, local databases, secrets and screenshots of real activity.

Contributions are covered by the [MIT license](LICENSE). Keep third-party notices with any assets you add.
