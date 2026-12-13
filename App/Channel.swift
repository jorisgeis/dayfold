import Darwin
import Foundation

#if TESTING
  let support = URL(fileURLWithPath: ProcessInfo.processInfo.environment["DAYFOLD_TEST_ROOT"]!)
#else
  let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("Dayfold")
#endif
let socketPath = support.appendingPathComponent("activity.sock").path

func address<T>(_ path: String, _ body: (UnsafePointer<sockaddr>, socklen_t) -> T) -> T? {
  var addr = sockaddr_un()
  addr.sun_family = sa_family_t(AF_UNIX)
  let chars = Array(path.utf8) + [0]
  guard chars.count <= MemoryLayout.size(ofValue: addr.sun_path) else { return nil }
  withUnsafeMutableBytes(of: &addr.sun_path) { $0.copyBytes(from: chars) }
  return withUnsafePointer(to: &addr) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
      body($0, socklen_t(MemoryLayout<sockaddr_un>.size))
    }
  }
}

final class Receiver {
  private let fd = socket(AF_UNIX, SOCK_DGRAM, 0)
  private var source: DispatchSourceRead?
  private let path: String
  init(path: String = socketPath, handle: @escaping (Data) -> Void) throws {
    self.path = path
    unlink(path)
    guard fd >= 0, address(path, { bind(fd, $0, $1) }) == 0 else {
      throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
    }
    let reader = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
    reader.setEventHandler { [fd] in
      var buffer = [UInt8](repeating: 0, count: 8192)
      let n = recv(fd, &buffer, buffer.count, MSG_DONTWAIT)
      if n > 0 { handle(Data(buffer.prefix(n))) }
    }
    reader.setCancelHandler { [fd] in close(fd) }
    source = reader
    reader.resume()
  }
  deinit {
    source?.cancel()
    unlink(path)
  }
}
