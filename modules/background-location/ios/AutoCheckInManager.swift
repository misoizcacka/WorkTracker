import Foundation
import CoreLocation
import UIKit
import UserNotifications

/// Automatic check-in, run in native code so it works with the app closed, swiped away or force-quit:
/// iOS relaunches the app in the background for region events. Contract: AUTO_CHECKIN.md.
///
/// 1. arm(): one region per upcoming work site. iOS has no dwell trigger, but its region entry is
///    already filtered (it waits until the phone is clearly inside). requestState() also reports
///    "inside" when the worker is already on site when the regions are registered.
/// 2. handleRegionInside(): runs the check (one at a time), confirms the position with fresh fixes,
///    writes an auto_checkins row (status 0), starts session tracking, posts a notification and
///    tries to upload. Mirrors Android's AutoCheckInManager.
/// 3. flushPending(): sends queued check-ins to start_work_session_from_device. Runs from every
///    SupabaseService.flushPendingEvents(), so offline check-ins go out with the next flush.
final class AutoCheckInManager: NSObject, CLLocationManagerDelegate {
  static let shared = AutoCheckInManager()

  private static let maxSites = 20             // iOS monitors at most 20 regions per app
  private static let maxAccuracy: CLLocationAccuracy = 100
  // Must match c_max_accuracy_allowance in start_work_session_from_device.
  private static let accuracyAllowance: CLLocationAccuracy = 50
  private static let maxFixAge: TimeInterval = 120
  private static let samplingTimeout: TimeInterval = 60
  private static let rpcName = "start_work_session_from_device"
  private static let checkedInNotificationId = "koord.auto.checkin"
  private static let failedNotificationId = "koord.auto.checkin.failed"
  private static let openSessionNotificationId = "koord.auto.checkin.open"
  private static let disabledNotificationId = "koord.auto.checkin.disabled"

  private let store = AutoCheckInStore.shared
  private let db = AutoCheckInDb.shared
  /// One check at a time; a second region event waits for the first check.
  private let checkLock = AsyncLock()
  /// One upload run at a time; cancelAutoCheckIn() also takes it.
  private let uploadLock = AsyncLock()

  // Position sampling (main thread only). Check-ins are serialized, so there is one at a time.
  private var fixManager: CLLocationManager?
  private var fixContinuation: CheckedContinuation<CLLocation?, Never>?
  private var fixSite: AutoCheckInSite?
  private var fixTimeoutWork: DispatchWorkItem?
  private var fixLastRejection: String?

  private override init() {
    super.init()
  }

  //  Configuration (called from JS) 

  func configure(_ config: AutoCheckInConfig) {
    // Credentials go to the Keychain only; the stored config has them blanked.
    if !config.deviceToken.isEmpty, !config.deviceSecret.isEmpty {
      DeviceAuthenticator().storeCredentials(token: config.deviceToken, secret: config.deviceSecret)
    }
    // Switched off for missing permissions: keep the config, but only the app may turn it back on
    // (clearAutoCheckInDisabledReason()).
    if let reason = store.disabledReason {
      store.save(config, enable: false)
      log("Config saved, not enabled: turned off for missing permission (\(reason))")
      return
    }
    store.save(config)
    arm()
  }

  func disable() {
    store.disable()
    IOSBackgroundLocationManager.shared.armAutoCheckInRegions([])
  }

  //  Permissions 

  /// "location" without location "Always", "notifications" without notification permission,
  /// nil when both are there.
  func missingPermission() async -> String? {
    if IOSBackgroundLocationManager.shared.authorizationStatus() != "authorized_always" {
      return "location"
    }
    let notificationsOk = await Self.notificationsAllowed()
    return notificationsOk ? nil : "notifications"
  }

  private static func notificationsAllowed() async -> Bool {
    let settings = await UNUserNotificationCenter.current().notificationSettings()
    switch settings.authorizationStatus {
    case .authorized, .provisional, .ephemeral:
      return true
    default:
      return false
    }
  }

  /// A permission auto check-in needs is gone: switch it off, remember why (the app reads it and
  /// turns the setting off), remove the regions and tell the worker. Runs on the main thread, so
  /// two callers can't both do it.
  func disableForPermissions(reason: String) {
    guard Thread.isMainThread else {
      DispatchQueue.main.async { self.disableForPermissions(reason: reason) }
      return
    }
    guard store.isEnabled else { return }
    store.disable()
    store.disabledReason = reason
    IOSBackgroundLocationManager.shared.armAutoCheckInRegions([])
    LocationFileLogger.shared.warning("AutoCheckIn", "Turned off: permission missing (\(reason))")
    NSLog("AutoCheckIn: turned off, permission missing (\(reason))")
    Task {
      guard await Self.notificationsAllowed() else { return }
      self.notify(id: Self.disabledNotificationId,
                  title: LocalizedStrings.get("autoCheckInDisabledTitle"),
                  body: LocalizedStrings.get("autoCheckInDisabledBody"))
    }
    AutoCheckInEvents.emit("", "disabled_permissions")
  }

  //  Regions 

  /// Registers the auto check-in regions. Does nothing while a session is tracked: session tracking
  /// owns the regions then, and IOSBackgroundLocationManager.stop() calls arm() again at check-out.
  func arm() {
    let manager = IOSBackgroundLocationManager.shared
    guard store.isEnabled, let config = store.config else {
      manager.armAutoCheckInRegions([])
      return
    }
    guard manager.authorizationStatus() == "authorized_always" else {
      disableForPermissions(reason: "location")
      return
    }
    guard !manager.isTrackingSession else {
      NSLog("AutoCheckIn: a session is being tracked, regions stay off")
      return
    }

    let today = AutoCheckInDb.localDate()
    var seen = Set<String>()
    let siteKeys = config.assignments
      .filter { $0.assignedDate >= today }
      .sorted { $0.assignedDate < $1.assignedDate }
      .map { $0.siteKey }
      .filter { seen.insert($0).inserted }
    let regions: [CLCircularRegion] = siteKeys
      .compactMap { key in config.sites.first { $0.key == key } }
      .prefix(Self.maxSites)
      .map { site in
        let region = CLCircularRegion(
          center: CLLocationCoordinate2D(latitude: site.latitude, longitude: site.longitude),
          radius: site.radius,
          identifier: AutoCheckInStore.regionIdPrefix + site.key
        )
        region.notifyOnEntry = true
        region.notifyOnExit = false
        return region
      }
    // Checks again on the main thread that no session is tracked before registering.
    manager.armAutoCheckInRegions(regions)
    LocationFileLogger.shared.info("AutoCheckIn", "Armed: \(regions.count) sites")

    // Notification permission can only be read asynchronously; switch off if it's gone.
    Task {
      if let missing = await self.missingPermission() {
        self.disableForPermissions(reason: missing)
      }
    }
  }

  //  Check-in 

  /// Called on the main thread by IOSBackgroundLocationManager when an auto check-in region is "inside".
  func handleRegionInside(_ region: CLRegion) {
    let siteKey = String(region.identifier.dropFirst(AutoCheckInStore.regionIdPrefix.count))
    // The arrival time: the check-in starts here, not after the position sampling below.
    let enteredAt = Date()
    // A relaunched app only gets a few seconds; ask for more to finish the fix and the upload.
    let task = BackgroundTask.begin("KoordAutoCheckIn")
    Task {
      await self.checkLock.lock()
      self.setChecking(true)
      await self.checkIn(siteKey: siteKey, enteredAt: enteredAt)
      self.setChecking(false)
      await self.checkLock.unlock()
      task.end()
    }
  }

  /// True while an arrival is being checked (position sampling etc.). Read by getDiagnostics
  /// from another thread, so guarded by a lock.
  var isChecking: Bool {
    checkingLock.lock()
    defer { checkingLock.unlock() }
    return checking
  }
  private var checking = false
  private let checkingLock = NSLock()

  /// Sync so the lock isn't taken directly in an async context.
  private func setChecking(_ value: Bool) {
    checkingLock.lock()
    checking = value
    checkingLock.unlock()
  }

  /// Checked in = a session is tracked natively, or today's auto check-in is queued or on the
  /// server and its tracking hasn't ended.
  private func isCheckedIn(today: String) -> Bool {
    IOSBackgroundLocationManager.shared.isTrackingSession || db.hasActiveCheckIn(localDate: today)
  }

  /// Automatic check-in is still on and configured (re-checked after each wait in checkIn).
  private func stillEnabled() -> Bool {
    store.isEnabled && store.config != nil
  }

  private func checkIn(siteKey: String, enteredAt: Date) async {
    // 1. Enabled and configured.
    guard store.isEnabled, let config = store.config else { return }
    // Location "Always" and notifications are still allowed; otherwise switch off.
    if let missing = await missingPermission() {
      log("Not checked in: permission missing (\(missing))")
      disableForPermissions(reason: missing)
      return
    }
    let tracker = IOSBackgroundLocationManager.shared
    let today = AutoCheckInDb.localDate()

    // 2. Already checked in: nothing to do.
    if isCheckedIn(today: today) {
      log("Ignored: already checked in")
      return
    }

    // 3. The site already had a session or an auto check-in today. This also keeps a check-out on
    //    site from leading to a new check-in, into any assignment at that site.
    let sitesWithSession = config.today == today ? config.sitesWithSessionToday : []
    if sitesWithSession.contains(siteKey) || db.isSiteUsed(siteKey: siteKey, localDate: today) {
      log("Ignored: \(siteKey) already had a session today")
      return
    }

    // 4. Today's first assignment at this site.
    guard let assignment = config.assignments
            .filter({ $0.assignedDate == today && $0.siteKey == siteKey })
            .sorted(by: { $0.sortKey < $1.sortKey })
            .first,
          let site = config.sites.first(where: { $0.key == siteKey }) else {
      log("Ignored: no assignment today at \(siteKey)")
      return
    }

    // 5. Confirm the position with a fresh, accurate, real fix inside the site.
    guard let fix = await sampleFix(site: site) else {
      log("Not checked in at \(site.name ?? siteKey): no accepted position within \(Int(Self.samplingTimeout)) s (\(fixLastRejection ?? "no fix"))")
      return
    }

    // 6. The worker may have tapped Check In while we waited for the position.
    if isCheckedIn(today: today) {
      log("Not checked in automatically: already checked in")
      return
    }
    // Switched off (or signed out) while the position was sampled: stop here.
    guard stillEnabled() else {
      log("Not checked in: automatic check-in was turned off meanwhile")
      return
    }

    // 7. Record the check-in locally first, so it survives no signal and a killed process.
    //    Start time: the region entry, or the accepted fix if that is earlier (a cached fix inside
    //    the site), not the time after sampling. Never in the future.
    let sessionId = UUID().uuidString.lowercased()
    let startDate = min(enteredAt, fix.timestamp, Date())
    let startTime = AutoCheckInDb.isoUtc(startDate)
    let payloadObject: [String: Any] = [
      "id": sessionId,
      "worker_id": config.workerId,
      "company_id": config.companyId,
      "assignment_id": assignment.id,
      "start_time": startTime,
      "local_date": today,
      "latitude": fix.coordinate.latitude,
      "longitude": fix.coordinate.longitude,
      "accuracy": fix.horizontalAccuracy,
    ]
    guard let payloadData = try? JSONSerialization.data(withJSONObject: payloadObject, options: [.sortedKeys]),
          let payload = String(data: payloadData, encoding: .utf8),
          db.insert(NewAutoCheckIn(id: sessionId, payload: payload, workerId: config.workerId,
                                   companyId: config.companyId, assignment: assignment,
                                   localDate: today, startTime: startTime)) else {
      log("Not checked in: could not save the check-in locally")
      return
    }
    log("Checked in at \(site.name ?? siteKey) (session \(sessionId.prefix(8)))")
    // Retry later without the app if the upload below doesn't get through.
    tracker.scheduleBackgroundRefresh()

    // 8. Session tracking with all of today's sites, like the app does at check-in.
    let todaysFences: [GeofenceAssignment] = config.assignments
      .filter { $0.assignedDate == today }
      .compactMap { a in
        guard let s = config.sites.first(where: { $0.key == a.siteKey }) else { return nil }
        return GeofenceAssignment(id: a.id, latitude: s.latitude, longitude: s.longitude, radius: s.radius,
                                  type: a.refType, status: a.id == assignment.id ? "active" : "pending")
      }
    // Switched off (or signed out) since the row was saved: withdraw the queued check-in and
    // don't start tracking. A row that was already uploaded stays as it is.
    guard stillEnabled() else {
      await uploadLock.lock()
      _ = db.updateQueued(sessionId, to: AutoCheckInDb.statusCancelled)
      await uploadLock.unlock()
      log("Not checked in: automatic check-in was turned off meanwhile")
      return
    }
    do {
      try tracker.start(
        workerId: config.workerId,
        assignmentId: assignment.id,
        companyId: config.companyId,
        supabaseConfig: SupabaseConfig(url: config.supabaseUrl, key: config.supabaseKey,
                                       locationName: site.name, accessToken: nil, sessionId: sessionId),
        deviceToken: nil,   // already in the Keychain
        deviceSecret: nil,
        geofenceAssignments: todaysFences,
        sessionId: sessionId
      )
    } catch {
      // The check-in is recorded; the app starts tracking for it when it's opened.
      LocationFileLogger.shared.error("AutoCheckIn", "Tracking could not start: \(error.localizedDescription)")
    }

    // 9. Notification.
    let time = DateFormatter.localizedString(from: startDate, dateStyle: .none, timeStyle: .short)
    notify(id: Self.checkedInNotificationId,
           title: LocalizedStrings.get("autoCheckedInTitle"),
           body: LocalizedStrings.get("autoCheckedInBody", siteName: site.name, time: time))

    // 10. Tell the app, if it is running.
    AutoCheckInEvents.emit(sessionId, "checked_in")

    // 11. Upload now. A retryable result schedules a background retry (see flushPending).
    let service = SupabaseService(
      config: SupabaseConfig(url: config.supabaseUrl, key: config.supabaseKey, locationName: nil, accessToken: nil),
      authenticator: DeviceAuthenticator()
    )
    _ = await flushPending(service: service)
  }

  //  Position sampling 

  /// First fix that is recent, accurate, not simulated and inside the site, or nil after 60 s.
  private func sampleFix(site: AutoCheckInSite) async -> CLLocation? {
    await withCheckedContinuation { (continuation: CheckedContinuation<CLLocation?, Never>) in
      DispatchQueue.main.async {
        // Safety net: end a sampling that is somehow still running.
        self.finishFix(nil)
        self.fixLastRejection = nil

        // A recent fix from the tracking location manager may already be good enough.
        if let cached = IOSBackgroundLocationManager.shared.lastLocationFix,
           self.rejection(for: cached, site: site) == nil {
          continuation.resume(returning: cached)
          return
        }

        self.fixContinuation = continuation
        self.fixSite = site
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        self.fixManager = manager

        // Cancelled in finishFix, so it can't end a later sampling early.
        let timeout = DispatchWorkItem { [weak self] in self?.finishFix(nil) }
        self.fixTimeoutWork = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.samplingTimeout, execute: timeout)

        manager.startUpdatingLocation()
      }
    }
  }

  /// Why the fix can't confirm the arrival, or nil if it can.
  private func rejection(for location: CLLocation, site: AutoCheckInSite) -> String? {
    let accuracy = location.horizontalAccuracy
    if accuracy < 0 || accuracy > Self.maxAccuracy { return "accuracy \(Int(accuracy)) m" }
    let age = -location.timestamp.timeIntervalSinceNow
    if age > Self.maxFixAge { return "fix \(Int(age)) s old" }
    // Fake GPS: no automatic check-in. The worker can still check in by hand, which flags it.
    if IOSBackgroundLocationManager.isMock(location) { return "simulated location" }
    let distance = location.distance(from: CLLocation(latitude: site.latitude, longitude: site.longitude))
    if distance > site.radius + min(accuracy, Self.accuracyAllowance) {
      return "\(Int(distance)) m away, radius \(Int(site.radius)) m"
    }
    return nil
  }

  /// Main thread only. Ends the sampling and resumes the waiting check.
  private func finishFix(_ location: CLLocation?) {
    fixTimeoutWork?.cancel()
    fixTimeoutWork = nil
    fixManager?.stopUpdatingLocation()
    fixManager?.delegate = nil
    fixManager = nil
    fixSite = nil
    guard let continuation = fixContinuation else { return }
    fixContinuation = nil
    continuation.resume(returning: location)
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard manager === fixManager, let site = fixSite else { return }
    for location in locations {
      if let reason = rejection(for: location, site: site) {
        fixLastRejection = reason
      } else {
        finishFix(location)
        return
      }
    }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    guard manager === fixManager else { return }
    // kCLErrorLocationUnknown is temporary; keep sampling until the timeout.
    if let clError = error as? CLError, clError.code == .locationUnknown { return }
    fixLastRejection = error.localizedDescription
    finishFix(nil)
  }

  //  Upload 

  /// Sends queued check-ins (status 0), oldest first. Returns how many the server created.
  /// Serialized: a second caller waits for the first one to finish.
  func flushPending(service: SupabaseService) async -> Int {
    await uploadLock.lock()
    let sent = await uploadQueued(service: service)
    await uploadLock.unlock()
    return sent
  }

  /// Runs `body` while holding the upload lock (automatic check-out uploads share it).
  func withUploadLock<T>(_ body: () async -> T) async -> T {
    await uploadLock.lock()
    let result = await body()
    await uploadLock.unlock()
    return result
  }

  /// Runs `body` one at a time with the auto check-in checks (automatic check-out confirmation).
  func withCheckLock<T>(_ body: () async -> T) async -> T {
    await checkLock.lock()
    let result = await body()
    await checkLock.unlock()
    return result
  }

  /// Caller holds uploadLock.
  private func uploadQueued(service: SupabaseService) async -> Int {
    var sent = 0
    for row in db.pending() {
      let response = await service.callSignedRpc(Self.rpcName, payload: row.payload)
      switch response.result {
      case .success:
        // The function returns a JSON string: "created", "already_checked_in" or "open_session_earlier".
        let body = response.body ?? ""
        if body.contains("duplicate") {
          // The time is already covered by another session. No open session on the server for
          // this one, so don't keep tracking it.
          guard db.updateQueued(row.id, to: AutoCheckInDb.statusAlreadyCheckedIn) else { continue }
          log("Auto check-in \(row.id.prefix(8)): time already covered by another session")
          stopTrackingIfCurrent(row.id)
          AutoCheckInEvents.emit(row.id, "already_checked_in")
        } else if body.contains("already_checked_in") {
          // Checked in some other way (button, manager, another phone). Keep tracking, say nothing.
          guard db.updateQueued(row.id, to: AutoCheckInDb.statusAlreadyCheckedIn) else { continue }
          log("Auto check-in \(row.id.prefix(8)): already checked in")
          AutoCheckInEvents.emit(row.id, "already_checked_in")
        } else if body.contains("open_session_earlier") {
          guard db.updateQueued(row.id, to: AutoCheckInDb.statusOpenSessionEarlier) else { continue }
          onOpenSessionEarlier(row)
          AutoCheckInEvents.emit(row.id, "open_session_earlier")
        } else if body.contains("created") {
          guard db.updateQueued(row.id, to: AutoCheckInDb.statusOnServer) else { continue }
          sent += 1
          AutoCheckInEvents.emit(row.id, "synced")
        } else {
          LocationFileLogger.shared.warning("AutoCheckIn", "Unexpected answer for \(row.id.prefix(8)): \(body.prefix(80)) - retry later")
          IOSBackgroundLocationManager.shared.scheduleBackgroundRefresh()
          return sent
        }
      case .rejected:
        guard db.updateQueued(row.id, to: AutoCheckInDb.statusRefused) else { continue }
        onRejected(row)
        AutoCheckInEvents.emit(row.id, "rejected")
      case .retryable:
        IOSBackgroundLocationManager.shared.scheduleBackgroundRefresh()
        return sent
      }
    }
    return sent
  }

  /// The app cancels a queued auto check-in (the worker checked in by hand). Status 0 to 5 only.
  func cancel(id: String) async -> Bool {
    await uploadLock.lock()
    let changed = db.updateQueued(id, to: AutoCheckInDb.statusCancelled)
    await uploadLock.unlock()
    if changed {
      log("Auto check-in \(id.prefix(8)) cancelled by the app")
      let tracker = IOSBackgroundLocationManager.shared
      if tracker.currentSessionId == id {
        tracker.stop()
      }
    }
    return changed
  }

  private func onRejected(_ row: PendingAutoCheckIn) {
    LocationFileLogger.shared.warning("AutoCheckIn", "Server refused auto check-in \(row.id.prefix(8))")
    stopTrackingIfCurrent(row.id)
    // Already checked out: the app keeps the hours and uploads them; nothing to ask.
    guard !row.ended else { return }
    let siteName = store.config?.sites.first { $0.key == row.siteKey }?.name
    notify(id: Self.failedNotificationId,
           title: LocalizedStrings.get("autoCheckInFailedTitle"),
           body: LocalizedStrings.get("autoCheckInFailedBody", siteName: siteName))
  }

  private func onOpenSessionEarlier(_ row: PendingAutoCheckIn) {
    LocationFileLogger.shared.warning("AutoCheckIn", "Auto check-in \(row.id.prefix(8)) not created: a session from an earlier day is open")
    stopTrackingIfCurrent(row.id)
    notify(id: Self.openSessionNotificationId,
           title: LocalizedStrings.get("autoCheckInOpenSessionTitle"),
           body: LocalizedStrings.get("autoCheckInOpenSessionBody"))
  }

  private func stopTrackingIfCurrent(_ sessionId: String) {
    let tracker = IOSBackgroundLocationManager.shared
    if tracker.currentSessionId == sessionId {
      tracker.stop()
    }
  }

  //  Helpers 

  // Sites used today --------------------------------------------------------------------------

  /// The worker was at this assignment's site while checked in: the session started there, or
  /// they arrived there during the session (one session covers the whole day). No automatic
  /// check-in there today, so checking out there doesn't check them in again.
  func recordSiteVisited(assignmentId: String) {
    guard let siteKey = AutoCheckInStore.shared.config?.assignments.first(where: { $0.id == assignmentId })?.siteKey else { return }
    let today = AutoCheckInDb.localDate()
    let db = AutoCheckInDb.shared
    if db.isSiteUsed(siteKey: siteKey, localDate: today) { return }
    db.recordUsedSite(siteKey: siteKey, localDate: today)
    log("Site \(siteKey) visited during the session: no auto check-in there today")
  }

  /// At the end of a session: marks the sites at the last known position as used today, in case
  /// the arrival there was never confirmed during the session.
  func recordSites(at location: CLLocation?) {
    guard let location = location,
          let sites = AutoCheckInStore.shared.config?.sites, !sites.isEmpty,
          location.horizontalAccuracy > 0, location.horizontalAccuracy <= 100,
          -location.timestamp.timeIntervalSinceNow <= 600,
          !IOSBackgroundLocationManager.isMock(location) else { return }
    let today = AutoCheckInDb.localDate()
    let db = AutoCheckInDb.shared
    for site in sites {
      let distance = location.distance(from: CLLocation(latitude: site.latitude, longitude: site.longitude))
      if distance > site.radius + min(location.horizontalAccuracy, 50) { continue }
      if db.isSiteUsed(siteKey: site.key, localDate: today) { continue }
      db.recordUsedSite(siteKey: site.key, localDate: today)
      log("Checked out at \(site.name ?? site.key): no auto check-in there today")
    }
  }

  private func log(_ message: String) {
    NSLog("AutoCheckIn: \(message)")
    LocationFileLogger.shared.info("AutoCheckIn", message)
  }

  /// Posts a local notification right away. Also used by AutoCheckOutManager.
  func notify(id: String, title: String, body: String) {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.sound = .default
    let request = UNNotificationRequest(identifier: id, content: content, trigger: nil)
    UNUserNotificationCenter.current().add(request) { error in
      if let error { NSLog("AutoCheckIn: notification error: \(error.localizedDescription)") }
    }
  }
}

/// Async mutex: callers wait in order instead of being turned away. Also used by SupabaseService.
actor AsyncLock {
  private var locked = false
  private var waiters: [CheckedContinuation<Void, Never>] = []

  func lock() async {
    if !locked {
      locked = true
      return
    }
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      waiters.append(continuation)
    }
    // unlock() handed the lock over; `locked` stays true.
  }

  func unlock() {
    if waiters.isEmpty {
      locked = false
    } else {
      waiters.removeFirst().resume()
    }
  }
}

/// Wraps UIApplication background task time so the expiration handler can end it safely.
/// Also used by SessionStateChecker.
final class BackgroundTask {
  private var id: UIBackgroundTaskIdentifier = .invalid

  static func begin(_ name: String) -> BackgroundTask {
    let task = BackgroundTask()
    task.id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak task] in task?.end() }
    return task
  }

  /// Ends right away on the main thread (the expiration handler must end it before returning).
  func end() {
    if Thread.isMainThread {
      finish()
    } else {
      DispatchQueue.main.async { self.finish() }
    }
  }

  private func finish() {
    guard id != .invalid else { return }
    UIApplication.shared.endBackgroundTask(id)
    id = .invalid
  }
}
