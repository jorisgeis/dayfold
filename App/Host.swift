import Darwin
import Foundation

// Chrome native messaging uses little-endian, length-prefixed JSON on stdin/stdout.
@main struct Host {
  static func main() {
    let input = FileHandle.standardInput
    let browser = URL(fileURLWithPath: CommandLine.arguments[0]).lastPathComponent
    let fd = socket(AF_UNIX, SOCK_DGRAM, 0)
    guard fd >= 0 else { return }
    defer { close(fd) }
    while true {
      let header = input.readData(ofLength: 4)
      if header.count != 4 { return }
      let length = header.withUnsafeBytes { Int($0.loadUnaligned(as: UInt32.self)) }
      guard length > 0, length <= 65536 else { return }
      let data = input.readData(ofLength: length)
      guard data.count == length, let pages = try? JSONDecoder().decode([Page].self, from: data)
      else { return }
      let snapshot = Snapshot(
        browser: browser, pages: Array(pages.filter { $0.focused }.prefix(1)),
        sent: Date().timeIntervalSince1970)
      guard let packet = try? JSONEncoder().encode(snapshot) else { return }
      let sent = packet.withUnsafeBytes { bytes in
        address(socketPath) { sendto(fd, bytes.baseAddress, bytes.count, 0, $0, $1) }
      }
      let reply = Data((sent == packet.count ? "true" : "false").utf8)
      var size = UInt32(reply.count)
      FileHandle.standardOutput.write(Data(bytes: &size, count: 4) + reply)
    }
  }
}
