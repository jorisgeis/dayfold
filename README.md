# Dayfold

A local screen-time tracker for Apple silicon Macs running macOS 14 or newer. Dayfold measures time in the app or tab you’re using. See your daily total, most-used apps and websites, then open a session to check when it started and which display you used.

[Build the app](#build-the-mac-preview) · [Contribute](CONTRIBUTING.md) · [Report a bug](https://github.com/jorisgeis/dayfold/issues) · [Security](SECURITY.md) · [MIT license](LICENSE)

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

The first build installs the pinned DMG tools into a virtual environment under `build/`. The script creates an ad hoc signed app and verifies the disk image. The preview has not been notarized by Apple. macOS may block a downloaded copy.

1. Drag Dayfold to Applications, eject the disk image and launch Dayfold. Choose **Start tracking**. Each launch starts paused. Closing the window keeps the app in the menu bar, where you can reopen, pause or quit it.
2. For website tracking, open **Settings → Set up Helium & Chrome**. Dayfold installs the local messaging helper and reveals the extension folder.
3. In Helium or Chrome, open **Extensions → Manage Extensions**, enable **Developer mode**, choose **Load unpacked** and select that folder. Refresh existing tabs. Look for **Browser connected** in Dayfold’s Settings while recording.

**Updating** — Quit Dayfold before replacing it. Run browser setup again, click reload on the existing Dayfold extension and refresh open tabs. Your history stays in place. Repeat setup separately on each Mac.

## What counts

- **Time in focus** follows one frontmost app across displays. A website visit is part of the browser’s app time, so it only contributes once to the daily total. Unfocused apps and tabs add no time.
- **Websites** come from the selected HTTP(S) tab in the focused Helium or Chrome window. The extension sends the hostname, including subdomain. Switching between tabs on the same host in one window keeps the visit going. Private tabs, internal pages and unsupported browsers contribute app time only.
- **Idle time** starts after five minutes without input. A visible video playing in the focused tab can keep that visit active. This check is used only for the idle timeout and may miss embedded players. Sleep, lock and user switching suspend recording.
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
