import Darwin
import Foundation

@main struct ChannelTests {
  static func main() throws {
    let path = "/tmp/dayfold-" + UUID().uuidString
    try FileManager.default.createDirectory(
      atPath: path, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    defer { try? FileManager.default.removeItem(atPath: path) }
    let target = path + "/activity.sock"
    var data = Data()
    var receiver: Receiver? = try Receiver(path: target) { data = $0 }
    let fd = socket(AF_UNIX, SOCK_DGRAM, 0)
    defer { close(fd) }
    let message = Data("local activity".utf8)
    func send() -> Int? {
      message.withUnsafeBytes { bytes in
        address(target) { sendto(fd, bytes.baseAddress, bytes.count, 0, $0, $1) }
      }
    }
    precondition(receiver != nil && send() == message.count)
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    precondition(data == message)
    receiver = nil
    precondition(send() == -1)
    print("Passed activity delivery and socket closure on pause")
  }
}
