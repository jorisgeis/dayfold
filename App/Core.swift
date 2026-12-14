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

// Only the age of the last input is needed. A short gap still counts as reading
// time. Once the limit is reached, the entire unconfirmed tail is idle.
struct Inactivity {
  static let minutes = [1, 2, 5, 10, 15, 30]
  private(set) var away = false
  private var lastPresence: Int64?
  private var lastSample: Int64?

  mutating func observe(
    at now: Int64, seconds: TimeInterval, limit: Int, watching: Bool
  ) -> Int64? {
    let age = seconds.isFinite ? min(86_400, max(0, seconds)) : 86_400
    let input = now - Int64((age * 1000).rounded())
    let threshold = Int64(limit) * 60_000
    let previous = lastSample
    lastSample = now
    if let previous, now < previous { lastPresence = nil }
    if away {
      // Neither autoplay nor a longer timeout should wake an idle session.
      guard let previous, input >= previous - 1, age < Double(limit * 60) else { return nil }
      away = false
      lastPresence = input
      return nil
    }
    if watching {
      lastPresence = now
      return nil
    }
    let confirmed = lastPresence
    lastPresence = max(confirmed ?? input, input)
    if age >= Double(limit * 60) {
      away = true
      return lastPresence
    }
    // Input can resume just after the threshold, between two timer ticks.
    if let confirmed, input - confirmed >= threshold { return confirmed }
    return nil
  }
}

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
  guard !screens.isEmpty, !app.isEmpty, !idle else { return nil }
  let display = (tab?.rect ?? frame()).flatMap { displayFor($0, screens) }
  return Activity(
    app: app, site: tab?.domain ?? "", display: display.map { "Display \($0 + 1)" } ?? "Unknown",
    kind: "focus")
}

final class Ledger {
  private var db: OpaquePointer?
  private var last: Int64?
  private var active: (value: Activity, id: Int64)?
  private var firstContinuousID: Int64?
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

  private func isContinuous(at now: Int64) -> Bool {
    last.map { now >= $0 && now - $0 <= 2500 } ?? false
  }

  func observe(_ next: Activity?, at now: Int64) throws {
    if next == nil && active == nil { return }
    guard last != now || next != active?.value else { return }
    let continuous = isContinuous(at: now)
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
      if !continuous || active == nil || updated == nil { firstContinuousID = updated?.id }
      active = updated
      last = now
    } catch {
      try? run("ROLLBACK")
      throw error
    }
  }

  // Only modify this recorder's continuous run. A clock rewind, earlier
  // launch, sleep gap or manual pause must never trim a previous session.
  func endForInactivity(since cutoff: Int64, at now: Int64) throws {
    guard isContinuous(at: now), let first = firstContinuousID, let current = active else { return }
    let range = "id BETWEEN \(first) AND \(current.id)"
    try run("BEGIN IMMEDIATE")
    do {
      try run("DELETE FROM spans WHERE \(range) AND start>=\(cutoff)")
      try run("UPDATE spans SET end=\(cutoff) WHERE \(range) AND end>\(cutoff)")
      try run("COMMIT")
      active = nil
      firstContinuousID = nil
      last = nil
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
    firstContinuousID = nil
    try run("PRAGMA wal_checkpoint(TRUNCATE)")
  }
}
