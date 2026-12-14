import CoreGraphics
import Foundation
import SQLite3

struct Page: Codable {
  var domain: String
  var focused: Bool
  var x, y, w, h: Double
  var video: Bool
  var rect: CGRect { CGRect(x: x, y: y, width: w, height: h) }
}
struct Snapshot: Codable {
  var browser: String
  var pages: [Page]
  var sent: Double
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

// A previous version of the extension may still send several pages.
func classify(
  app: String, frame: @autoclosure () -> CGRect?, screens: [CGRect],
  report: Snapshot?, idle: Bool
) -> Activity? {
  let tab = report?.pages.first { $0.focused }
  guard !screens.isEmpty, !app.isEmpty, !idle || tab?.video == true else { return nil }
  let display = (tab?.rect ?? frame()).flatMap { displayFor($0, screens) }
  return Activity(
    app: app, site: tab?.domain ?? "", display: display.map { "Display \($0 + 1)" } ?? "Unknown",
    kind: "focus")
}

final class Ledger {
  private var db: OpaquePointer?
  private var last: Int64?
  private var active: (value: Activity, id: Int64)?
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

  func observe(_ next: Activity?, at now: Int64) throws {
    guard last != now || next != active?.value else { return }
    let continuous = last.map { now >= $0 && now - $0 <= 2500 } ?? false
    var updated: (value: Activity, id: Int64)?
    try run("BEGIN IMMEDIATE")
    do {
      if continuous, let active {
        try run("UPDATE spans SET end=\(now) WHERE id=\(active.id)")
        if next == active.value { updated = active }
      }
      if let value = next, updated == nil {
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
        updated = (value, sqlite3_last_insert_rowid(db))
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
      // Preserve older records on disk. Only return foreground sessions to the dashboard.
      guard value.kind == "focus" else { continue }
      spans.append(
        Span(
          from: max(from, sqlite3_column_int64(stmt, 0)),
          to: min(to, sqlite3_column_int64(stmt, 1)), value: value))
    }
  }
  func clear() throws {
    try run("DELETE FROM spans")
    last = nil
    active = nil
    try run("PRAGMA wal_checkpoint(TRUNCATE)")
  }
}
