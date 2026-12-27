import Foundation
import UIKit

/// Called by BackgroundLocationAppDelegateSubscriber at app launch.
/// Registers the BGTaskScheduler handler and resumes location tracking
/// if a session was active when the process was killed.
public final class BackgroundLocationBootstrap: NSObject {

  @objc
  public static func handleLaunchOptions(_ launchOptions: [UIApplication.LaunchOptionsKey: Any]?) {
    // Register the BGAppRefreshTask handler BEFORE the app finishes launching.
    // BGTaskScheduler requires registration before any background task can fire.
    IOSBackgroundLocationManager.shared.registerBGTaskScheduler()

    // Resume on every launch: after a relaunch for a significant location change or geofence
    // transition (launchOptions[.location]) and after a normal launch while a work session is still
    // open (e.g. the app was force-quit). resumeFromStoredState() does nothing without a session,
    // and only re-registers regions that changed.
    IOSBackgroundLocationManager.shared.resumeFromStoredState()
  }
}
