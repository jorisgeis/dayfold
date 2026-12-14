import CoreGraphics
import Foundation
import SQLite3

@main struct CoreTests {
  static func inactivityTests(_ editor: Activity) throws {
    let db = try Ledger(":memory:")
    let browser = Activity(app: "Helium", site: "work.example", display: "Display 2", kind: "focus")
    var idle = Inactivity()
    // Five seconds of work, then an unattended foreground change, then AFK.
    for t in 0...65 {
      let now = Int64(t * 1000)
      let cutoff = idle.observe(at: now, seconds: Double(max(0, t - 5)), limit: 1, watching: false)
      if let cutoff {
        precondition(t == 65 && cutoff == 5000)
        try db.endForInactivity(since: cutoff, at: now)
      }
      try db.observe(idle.away ? nil : (t < 11 ? editor : browser), at: now)
      if t == 64 { precondition(!idle.away) }
    }
    precondition(idle.away)
    let spans = try db.read(from: 0, to: 100_000)
    precondition(spans.count == 1 && spans[0].to == 5000 && spans[0].value == editor)
    // Autoplay and changing the idle preference can't wake an absent user.
    _ = idle.observe(at: 66_000, seconds: 61, limit: 10, watching: true)
    precondition(idle.away)
    _ = idle.observe(at: 67_000, seconds: 0.1, limit: 1, watching: false)
    precondition(!idle.away)
    try db.observe(editor, at: 67_000)
    try db.observe(editor, at: 68_000)
    try db.observe(nil, at: 69_000)
    let back = try db.read(from: 0, to: 100_000)
    precondition(back.count == 2 && back[1].from == 67_000 && back[1].to == 69_000)
    // An earlier run, even one at a later clock time, must never be edited.
    try db.observe(browser, at: 500)
    try db.observe(browser, at: 700)
    try db.endForInactivity(since: 0, at: 800)
    try db.observe(editor, at: 75_000)
    try db.observe(editor, at: 76_000)
    try db.endForInactivity(since: 0, at: 90_000)
    try db.observe(browser, at: 90_000)
    try db.observe(browser, at: 91_000)
    try db.endForInactivity(since: 0, at: 92_000)
    let kept = try db.read(from: 0, to: 100_000)
    precondition(kept.map { $0.to } == [5000, 69_000, 76_000])
    // The video exception is explicit and ends when playback stops.
    var video = Inactivity()
    _ = video.observe(at: 100_000, seconds: 90, limit: 1, watching: true)
    precondition(!video.away)
    let stopped = video.observe(at: 101_000, seconds: 91, limit: 1, watching: false)
    precondition(stopped == 100_000 && video.away)
    for limit in Inactivity.minutes {
      var boundary = Inactivity()
      let end = Int64(limit * 60_000)
      _ = boundary.observe(
        at: end - 1, seconds: Double(limit * 60) - 0.001, limit: limit, watching: false)
      precondition(!boundary.away)
      let cutoff = boundary.observe(
        at: end, seconds: Double(limit * 60), limit: limit, watching: false)
      precondition(cutoff == 0 && boundary.away)
    }
    var between = Inactivity()
    _ = between.observe(at: 59_800, seconds: 59.8, limit: 1, watching: false)
    let cutoff = between.observe(at: 60_500, seconds: 0.25, limit: 1, watching: false)
    precondition(cutoff == 0 && !between.away)
    print(
      "Passed AFK cutoff, automatic return, video opt-in, timeout boundaries and history isolation")
  }

  static func main() throws {
    let screens = [
      CGRect(x: 0, y: 0, width: 1680, height: 1000),
      CGRect(x: -1440, y: 0, width: 1440, height: 900),
      CGRect(x: 0, y: -1080, width: 1920, height: 1080),
    ]
    let owner = "net.imput.helium"
    let editor = classify(
      app: "Editor", frame: screens[0], screens: screens, report: nil, idle: false)
    precondition(editor == Activity(app: "Editor", site: "", display: "Display 1", kind: "focus"))
    precondition(
      classify(app: "Editor", frame: screens[0], screens: [], report: nil, idle: false) == nil)
    precondition(
      classify(app: "Editor", frame: screens[0], screens: screens, report: nil, idle: true) == nil)
    func selected(_ pages: [Page], idle: Bool = false) -> Activity? {
      classify(
        app: "Helium", frame: screens[0], screens: screens,
        report: Snapshot(browser: owner, pages: pages, sent: 0), idle: idle)
    }
    // Older extensions can still send background windows. None may produce a
    // website visit or keep the foreground session alive while the Mac is idle.
    let other = Page(
      domain: "other.example", focused: false, x: -1440, y: 0, w: 1440, h: 900, video: true)
    var selectedPage = Page(
      domain: "work.example", focused: true, x: 0, y: -1080, w: 1920, h: 1080, video: false)
    precondition(selected([other])?.site == "")
    precondition(selected([other], idle: true) == nil)
    precondition(selected([other, selectedPage])?.site == "work.example")
    precondition(selected([other, selectedPage])?.display == "Display 3")
    precondition(selected([other, selectedPage], idle: true) == nil)
    selectedPage.video = true
    precondition(selected([other, selectedPage], idle: true) == nil)
    try inactivityTests(editor!)
    let db = try Ledger(":memory:")
    try db.observe(editor, at: 0)
    try db.observe(editor, at: 1000)
    try db.observe(editor, at: 1567)
    try db.observe(nil, at: 2023)
    let rows = try db.read(from: 0, to: 5000)
    precondition(rows.count == 1 && rows[0].to == 2023)
    let midnight = try db.read(from: 1500, to: 2000)
    precondition(midnight.count == 1 && midnight[0].from == 1500 && midnight[0].to == 2000)
    try db.observe(editor, at: 3000)
    try db.observe(editor, at: 183000)
    try db.observe(nil, at: 184000)
    let gap = try db.read(from: 3000, to: 200000)
    precondition(gap.count == 1 && gap[0].from == 183000 && gap[0].to == 184000)
    try db.clear()
    let empty = try db.read(from: 0, to: 200000)
    precondition(empty.isEmpty)
    // A rapid hostname change and a wall-clock rewind must not smear past intervals.
    let first = Activity(app: "Helium", site: "first.example", display: "Display 1", kind: "focus")
    let next = Activity(app: "Helium", site: "next.example", display: "Display 1", kind: "focus")
    try db.observe(first, at: 20000)
    try db.observe(next, at: 20333)
    try db.observe(next, at: 20999)
    try db.observe(first, at: 10000)
    try db.observe(nil, at: 10500)
    let changes = try db.read(from: 0, to: 21000)
    precondition(changes.map { $0.to - $0.from } == [500, 333, 666])
    precondition(
      changes.map { $0.value.site } == ["first.example", "first.example", "next.example"])
    try db.clear()
    // An ordinary tab change on the same host can change playback but
    // must not split foreground time. An internal page must split it.
    var tab = Page(
      domain: "www.youtube.com", focused: true, x: 0, y: 0, w: 1024, h: 800, video: true)
    try db.observe(selected([tab]), at: 0)
    tab.video = false
    try db.observe(selected([tab]), at: 437)
    tab.video = true
    try db.observe(selected([tab]), at: 1600)
    try db.observe(selected([]), at: 2111)
    try db.observe(selected([tab]), at: 2200)
    try db.observe(nil, at: 3500)
    let visits = try db.read(from: 0, to: 4000)
    precondition(visits.map { $0.value.site } == ["www.youtube.com", "", "www.youtube.com"])
    precondition(visits.map { $0.to - $0.from } == [2111, 89, 1300])
    // A real legacy database must remain intact while its obsolete sessions are hidden.
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appendingPathComponent("history.sqlite").path
    do {
      let legacy = try Ledger(file)
      for (i, kind) in ["side", "focus", "playback"].enumerated() {
        let start = Int64(i * 1000)
        try legacy.observe(
          Activity(app: "Helium", site: "sample.example", display: "Display 1", kind: kind),
          at: start)
        try legacy.observe(nil, at: start + 900)
      }
    }
    let reopened = try Ledger(file)
    let history = try reopened.read(from: 0, to: 5000)
    precondition(history.count == 1 && history[0].from == 1000 && history[0].to == 1900)
    var raw: OpaquePointer?
    precondition(sqlite3_open_v2(file, &raw, SQLITE_OPEN_READONLY, nil) == SQLITE_OK)
    defer { sqlite3_close(raw) }
    var query: OpaquePointer?
    precondition(
      sqlite3_prepare_v2(raw, "SELECT COUNT(*) FROM spans", -1, &query, nil) == SQLITE_OK)
    defer { sqlite3_finalize(query) }
    precondition(sqlite3_step(query) == SQLITE_ROW && sqlite3_column_int(query, 0) == 3)
    print(
      "Passed foreground-only tracking across three displays, strict idle detection and legacy reports"
    )
    print(
      "Passed same-site continuity, internal pages, rapid changes, clock rewind, sleep gap, midnight clipping and deletion"
    )
    print("Passed SQLite restart and legacy history filtering without removing any records")
  }
}
