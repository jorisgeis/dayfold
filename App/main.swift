import AppKit
import WebKit

struct Payload: Encodable {
  let start, end: Int64
  let rows: [Span]
  let running, connected, away, countVideo: Bool
  let idleMinutes: Int
  let updates: UpdateStatus?
  let error: String?
}

// Route the header and empty sidebar directly to AppKit. Waiting for WebKit
// to report a click loses the original mouse-down needed for a window drag.
final class DashboardContent: NSView {
  var webRegions: [NSRect] = []
  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? {
    let target = super.hitTest(point)
    guard target != nil, !webRegions.isEmpty else { return target }
    let local = convert(point, from: superview)
    return webRegions.contains { $0.contains(local) } ? target : self
  }

  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override func mouseDown(with event: NSEvent) {
    window?.performDrag(with: event)
  }
}

final class Delegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate
{
  var tracker: Tracker!
  var window: NSWindow!
  let content = DashboardContent()
  var web: WKWebView!
  var status: NSStatusItem!
  let updates = AppUpdates()
  let preferences = UserDefaults.standard
  var day = 0
  var errorMessage: String?
  var ready = false
  let smoke = CommandLine.arguments.contains("--smoke-test")

  func applicationDidFinishLaunching(_ notification: Notification) {
    do { tracker = try Tracker(inMemory: smoke) } catch {
      NSAlert(error: error).runModal()
      NSApp.terminate(nil)
      return
    }
    tracker.failure = { [weak self] error in
      self?.errorMessage = "Recording stopped. " + error.localizedDescription
      self?.updateStatus()
    }
    let minutes = preferences.integer(forKey: "idleMinutes")
    if Inactivity.minutes.contains(minutes) { tracker.idleMinutes = minutes }
    tracker.countVideo = preferences.bool(forKey: "countVideo")
    tracker.awayChanged = { [weak self] in self?.updateStatus() }
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(self, name: "dayfold")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1050, height: 730),
      styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView],
      backing: .buffered, defer: false
    )
    window.title = "Dayfold"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.titlebarSeparatorStyle = .none
    // Let AppKit inset the real window controls above the sidebar logo.
    window.toolbarStyle = .unified
    window.toolbar = NSToolbar(identifier: "Dayfold")
    window.appearance = NSAppearance(named: .aqua)
    window.contentView = content
    web.frame = content.bounds
    web.autoresizingMask = [.width, .height]
    content.addSubview(web)
    window.isReleasedWhenClosed = false
    window.minSize = NSSize(width: 800, height: 540)
    window.center()
    let folder = Bundle.main.resourceURL!.appendingPathComponent("dashboard")
    web.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
    if smoke {
      DispatchQueue.main.asyncAfter(deadline: .now() + 10) { exit(2) }
      return
    }
    updates.onChange = { [weak self] in self?.refresh() }
    updates.start()
    status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    updateStatus()
    let main = NSMenu()
    let item = main.addItem(withTitle: "Dayfold", action: nil, keyEquivalent: "")
    let menu = NSMenu()
    menu.addItem(withTitle: "Settings…", action: #selector(settings), keyEquivalent: ",").target =
      self
    addUpdateItem(to: menu)
    menu.addItem(.separator())
    menu.addItem(
      withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    menu.addItem(
      withTitle: "Quit Dayfold", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    item.submenu = menu
    NSApp.mainMenu = main
    observe()
    show()
    let timer = Timer(timeInterval: 1, repeats: true) { [weak self] _ in
      guard let self else { return }
      self.tracker.sample()
      if self.window.occlusionState.contains(.visible), self.tracker.enabled { self.refresh() }
    }
    RunLoop.main.add(timer, forMode: .common)
  }

  func observe() {
    let ws = NSWorkspace.shared.notificationCenter
    ws.addObserver(
      self, selector: #selector(changed), name: NSWorkspace.didActivateApplicationNotification,
      object: nil)
    let distributed = DistributedNotificationCenter.default()
    func watch(_ center: NotificationCenter, _ name: Notification.Name, _ key: String, _ away: Bool)
    {
      _ = center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        guard let self else { return }
        if away { self.tracker.suspended.insert(key) } else { self.tracker.suspended.remove(key) }
        self.tracker.update()
        self.updateStatus()
        self.refresh()
      }
    }
    watch(ws, NSWorkspace.willSleepNotification, "sleep", true)
    watch(ws, NSWorkspace.didWakeNotification, "sleep", false)
    watch(ws, NSWorkspace.screensDidSleepNotification, "screen", true)
    watch(ws, NSWorkspace.screensDidWakeNotification, "screen", false)
    watch(ws, NSWorkspace.sessionDidResignActiveNotification, "session", true)
    watch(ws, NSWorkspace.sessionDidBecomeActiveNotification, "session", false)
    watch(distributed, .init("com.apple.screenIsLocked"), "lock", true)
    watch(distributed, .init("com.apple.screenIsUnlocked"), "lock", false)
  }
  @objc func changed() { tracker.sample() }
  @objc func settings() {
    show()
    web.evaluateJavaScript("document.querySelector('nav [data-nav=Settings]').click()")
  }
  func addUpdateItem(to menu: NSMenu) {
    menu.addItem(
      withTitle: "Check for Updates…", action: #selector(AppUpdates.check), keyEquivalent: ""
    ).target = updates
  }
  @objc func show() {
    #if TESTING
      if headlessTest {
        refresh()
        return
      }
    #endif
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    refresh()
  }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    show()
    return true
  }
  func applicationWillTerminate(_ notification: Notification) {
    tracker?.running = false
    tracker?.update()
  }
  func updateStatus() {
    guard status != nil else { return }
    let menu = NSMenu()
    menu.addItem(withTitle: "Open Dayfold", action: #selector(show), keyEquivalent: "").target =
      self
    menu.addItem(
      withTitle: tracker.running ? "Pause tracking" : "Start tracking", action: #selector(toggle),
      keyEquivalent: ""
    ).target = self
    if tracker.away {
      menu.addItem(withTitle: "Away — waiting for input", action: nil, keyEquivalent: "")
    }
    menu.addItem(.separator())
    menu.addItem(withTitle: "Settings…", action: #selector(settings), keyEquivalent: "").target =
      self
    addUpdateItem(to: menu)
    menu.addItem(.separator())
    menu.addItem(
      withTitle: "Quit Dayfold", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    status.menu = menu
    status.button?.image = NSImage(
      systemSymbolName: tracker.away
        ? "moon.zzz" : tracker.enabled ? "sun.horizon.fill" : "pause.circle",
      accessibilityDescription: "Dayfold")
    status.button?.toolTip =
      tracker.away
      ? "Dayfold is idle" : tracker.enabled ? "Dayfold is tracking" : "Dayfold is paused"
  }
  @objc func toggle() {
    errorMessage = nil
    tracker.running.toggle()
    tracker.update()
    updateStatus()
    refresh()
  }
  func refresh() {
    guard ready else { return }
    let calendar = Calendar.current
    let date = calendar.date(byAdding: .day, value: -day, to: Date())!
    let span = calendar.dateInterval(of: .day, for: date)!
    let start = Int64(span.start.timeIntervalSince1970 * 1000)
    let end = Int64(span.end.timeIntervalSince1970 * 1000)
    do {
      let payload = Payload(
        start: start, end: end, rows: try tracker.ledger.read(from: start, to: end),
        running: tracker.running, connected: tracker.connected, away: tracker.away,
        countVideo: tracker.countVideo, idleMinutes: tracker.idleMinutes,
        updates: smoke ? nil : updates.status, error: errorMessage)
      let json = try JSONEncoder().encode(payload)
      web.callAsyncJavaScript(
        "receive(JSON.parse(data))", arguments: ["data": String(decoding: json, as: UTF8.self)],
        in: nil, in: .page
      ) { [weak self] result in
        if case .failure(let err) = result {
          NSLog("Dashboard error: %@", err.localizedDescription)
          if self?.smoke == true { exit(3) }
        }
        if self?.smoke == true {
          self?.web.evaluateJavaScript("document.querySelector('.primary').textContent") {
            value, _ in
            exit((value as? String) == "Start tracking" ? 0 : 4)
          }
        }
      }
    } catch { errorMessage = error.localizedDescription }
  }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
      let data = message.body as? [String: Any], let action = data["action"] as? String
    else { return }
    do {
      switch action {
      case "layout":
        guard let regions = data["regions"] as? [[Double]],
          regions.allSatisfy({ $0.count == 4 })
        else { return }
        content.webRegions = regions.map { NSRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) }
        return
      case "day":
        ready = true
        day = min(36500, max(0, data["offset"] as? Int ?? 0))
      case "toggle":
        toggle()
        return
      case "setup": try installExtension()
      case "idleMinutes":
        guard let value = data["value"] as? Int, Inactivity.minutes.contains(value) else { return }
        preferences.set(value, forKey: action)
        tracker.idleMinutes = value
        tracker.sample()
      case "countVideo":
        guard let value = data["value"] as? Bool else { return }
        preferences.set(value, forKey: action)
        tracker.countVideo = value
        tracker.sample()
      case "automaticUpdates":
        guard let value = data["value"] as? Bool else { return }
        updates.setAutomatic(value)
      case "checkUpdates": updates.check()
      case "showHistory":
        NSWorkspace.shared.activateFileViewerSelecting([
          support.appendingPathComponent("history.sqlite")
        ])
      case "erase":
        let alert = NSAlert()
        alert.messageText = "Delete all Dayfold history?"
        alert.informativeText = "Tracking will pause. This cannot be undone."
        alert.addButton(withTitle: "Cancel")
        alert.addButton(withTitle: "Delete history")
        guard alert.runModal() == .alertSecondButtonReturn else { return }
        tracker.running = false
        tracker.update()
        updateStatus()
        try tracker.ledger.clear()
        web.evaluateJavaScript("document.querySelector('dialog').close()")
      default: return
      }
    } catch { NSAlert(error: error).runModal() }
    refresh()
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    decisionHandler(navigationAction.request.url?.isFileURL == true ? .allow : .cancel)
  }
}
let app = NSApplication.shared
let delegate = Delegate()
app.delegate = delegate
app.setActivationPolicy(delegate.smoke ? .prohibited : .regular)
#if TESTING
  startIntegrationHarness(delegate)
#endif
app.run()
