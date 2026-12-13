import AppKit

let browserFolders = ["net.imput.helium": "net.imput.helium", "com.google.Chrome": "Google/Chrome"]

func installExtension() throws {
  let fm = FileManager.default
  let resources = Bundle.main.resourceURL!
  let target = support.appendingPathComponent("Dayfold Extension")
  try fm.createDirectory(at: target, withIntermediateDirectories: true)
  for name in ["manifest.json", "video.js", "background.js"] {
    let data = try Data(contentsOf: resources.appendingPathComponent("extension/" + name))
    try data.write(to: target.appendingPathComponent(name), options: .atomic)
  }
  for (bundle, folder) in browserFolders {
    let helper = support.appendingPathComponent(bundle)
    try Data(
      contentsOf: Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/DayfoldHost")
    ).write(to: helper, options: .atomic)
    try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: helper.path)
    let manifest: [String: Any] = [
      "name": "local.dayfold.bridge", "path": helper.path, "type": "stdio",
      "description": "Dayfold local activity bridge",
      "allowed_origins": ["chrome-extension://phdbapfkhohegoodkpplhapjhjdjhmal/"],
    ]
    let dir = support.deletingLastPathComponent().appendingPathComponent(
      folder + "/NativeMessagingHosts")
    try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    try JSONSerialization.data(withJSONObject: manifest).write(
      to: dir.appendingPathComponent("local.dayfold.bridge.json"), options: .atomic)
  }
  #if !TESTING
    NSWorkspace.shared.activateFileViewerSelecting([target])
  #endif
}
