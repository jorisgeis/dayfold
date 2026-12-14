import AppKit
import Sparkle

struct UpdateStatus: Encodable {
  let version =
    Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
  let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
  let automatic, canCheck: Bool
  let message: String
}

@MainActor
final class AppUpdates: NSObject, SPUUpdaterDelegate, NSMenuItemValidation {
  private lazy var controller = SPUStandardUpdaterController(
    startingUpdater: false, updaterDelegate: self, userDriverDelegate: nil)
  private var updater: SPUUpdater { controller.updater }
  private var changes: [NSKeyValueObservation] = []
  private var message = ""
  var onChange: (() -> Void)?

  func start() {
    controller.startUpdater()
    changes = [
      updater.observe(\.canCheckForUpdates) { [weak self] _, _ in
        DispatchQueue.main.async { self?.onChange?() }
      },
      updater.observe(\.sessionInProgress) { [weak self] _, _ in
        DispatchQueue.main.async { self?.onChange?() }
      },
    ]
  }

  var status: UpdateStatus {
    UpdateStatus(
      automatic: updater.automaticallyChecksForUpdates, canCheck: updater.canCheckForUpdates,
      message: updater.sessionInProgress && !updater.canCheckForUpdates
        ? "Checking for updates…" : message)
  }

  func setAutomatic(_ enabled: Bool) {
    updater.automaticallyChecksForUpdates = enabled
  }

  func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
    updater.canCheckForUpdates
  }

  @objc func check() {
    guard updater.canCheckForUpdates else { return }
    message = ""
    controller.checkForUpdates(nil)
  }

  func updater(_ updater: SPUUpdater, didFindValidUpdate item: SUAppcastItem) {
    message = "Build \(item.versionString) available"
    onChange?()
  }

  func updaterDidNotFindUpdate(_ updater: SPUUpdater, error: Error) {
    message = "You’re up to date"
    onChange?()
  }

  func updater(
    _ updater: SPUUpdater, didFinishUpdateCycleFor updateCheck: SPUUpdateCheck, error: Error?
  ) {
    if let issue = error as NSError? {
      switch (issue.domain, issue.code) {
      case (SUSparkleErrorDomain, Int(SUError.noUpdateError.rawValue)):
        break
      case (SUSparkleErrorDomain, Int(SUError.installationCanceledError.rawValue)),
        (SUSparkleErrorDomain, Int(SUError.installationAuthorizeLaterError.rawValue)),
        (NSURLErrorDomain, NSURLErrorCancelled):
        message = ""
      default:
        message = "Update failed. Try again."
      }
    }
    onChange?()
  }
}
