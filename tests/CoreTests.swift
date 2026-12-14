import CoreGraphics
import Foundation
import SQLite3

@main struct CoreTests {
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
    precondition(selected([other, selectedPage], idle: true)?.site == "work.example")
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
      "Passed foreground-only tracking across three displays, focused video idle protection and legacy reports"
    )
    print(
      "Passed same-site continuity, internal pages, rapid changes, clock rewind, sleep gap, midnight clipping and deletion"
    )
    print("Passed SQLite restart and legacy history filtering without removing any records")
  }
}
