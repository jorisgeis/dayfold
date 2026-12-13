import CoreGraphics
import Foundation

@main struct CoreTests {
  static func main() throws {
    let screens = [
      CGRect(x: 0, y: 0, width: 1680, height: 1000),
      CGRect(x: -1440, y: 0, width: 1440, height: 900),
      CGRect(x: 0, y: -1080, width: 1920, height: 1080),
    ]
    let owner = "net.imput.helium"
    let windows = [
      Window(owner: "editor", frame: screens[0]), Window(owner: owner, frame: screens[1]),
      Window(owner: owner, frame: screens[2]),
    ]
    var pages = [
      Page(domain: "video.example", focused: false, x: -1440, y: 0, w: 1440, h: 900, video: true),
      Page(domain: "second.example", focused: false, x: 0, y: -1080, w: 1920, h: 1080, video: true),
    ]
    func activity(_ idle: Bool = false, _ covering: [Window] = [], _ browser: Bool = false)
      -> [String: Activity]
    {
      classify(
        app: browser ? "Helium" : "Editor", owner: browser ? owner : "editor",
        windows: covering + windows, screens: screens,
        reports: [Snapshot(browser: owner, pages: pages, sent: 0)], idle: idle)
    }
    let all = activity()
    precondition(all.count == 3 && all["focus"]?.display == "Display 1")
    precondition(all["video-1"]?.site == "video.example" && all["video-2"]?.kind == "side")
    precondition(activity(true)["video-2"]?.kind == "playback" && activity(true)["focus"] == nil)
    precondition(activity(false, [Window(owner: "other", frame: screens[1])]).count == 2)
    let smallCover = Window(owner: "other", frame: CGRect(x: -1440, y: 0, width: 400, height: 300))
    precondition(activity(false, [smallCover]).count == 3)
    pages[0].player = Player(x: -1440, y: 0, w: 400, h: 300)
    precondition(activity(false, [smallCover]).count == 2)
    pages[0].video = false
    precondition(activity().count == 2)
    pages[0].focused = true
    precondition(activity(false, [], true)["focus"]?.site == "video.example")
    pages[0].video = true
    precondition(activity(true, [], true).count == 2)
    precondition(activity(true, [], true)["video-1"] == nil)
    // A selected video that shares the primary screen is never counted on the side.
    pages = [
      Page(domain: "same.example", focused: false, x: 0, y: 0, w: 1680, h: 1000, video: true)
    ]
    let same = classify(
      app: "Editor", owner: "editor", windows: [Window(owner: owner, frame: screens[0])] + windows,
      screens: screens, reports: [Snapshot(browser: owner, pages: pages, sent: 0)], idle: false)
    precondition(same.count == 1 && same["focus"]?.app == "Editor")
    precondition(
      classify(
        app: "Editor", owner: "editor", windows: windows, screens: screens, reports: [], idle: true
      ).isEmpty)
    precondition(
      classify(
        app: "Editor", owner: "editor", windows: windows, screens: [], reports: [], idle: false
      ).isEmpty)
    let db = try Ledger(":memory:")
    try db.observe(all, at: 0)
    try db.observe(all, at: 1000)
    try db.observe(["focus": all["focus"]!], at: 1567)
    try db.observe([:], at: 2023)
    let rows = try db.read(from: 0, to: 5000)
    precondition(rows.count == 3)
    precondition(rows.first { $0.value.kind == "focus" }!.to == 2023)
    precondition(rows.filter { $0.to == 1567 }.count == 2)
    let midnight = try db.read(from: 1500, to: 2000)
    precondition(midnight.count == 3 && midnight.allSatisfy { $0.from == 1500 && $0.to <= 2000 })
    try db.observe(all, at: 3000)
    try db.observe(all, at: 183000)
    try db.observe([:], at: 184000)
    let gap = try db.read(from: 3000, to: 200000)
    precondition(gap.count == 3 && gap.allSatisfy { $0.from == 183000 && $0.to == 184000 })
    try db.clear()
    let empty = try db.read(from: 0, to: 200000)
    precondition(empty.isEmpty)
    // A rapid hostname change and a wall-clock rewind must not smear past intervals.
    let first = Activity(app: "Helium", site: "first.example", display: "Display 1", kind: "focus")
    let next = Activity(app: "Helium", site: "next.example", display: "Display 1", kind: "focus")
    try db.observe(["focus": first], at: 20000)
    try db.observe(["focus": next], at: 20333)
    try db.observe(["focus": next], at: 20999)
    try db.observe(["focus": first], at: 10000)
    try db.observe([:], at: 10500)
    let changes = try db.read(from: 0, to: 21000)
    precondition(changes.map { $0.to - $0.from } == [500, 333, 666])
    precondition(
      changes.map { $0.value.site } == ["first.example", "first.example", "next.example"])
    print("Passed same-screen exclusion, rapid domain changes, clock rewind")
    print("Passed three displays, coverage, idle, focus, sleep gap, midnight clipping and deletion")
  }
}
