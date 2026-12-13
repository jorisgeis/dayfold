import CoreGraphics
import Foundation
import SQLite3

struct Player: Codable {
  var x, y, w, h: Double
  var rect: CGRect { CGRect(x: x, y: y, width: w, height: h) }
}
struct Page: Codable {
  var domain: String
  var focused: Bool
  var x, y, w, h: Double
  var video: Bool
  var player: Player? = nil
  var rect: CGRect { CGRect(x: x, y: y, width: w, height: h) }
}
struct Snapshot: Codable {
  var browser: String
  var pages: [Page]
  var sent: Double
}
struct Window {
  let owner: String
  let frame: CGRect
  var area: CGFloat { frame.width * frame.height }
}
struct Activity: Codable, Equatable {
  let app, site, display, kind: String
}
struct Span: Codable {
  var from, to: Int64
  var value: Activity
}
func milliseconds() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }

func displayFor(_ frame: CGRect, _ screens: [CGRect]) -> Int? {
  let scores = screens.map { frame.intersection($0).area }
  guard let best = scores.max(), best > 0 else { return nil }
  return scores.firstIndex(of: best)
}
extension CGRect {
  var area: CGFloat { isNull ? 0 : width * height }
}

// Match the selected browser window, then estimate coverage using the front-to-back window list.
func visible(_ page: Page, owner: String, windows: [Window], screen: CGRect) -> Bool {
  let bounds = page.rect.intersection(screen)
  guard bounds.area > 0,
    let index = windows.firstIndex(where: {
      $0.owner == owner && $0.frame.intersection(page.rect).area > page.rect.area * 0.75
        && $0.frame.area < page.rect.area * 1.35
    })
  else { return false }
  func mostlyVisible(_ bounds: CGRect) -> Bool {
    guard bounds.area > 0 else { return false }
    var covered = 0
    for i in 0..<10 {
      for j in 0..<10 {
        let p = CGPoint(
          x: bounds.minX + (Double(i) + 0.5) * bounds.width / 10,
          y: bounds.minY + (Double(j) + 0.5) * bounds.height / 10)
        if windows[..<index].contains(where: { $0.frame.contains(p) }) { covered += 1 }
      }
    }
    return covered < 50
  }
  guard mostlyVisible(bounds) else { return false }
  guard let player = page.player else { return true }
  let clipped = player.rect.intersection(bounds)
  return clipped.area >= player.rect.area * 0.5 && mostlyVisible(clipped)
}

func classify(
  app: String, owner: String, windows: [Window], screens: [CGRect],
  reports: [Snapshot], idle: Bool
) -> [String: Activity] {
  guard !screens.isEmpty, !app.isEmpty else { return [:] }
  let focus = reports.first { $0.browser == owner }?.pages.first { $0.focused }
  let front = windows.first { $0.owner == owner }?.frame
  let current = (focus?.rect ?? front).flatMap { displayFor($0, screens) }
  var result = [String: Activity]()
  func label(_ i: Int?) -> String { i.map { "Display \($0 + 1)" } ?? "Unknown" }
  if !idle || focus?.video == true {
    result["focus"] = Activity(
      app: app, site: focus?.domain ?? "", display: label(current), kind: "focus")
  }
  for report in reports {
    for page in report.pages where page.video && !page.domain.isEmpty {
      guard let d = displayFor(page.rect, screens), let primary = current, d != primary,
        !(report.browser == owner && page.focused),
        visible(page, owner: report.browser, windows: windows, screen: screens[d])
      else { continue }
      let key = "video-\(d)"
      if result[key] == nil {
        result[key] = Activity(
          app: report.browser, site: page.domain, display: label(d),
          kind: result["focus"] == nil ? "playback" : "side")
      }
    }
  }
  return result
}

final class Ledger {
  private var db: OpaquePointer?
  private var last: Int64?
  private var active = [String: (Activity, Int64)]()
  private let encoder = JSONEncoder()
  enum Failure: Error { case database(String) }
  private func failure() -> Failure { .database(String(cString: sqlite3_errmsg(db))) }
  private func run(_ sql: String) throws {
    if sqlite3_exec(db, sql, nil, nil, nil) != SQLITE_OK { throw failure() }
  }
  init(_ path: String) throws {
    guard sqlite3_open(path, &db) == SQLITE_OK else { throw failure() }
    try run(
      """
      PRAGMA secure_delete=ON;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS spans(id INTEGER PRIMARY KEY, start INTEGER, end INTEGER, activity TEXT);
      CREATE INDEX IF NOT EXISTS ends ON spans(end);
      """)
  }
  deinit { sqlite3_close(db) }

  func observe(_ next: [String: Activity], at now: Int64) throws {
    guard last != now || next != active.mapValues({ $0.0 }) else { return }
    let continuous = last.map { now >= $0 && now - $0 <= 2500 } ?? false
    var updated = [String: (Activity, Int64)]()
    try run("BEGIN IMMEDIATE")
    do {
      if continuous && !active.isEmpty {
        let ids = active.values.map { String($0.1) }.joined(separator: ",")
        try run("UPDATE spans SET end=\(now) WHERE id IN (\(ids))")
      }
      for (lane, value) in next {
        if continuous, let old = active[lane], old.0 == value {
          updated[lane] = old
          continue
        }
        var stmt: OpaquePointer?
        guard
          sqlite3_prepare_v2(
            db, "INSERT INTO spans(start,end,activity) VALUES(?,?,?)", -1, &stmt, nil) == SQLITE_OK
        else { throw failure() }
        defer { sqlite3_finalize(stmt) }
        sqlite3_bind_int64(stmt, 1, now)
        sqlite3_bind_int64(stmt, 2, now)
        let json = String(decoding: try encoder.encode(value), as: UTF8.self)
        let status = json.withCString { ptr -> Int32 in
          sqlite3_bind_text(stmt, 3, ptr, -1, nil)
          return sqlite3_step(stmt)
        }
        guard status == SQLITE_DONE else { throw failure() }
        updated[lane] = (value, sqlite3_last_insert_rowid(db))
      }
      try run("COMMIT")
      active = updated
      last = now
    } catch {
      try? run("ROLLBACK")
      throw error
    }
  }

  func read(from: Int64, to: Int64) throws -> [Span] {
    var stmt: OpaquePointer?
    guard
      sqlite3_prepare_v2(
        db,
        "SELECT start,end,activity FROM spans WHERE end>? AND start<? AND end>start ORDER BY start",
        -1, &stmt, nil) == SQLITE_OK
    else { throw failure() }
    defer { sqlite3_finalize(stmt) }
    sqlite3_bind_int64(stmt, 1, from)
    sqlite3_bind_int64(stmt, 2, to)
    var spans = [Span]()
    while true {
      let status = sqlite3_step(stmt)
      if status == SQLITE_DONE { return spans }
      guard status == SQLITE_ROW, let raw = sqlite3_column_text(stmt, 2) else { throw failure() }
      let value = try JSONDecoder().decode(Activity.self, from: Data(String(cString: raw).utf8))
      spans.append(
        Span(
          from: max(from, sqlite3_column_int64(stmt, 0)),
          to: min(to, sqlite3_column_int64(stmt, 1)), value: value))
    }
  }
  func clear() throws {
    try run("DELETE FROM spans")
    last = nil
    active.removeAll()
    try run("PRAGMA wal_checkpoint(TRUNCATE)")
  }
}
