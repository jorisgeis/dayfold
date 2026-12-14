#if TESTING
  import AppKit
  import WebKit

  let headlessTest = ProcessInfo.processInfo.environment["DAYFOLD_HEADLESS"] == "1"

  // Compiled only into the isolated test application. Operate the real WebKit controls,
  // menu and local SQLite store. Only synthetic hosts and display numbers leave the fixture.
  func startIntegrationHarness(_ app: Delegate) {
    precondition(support.path.hasPrefix("/tmp/df-") && support.lastPathComponent == "Dayfold")
    if headlessTest { NSApp.setActivationPolicy(.prohibited) }
    // Headless Helium has no macOS window. Supply the foreground identity and
    // use its actual extension, browser window selection, native host and ledger.
    func foreground(browser: Bool) {
      app.tracker.foreground = {
        Foreground(
          name: browser ? "Helium" : "Dayfold",
          bundleIdentifier: browser ? "net.imput.helium" : "local.dayfold.integration"
        ) { $0.first }
      }
      app.tracker.sample()
    }
    let input = support.appendingPathComponent("command.json")
    let output = support.appendingPathComponent("reply.json")
    func reply(_ value: Any) {
      try! JSONSerialization.data(withJSONObject: ["result": value]).write(
        to: output, options: .atomic)
    }
    let timer = Timer(timeInterval: 0.05, repeats: true) { _ in
      guard app.ready, let data = try? Data(contentsOf: input),
        let cmd = try? JSONDecoder().decode([String: String].self, from: data)
      else { return }
      try? FileManager.default.removeItem(at: input)
      switch cmd["action"] {
      case "menu":
        let menu = app.status.menu!
        let index =
          cmd["index"] == "quit" ? menu.indexOfItem(withTitle: "Quit Dayfold") : Int(cmd["index"]!)!
        menu.performActionForItem(at: index)
        reply(true)
      case "hide":
        if headlessTest { foreground(browser: true) }
        app.window.performClose(nil)
        reply(true)
      case "compact":
        app.window.setContentSize(app.window.minSize)
        reply(app.content.bounds.size == app.window.minSize)
      case "window":
        let window = app.window!
        let content = app.content
        let buttons: [NSWindow.ButtonType] = [.closeButton, .miniaturizeButton, .zoomButton]
        let controls = buttons.compactMap { window.standardWindowButton($0) }
        let width = content.bounds.width
        let height = content.bounds.height
        func hit(_ x: CGFloat, _ y: CGFloat) -> NSView? {
          content.superview?.hitTest(content.convert(NSPoint(x: x, y: y), to: nil))
        }
        // Check the top margin, title, header gap, brand and empty sidebar.
        let drag = [
          hit(width / 2, 14), hit(245, 45), hit(width / 2, 55), hit(70, 74), hit(80, height - 108),
        ]
        let web = [hit(width - 95, 45), hit(70, 133), hit(width / 2, 130), hit(80, height - 36)]
        reply([
          "fullSize": window.styleMask.contains(.fullSizeContentView)
            && app.web.frame == content.bounds,
          "transparent": window.titlebarAppearsTransparent && window.titleVisibility == .hidden
            && window.titlebarSeparatorStyle == .none,
          "buttons": controls.filter { !$0.isHiddenOrHasHiddenAncestor && $0.isEnabled }.count,
          "draggable": window.isMovable && content.acceptsFirstMouse(for: nil)
            && drag.allSatisfy { $0 === content },
          "interactive": web.allSatisfy { $0?.isDescendant(of: app.web) == true },
        ])
      case "idle":
        if headlessTest, !app.tracker.running { foreground(browser: false) }
        let value = cmd["value"] == "true"
        app.tracker.inputAge = { value ? 600 : 0 }
        app.tracker.sample()
        app.refresh()
        reply(value)
      case "timeout":
        app.web.callAsyncJavaScript(
          """
          const field = document.querySelector('[data-action="idleMinutes"]')
          field.value = minutes
          field.dispatchEvent(new Event('change', {bubbles:true}))
          return field.value
          """, arguments: ["minutes": cmd["value"]!], in: nil, in: .page
        ) { result in reply((try? result.get()) as? String ?? "") }
      case "primary":
        if headlessTest { foreground(browser: false) }
        let frame = NSScreen.screens[0].visibleFrame
        app.window.setFrameOrigin(NSPoint(x: frame.minX + 30, y: frame.minY + 30))
        app.show()
        reply(true)
      case "displays":
        reply(
          NSScreen.screens.map { screen in
            let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as! UInt32
            let b = CGDisplayBounds(id)
            return [b.minX, b.minY, b.width, b.height]
          })
      case "state":
        let updates = MainActor.assumeIsolated { app.updates.status }
        let rows = try! app.tracker.ledger.read(from: 0, to: milliseconds() + 1)
        let events = rows.map { r -> [String: Any] in
          let site = r.value.site
          return [
            "from": r.from, "to": r.to, "site": site.hasSuffix(".example") ? site : "",
            "kind": r.value.kind, "display": r.value.display,
            "app": r.value.app.contains("Dayfold")
              ? "Dayfold" : r.value.app == "Helium" ? "Helium" : "other",
          ]
        }
        reply([
          "rows": events, "connected": app.tracker.connected, "running": app.tracker.running,
          "visible": app.window.isVisible, "day": app.day, "error": app.errorMessage ?? "",
          "idle": app.tracker.away, "minutes": app.tracker.idleMinutes,
          "status": app.status.button?.toolTip ?? "",
          "canCheck": updates.canCheck,
          "automatic": updates.automatic,
          "countVideo": app.tracker.countVideo,
          "heliumInFront": app.tracker.foreground()?.bundleIdentifier == "net.imput.helium",
        ])
      case "alert":
        guard let window = NSApp.modalWindow else {
          reply(false)
          return
        }
        func press(_ parent: NSView) -> Bool {
          for child in parent.subviews {
            if let button = child as? NSButton, button.title == cmd["title"] {
              button.performClick(nil)
              return true
            }
            if press(child) { return true }
          }
          return false
        }
        reply(press(window.contentView!))
      case "click":
        app.web.callAsyncJavaScript(
          "const b=document.querySelector(selector); if(!b||b.disabled)return false; b.click();return true",
          arguments: ["selector": cmd["selector"]!], in: nil, in: .page
        ) { result in
          reply((try? result.get()) as? Bool ?? false)
        }
      case "view":
        app.web.evaluateJavaScript(
          """
          ({title:document.querySelector('h1').innerText,
            dialog:!!document.querySelector('dialog[open]'),
            buttons:[...document.querySelectorAll('button')].map(e=>e.innerText),
            metrics:[...document.querySelectorAll('section .metrics strong')].map(e=>e.innerText),
            labels:[...document.querySelectorAll('section .metrics .label')].map(e=>e.innerText)})
          """
        ) { value, _ in reply(value ?? [:]) }
      default: reply(false)
      }
    }
    RunLoop.main.add(timer, forMode: .common)
    RunLoop.main.add(timer, forMode: .modalPanel)
  }
#endif
