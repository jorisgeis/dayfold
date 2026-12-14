import AppKit

let browserFolders = ["net.imput.helium": "net.imput.helium", "com.google.Chrome": "Google/Chrome"]

func installExtension() throws {
  let fm = FileManager.default
  let resources = Bundle.main.resourceURL!
  let target = support.appendingPathComponent("Dayfold Extension")
  try fm.createDirectory(
    at: target.appendingPathComponent("icons"), withIntermediateDirectories: true)
  let license = try Data(contentsOf: resources.appendingPathComponent("LICENSE"))
  try license.write(to: target.appendingPathComponent("LICENSE"), options: .atomic)
  let icons = [16, 32, 48, 128].map { "icons/sun-\($0).png" }
  // Install the manifest last so all its dependencies are ready on reload.
  for name in icons + ["video.js", "background.js", "manifest.json"] {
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
