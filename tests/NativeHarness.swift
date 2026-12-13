#if TESTING
  import AppKit
  import WebKit

  // Compiled only into the isolated test application. Operate the real WebKit controls,
  // menu and local SQLite store. Only synthetic hosts and display numbers leave the fixture.
  func startIntegrationHarness(_ app: Delegate) {
    precondition(support.path.hasPrefix("/tmp/df-") && support.lastPathComponent == "Dayfold")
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
        app.status.menu?.performActionForItem(at: Int(cmd["index"]!)!)
        reply(true)
      case "hide":
        app.window.performClose(nil)
        reply(true)
      case "displays":
        reply(
          NSScreen.screens.map { screen in
            let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as! UInt32
            let b = CGDisplayBounds(id)
            return [b.minX, b.minY, b.width, b.height]
          })
      case "state":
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
          "idle": CGEventSource.secondsSinceLastEventType(
            .combinedSessionState, eventType: .init(rawValue: UInt32.max)!) >= 300,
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
          "({title:document.querySelector('h1').innerText,dialog:!!document.querySelector('dialog[open]'),buttons:[...document.querySelectorAll('button')].map(e=>e.innerText),metrics:[...document.querySelectorAll('.metrics strong')].map(e=>e.innerText)})"
        ) { value, _ in reply(value ?? [:]) }
      default: reply(false)
      }
    }
    RunLoop.main.add(timer, forMode: .common)
    RunLoop.main.add(timer, forMode: .modalPanel)
  }
#endif
