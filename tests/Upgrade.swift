import AppKit
import Sparkle

// This driver is compiled only into a disposable fixture, never into Dayfold.
// Exercise Sparkle's real installer without sending clicks to the user's Mac.
@main @MainActor
final class Upgrade: NSObject, NSApplicationDelegate, SPUUserDriver {
  let bundle = Bundle.main
  let scheduled = CommandLine.arguments.contains("--scheduled")
  var updater: SPUUpdater!
  var root: URL { bundle.bundleURL.deletingLastPathComponent() }

  func record(_ event: String) {
    try! Data(event.utf8).write(to: root.appendingPathComponent("event"), options: .atomic)
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    precondition(bundle.bundleIdentifier!.hasPrefix("local.dayfold.fixture."))
    precondition(
      (bundle.object(forInfoDictionaryKey: "SUFeedURL") as! String).hasPrefix("http://127.0.0.1:"))
    if bundle.object(forInfoDictionaryKey: "CFBundleVersion") as! String == "2" {
      record("relaunched")
      NSApp.terminate(nil)
      return
    }
    // Earlier rejection tests made manual checks in this disposable bundle.
    // Make the next scheduled check due without changing the Mac's clock.
    if scheduled { UserDefaults.standard.removeObject(forKey: "SULastCheckTime") }
    updater = SPUUpdater(
      hostBundle: bundle, applicationBundle: bundle, userDriver: self, delegate: nil)
    do {
      try updater.start()
      if scheduled {
        precondition(updater.automaticallyChecksForUpdates && updater.updateCheckInterval == 3600)
        precondition(!updater.automaticallyDownloadsUpdates)
      } else {
        updater.checkForUpdates()
      }
    } catch { failed(error) }
  }
  func failed(_ error: Error) {
    let details = error as NSError
    record("rejected \(details.domain) \(details.code) \(details.localizedDescription)")
    NSApp.terminate(nil)
  }
  func show(
    _ request: SPUUpdatePermissionRequest, reply: @escaping (SUUpdatePermissionResponse) -> Void
  ) {
    fatalError("The test bundle must specify its check preference")
  }
  func showUserInitiatedUpdateCheck(cancellation: @escaping () -> Void) {}
  func showUpdateFound(
    with item: SUAppcastItem, state: SPUUserUpdateState,
    reply: @escaping (SPUUserUpdateChoice) -> Void
  ) {
    precondition(item.versionString == "2" && item.fileURL?.host == "127.0.0.1")
    precondition(state.userInitiated != scheduled && state.stage == .notDownloaded)
    record("offered")
    reply(.install)
  }
  func showUpdateReleaseNotes(with data: SPUDownloadData) {}
  func showUpdateReleaseNotesFailedToDownloadWithError(_ error: Error) { failed(error) }
  func showUpdateNotFoundWithError(_ error: Error, acknowledgement: @escaping () -> Void) {
    failed(error)
  }
  func showUpdaterError(_ error: Error, acknowledgement: @escaping () -> Void) { failed(error) }
  func showDownloadInitiated(cancellation: @escaping () -> Void) {}
  func showDownloadDidReceiveExpectedContentLength(_ length: UInt64) {}
  func showDownloadDidReceiveData(ofLength length: UInt64) {}
  func showDownloadDidStartExtractingUpdate() { record("extracting") }
  func showExtractionReceivedProgress(_ progress: Double) {}
  func showReady(toInstallAndRelaunch reply: @escaping (SPUUserUpdateChoice) -> Void) {
    record("installing")
    reply(.install)
  }
  func showInstallingUpdate(
    withApplicationTerminated terminated: Bool,
    retryTerminatingApplication retry: @escaping () -> Void
  ) {}
  func showUpdateInstalledAndRelaunched(_ relaunched: Bool, acknowledgement: @escaping () -> Void) {
    acknowledgement()
  }
  func dismissUpdateInstallation() {}

  static func main() {
    let application = NSApplication.shared
    let delegate = Upgrade()
    application.delegate = delegate
    application.setActivationPolicy(.accessory)
    withExtendedLifetime(delegate) { application.run() }
  }
}
