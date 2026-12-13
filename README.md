# Dayfold

A local screen-time tracker for Apple silicon Macs running macOS 14 or newer.

Spend an hour coding with YouTube playing on your second monitor for 30 minutes? Dayfold shows **1 hour in focus** and **30 minutes on the side**. The hour still counts once.

![Dayfold dashboard showing focused apps and concurrent video playback across displays, using sample data](assets/dayfold.png)

## Try it

1. **Explore the demo.** Clone the repository and open [the landing page](site/index.html) in a browser. The demo uses sample sessions. It has no access to your local history.
2. **Build the Mac preview.** With Xcode selected and Python 3.11 or newer available, run `./scripts/build.sh` from the repository root. The first build installs the pinned DMG tools into a local virtual environment under `build/`. The script creates an ad hoc signed app and verifies the disk image at `site/Dayfold-Mac.dmg`. The website’s download button works after this step.
3. Open the DMG, drag Dayfold to Applications and eject the disk image. Launch Dayfold from Applications and click **Start tracking**. Each launch starts paused. Closing the window keeps the app in the menu bar. Click the menu bar icon to reopen, pause or quit.
4. For domain and video tracking, go to **Settings → Set up Helium & Chrome**. This installs the local messaging helper and reveals the extension folder. In Helium or Chrome open **Extensions → Manage Extensions**, enable **Developer mode**, choose **Load unpacked** and select that folder. Reload existing tabs. Settings shows the connection while recording. Repeat on each Mac. Data stays separate.
5. After updating, repeat setup and reload the extension in the browser.

The preview is not notarized. Build locally for development. A public release needs a Developer ID signature, notarization and a distribution plan for the extension. No site is deployed by these scripts.

## Website designs

Open [the design switcher](designs.html) to compare three versions of the home page.

- **Valley** is the default. A short promise leads to a clickable dashboard, an interactive example of overlap, privacy details, limitations and a Mac download.
- **Overlap** opens with the two timelines and a slider. It emphasizes concurrent playback. Select it with `?design=overlap`.
- **Privacy** leads with local storage and a quieter design. Select it with `?design=privacy`.

The site is static. Its fonts, icons and landscape are bundled locally.

## What counts

- **Focus** follows one frontmost application. With the extension, the selected ordinary HTTP(S) tab adds its hostname, including subdomain. Private tabs, internal browser pages and unsupported browsers contribute app time only. No path, query string, tab title, screenshot, typed text or audio is stored.
- **Side playback** requires a selected tab with an active, sufficiently visible top-level HTML video on another display. The app matches window bounds against the macOS window list. It samples a grid over both the browser window and the estimated player rectangle to reject mostly covered video. Geometry is discarded after classification. One video is counted per secondary display. Simultaneous side intervals are merged for the overview. A 60-minute focus session with 30 minutes of video still contributes just 60 minutes to focus.
- **Idle** begins after five minutes without input, unless a focused tab reports playing video. Video continuing on a second screen during idle is listed under Displays separately. Sleep, lock and user switching suspend recording. A gap over 2.5 seconds breaks a session to avoid counting unobserved time.
- **Precision** comes from app activation events, tab and playback changes and roughly one-second samples. The ledger records milliseconds, cuts sessions at local day boundaries when reading and rounds totals to whole seconds. Timings are estimates. Rapid changes, stale browser state and system scheduling can shift boundaries.
- **Limits** include autoplay, muted video, window shadows, identical overlapping windows, zoom, sidebars, virtual desktops and display changes. Playback is evidence of a visible player, never proof of attention. Same-screen video, picture-in-picture, embedded frames and native players are outside the side-playback model. Use one profile per browser. Multiple profiles can replace one another's reports. No sync, login service or automatic startup.

## Code map

- [Tracker](App/Tracker.swift) samples macOS. [Core](App/Core.swift) classifies display activity and persists interval changes. [App](App/main.swift) owns the menu bar, pause controls and local WebKit bridge.
- [Extension](extension/background.js) queries selected tabs. [Video probe](extension/video.js) checks playback and viewport geometry. [Native host](App/Host.swift) passes snapshots through a per-user Unix datagram socket. A paused or closed app has no listening socket.
- [Dashboard](site/dashboard/app.js) renders daily totals, time bins, session details and settings. [Data helpers](site/dashboard/data.js) calculate interval unions and demo data.

## Storage and removal

History is stored in plain SQLite under `~/Library/Application Support/Dayfold/` with user-only directory permissions. It persists until erased. **Settings → Delete all history** pauses recording and clears the ledger. To uninstall, remove the browser extension, quit Dayfold, then remove the app, its support folder and only the `local.dayfold.bridge.json` files in the Helium and Chrome NativeMessagingHosts directories. Setup registers the helper in both browsers, but only a browser with the extension loaded sends activity.

## Verification

Run `npm ci`, `npx playwright install chromium`, then `npm test`. The suite expects Helium in Applications, Node 22, Python 3.11 or newer and Xcode. Set `HELIUM` to an alternative Chromium executable that allows unpacked extensions, or `CHROMIUM` to override the site-test browser. Browser integration uses a disposable profile with synthetic pages and a temporary native host. The three-display tests use simulated window geometry.

After building, run `npx playwright install webkit` and `npm run test:ui` for click, keyboard, hover and contrast checks in Chromium and WebKit. Each run serves the site on a temporary loopback port and verifies that the downloaded bytes match the DMG. Results go into `build/qa/`.

With two connected displays and Helium installed, run `npm run test:desktop` while the desktop is free. The test brings up a separate DayfoldQA app and Helium profile, moves test windows to both displays and uses locally generated pages and a video. It exercises setup, the native messaging helper, foreground and playback timing, the menu bar and the real dashboard. It compares the totals against independently merged intervals, restarts the QA app, then cancels and confirms deletion of its disposable history. The test controls are compiled only into DayfoldQA. The shipping build has no command-file interface.

A third display, physical lock and sleep can be checked manually. Compare each display’s playback row with the merged side total. Overlapping videos have separate strips and count once in the side total. Lock and unlock to check the gap.

Font and icon attribution is included beside the bundled files for DM Sans, Instrument Serif and Lucide.
