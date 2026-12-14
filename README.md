# Dayfold

A local screen-time tracker for Apple silicon Macs running macOS 14 or newer. Dayfold measures time in the app or tab you’re using. See your daily total, most-used apps and websites, then open a session to check when it started and which display you used.

[Download for Mac](https://dayfold.de/Dayfold-Mac.dmg) · [Try the demo](https://dayfold.de/) · [Build from source](#build-the-mac-preview) · [Contribute](CONTRIBUTING.md) · [Report a bug](https://github.com/jorisgeis/dayfold/issues) · [Security](SECURITY.md) · [MIT license](LICENSE)

![Dayfold dashboard showing time in focus, top apps and top websites using sample data](assets/dayfold.png)

## Try the demo

Clone the project and open [site/index.html](site/index.html) in a browser. The demo runs from local files, uses sample sessions and has no access to your history. No account or build is required.

```sh
git clone https://github.com/jorisgeis/dayfold.git
cd dayfold
open site/index.html
```

[The design switcher](designs.html) lets you compare the default Valley landing page with Timeline and Privacy. Fonts, icons and artwork are bundled locally. The download button looks for the DMG created by the Mac build below.

## Build the Mac preview

Use an Apple silicon Mac with macOS 14 or newer, Xcode and Python 3.11 or newer. From the repository root, run

```sh
./scripts/build.sh
open site/Dayfold-Mac.dmg
```

The first build verifies and unpacks Sparkle and installs the pinned DMG tools into a virtual environment under `build/`. The script creates an ad hoc signed app and verifies the disk image. The preview has not been notarized by Apple. macOS may block a downloaded copy.

## Get started

1. Drag Dayfold to Applications, eject the disk image and launch Dayfold. Choose **Start tracking**. Each launch starts paused. Closing the window keeps the app in the menu bar, where you can reopen, pause or quit it.
2. For website tracking, open **Settings → Set up Helium & Chrome**. Dayfold installs the local messaging helper and reveals the extension folder.
3. In Helium or Chrome, open **Extensions → Manage Extensions**, enable **Developer mode**, choose **Load unpacked** and select that folder. Refresh existing tabs. Look for **Browser connected** in Dayfold’s Settings while recording.

## Updates

Starting with 0.3.0, Dayfold checks [GitHub Releases](https://github.com/jorisgeis/dayfold/releases) hourly while the app is running. It asks before installing and relaunching. Use **Settings → Software updates → Check now** at any time, or turn off **Check automatically**. Update requests go to GitHub without your activity history. Dayfold verifies the signed update feed and disk image with its bundled public key.

For 0.2.4 or earlier, quit Dayfold and replace the copy in Applications once using the latest DMG. Each relaunch starts paused. Your history and settings stay on the Mac. If a release changes the browser extension, repeat browser setup, reload the existing extension and refresh open tabs.

## What counts

- **Time in focus** follows one frontmost app across displays. A website visit is part of the browser’s app time, so it only contributes once to the daily total. Unfocused apps and tabs add no time.
- **Websites** come from the selected HTTP(S) tab in the focused Helium or Chrome window. The extension sends the hostname, including subdomain. Switching between tabs on the same host in one window keeps the visit going. Private tabs, internal pages and unsupported browsers contribute app time only.
- **Idle time** is based on how long macOS has gone without input. At five minutes by default, Dayfold removes the whole idle stretch back to the last input. A moon appears in the menu bar until you return. A manual pause stays paused. Sleep, lock and user switching suspend recording.
- **Reading and video** can look like time away. In Settings, choose a timeout of 1, 2, 5, 10, 15 or 30 minutes. **Count video time while idle** is off by default. With the extension, this option lets visible playback in the focused browser tab keep an active session going. It can miss embedded players. An unattended background tab never adds time.
- **Timing** uses app and tab changes plus roughly one-second samples. The database records milliseconds. The dashboard splits sessions at local midnight and rounds totals to whole seconds. A gap longer than 2.5 seconds breaks a session to avoid counting unobserved time.

System scheduling, slow browser responses and rapid changes can affect timing. Use one profile per browser because multiple profiles can replace one another’s reports. Safari and Firefox currently contribute app time only.

## Where history lives

Dayfold writes time intervals, app names, hostnames and display labels to `~/Library/Application Support/Dayfold/history.sqlite`. This is a local SQLite database in your Mac user account, with no separate database encryption. History survives restarts, app updates and clearing browser data. Dayfold skips URL paths, search queries, page titles, screenshots, typed text and audio. There’s no cloud sync.

The dashboard shows only foreground sessions. Updating leaves older records on disk. **Settings → Delete all history** pauses recording and clears the database.

To uninstall, remove the browser extension, quit Dayfold and remove the app. Remove the Dayfold support folder only if you also want to erase its history. Remove the `local.dayfold.bridge.json` files from the Helium and Chrome `NativeMessagingHosts` directories under `~/Library/Application Support/`.

## Contributing

The web and extension selection tests run without Xcode or a DMG. With Node.js 22 installed, run

```sh
npm ci
npx playwright install chromium
npm run test:web
```

The [contributor guide](CONTRIBUTING.md) maps the Swift app, browser bridge and dashboard to their tests. It covers the full Mac suite, two-display checks, WebKit and code formatting. Please use synthetic examples in public reports and follow the [security policy](SECURITY.md) for sensitive issues.

## License and credits

Dayfold’s code is available under the [MIT license](LICENSE). Bundled third-party files retain their own licenses.

- [DM Sans](site/dashboard/DM-Sans-LICENSE.txt) and [Instrument Serif](site/Instrument-Serif-LICENSE.txt) are distributed under the SIL Open Font License.
- Dashboard icons come from [Lucide](site/dashboard/Lucide-LICENSE.txt). The GitHub mark comes from [Octicons](site/Octicons-LICENSE.txt). GitHub and Apple marks belong to their respective owners.
- [Sparkle](https://sparkle-project.org/) handles Mac updates. Its license and third-party notices are included in the app as `Contents/Resources/Sparkle-LICENSE.txt`.
