import AppKit

func windowList() -> [Window] {
  guard
    let list = CGWindowListCopyWindowInfo(
      [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
  else { return [] }
  var owners = [Int32: String]()
  return list.compactMap { info in
    guard info[kCGWindowLayer as String] as? Int == 0,
      let pid = info[kCGWindowOwnerPID as String] as? Int32,
      let bounds = info[kCGWindowBounds as String] as? [String: Any],
      let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary),
      frame.width > 40, frame.height > 40, (info[kCGWindowAlpha as String] as? Double ?? 1) > 0.1
    else { return nil }
    if owners[pid] == nil {
      owners[pid] = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier ?? String(pid)
    }
    return Window(owner: owners[pid]!, frame: frame)
  }
}

final class Tracker {
  let ledger: Ledger
  var running = false
  var suspended = Set<String>()
  private var receiver: Receiver?
  private var processActivity: NSObjectProtocol?
  private func deactivate() {
    receiver = nil
    reports.removeAll()
    if let processActivity { ProcessInfo.processInfo.endActivity(processActivity) }
    processActivity = nil
  }
  private var reports = [String: Snapshot]()
  private var last = [String: Activity]()
  private var tick: Int64 = 0
  var connected: Bool { !reports.isEmpty }
  var failure: ((Error) -> Void)?
  var enabled: Bool { running && suspended.isEmpty }
  init(inMemory: Bool = false) throws {
    if inMemory {
      ledger = try Ledger(":memory:")
      return
    }
    let fm = FileManager.default
    try fm.createDirectory(
      at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    ledger = try Ledger(support.appendingPathComponent("history.sqlite").path)
  }
  func update() {
    do {
      if enabled && receiver == nil {
        receiver = try Receiver { [weak self] data in self?.accept(data) }
        processActivity = ProcessInfo.processInfo.beginActivity(
          options: .userInitiatedAllowingIdleSystemSleep,
          reason: "Measure foreground sessions while the dashboard is closed")
      }
      if !enabled { deactivate() }
      sample(force: true)
    } catch { stop(error) }
  }
  private func stop(_ error: Error) {
    running = false
    deactivate()
    last.removeAll()
    failure?(error)
  }
  private func accept(_ data: Data) {
    guard enabled, let report = try? JSONDecoder().decode(Snapshot.self, from: data),
      browserFolders[report.browser] != nil,
      abs(Date().timeIntervalSince1970 - report.sent) < 2,
      report.pages.allSatisfy({
        $0.w > 0 && $0.h > 0 && $0.domain.count <= 255 && !$0.domain.contains("/")
      })
    else { return }
    reports[report.browser] = report
    sample()
  }
  func sample(force: Bool = false) {
    if !enabled && !force { return }
    let now = milliseconds()
    var next = [String: Activity]()
    if enabled, let front = NSWorkspace.shared.frontmostApplication {
      reports = reports.filter { abs(Double(now) / 1000 - $0.value.sent) < 2.5 }
      let screens = NSScreen.screens.compactMap { screen -> CGRect? in
        guard let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32
        else { return nil }
        return CGDisplayBounds(id)
      }
      let idle =
        CGEventSource.secondsSinceLastEventType(
          .combinedSessionState, eventType: .init(rawValue: UInt32.max)!) >= 300
      next = classify(
        app: front.localizedName ?? "Unknown",
        owner: front.bundleIdentifier ?? String(front.processIdentifier),
        windows: windowList(), screens: screens, reports: Array(reports.values), idle: idle)
    }
    guard force || next != last || now - tick >= 850 || now < tick else { return }
    do {
      try ledger.observe(next, at: now)
      last = next
      tick = now
    } catch { stop(error) }
  }
}
