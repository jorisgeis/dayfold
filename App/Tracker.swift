import AppKit

func frontWindow(_ app: NSRunningApplication, screens: [CGRect]) -> CGRect? {
  guard
    let list = CGWindowListCopyWindowInfo(
      [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]
  else { return nil }
  for info in list {
    guard info[kCGWindowOwnerPID as String] as? Int32 == app.processIdentifier,
      let layer = info[kCGWindowLayer as String] as? Int,
      let bounds = info[kCGWindowBounds as String] as? [String: Any],
      let frame = CGRect(dictionaryRepresentation: bounds as CFDictionary),
      frame.width > 40, frame.height > 40, (info[kCGWindowAlpha as String] as? Double ?? 1) > 0.1
    else { continue }
    // Games can present a full-screen window above the normal window layer.
    if layer == 0
      || (layer > 0 && screens.contains { frame.intersection($0).area >= 0.9 * $0.area })
    {
      return frame
    }
  }
  return nil
}

struct Foreground {
  let name: String
  let bundleIdentifier: String?
  let frame: ([CGRect]) -> CGRect?

  static func current() -> Foreground? {
    guard let app = NSWorkspace.shared.frontmostApplication else { return nil }
    return Foreground(name: app.localizedName ?? "Unknown", bundleIdentifier: app.bundleIdentifier)
    {
      frontWindow(app, screens: $0)
    }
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
  private var last: Activity?
  private var tick: Int64 = 0
  var connected: Bool { !reports.isEmpty }
  var failure: ((Error) -> Void)?
  var enabled: Bool { running && suspended.isEmpty }
  var foreground = Foreground.current
  var inputAge: () -> TimeInterval = {
    CGEventSource.secondsSinceLastEventType(
      .hidSystemState, eventType: .init(rawValue: UInt32.max)!)
  }
  private var inactivity = Inactivity()
  var away: Bool { inactivity.away }
  var awayChanged: (() -> Void)?
  var idleMinutes = 5
  var countVideo = false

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
    last = nil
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
    let wasAway = away
    var next: Activity?
    var cutoff: Int64?
    if enabled {
      reports = reports.filter { abs(Double(now) / 1000 - $0.value.sent) < 2.5 }
      let front = foreground()
      let report = front?.bundleIdentifier.flatMap { reports[$0] }
      let watching = countVideo && report?.pages.first(where: { $0.focused })?.video == true
      cutoff = inactivity.observe(
        at: now, seconds: inputAge(), limit: idleMinutes, watching: watching)
      if !away, let front {
        let screens = NSScreen.screens.compactMap { screen -> CGRect? in
          guard
            let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32
          else { return nil }
          return CGDisplayBounds(id)
        }
        next = classify(
          app: front.name, frame: front.frame(screens),
          screens: screens, report: report, idle: away)
      }
    } else {
      inactivity = Inactivity()
    }
    guard
      force || cutoff != nil || wasAway != away || next != last || now - tick >= 850 || now < tick
    else { return }
    do {
      if let cutoff { try ledger.endForInactivity(since: cutoff, at: now) }
      try ledger.observe(next, at: now)
      last = next
      tick = now
      if wasAway != away { awayChanged?() }
    } catch { stop(error) }
  }
}
