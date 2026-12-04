import Foundation
import CoreLocation
import UIKit
import UserNotifications

/// Automatic check-in, run in native code so it works with the app closed, swiped away or force-quit:
/// iOS relaunches the app in the background for region events.
///
/// 1. arm(): one region per upcoming work site. iOS has no dwell trigger, but its region entry is
///    already filtered (it waits until the phone is clearly inside). requestState() also reports
///    "inside" when the worker is already on site when the regions are registered.
/// 2. handleRegionInside(): picks today's assignment for that site, confirms the position with a
///    fresh fix, writes the session to SQLite (synced = 0) plus an upload row, starts session
///    tracking, posts a notification and tries to upload. Mirrors Android's AutoCheckInManager.
/// 3. flushPending(): sends queued check-ins to start_work_session_from_device. Runs from every
///    SupabaseService.flushPendingEvents(), so offline check-ins go out with the next flush.
final class AutoCheckInManager: NSObject, CLLocationManagerDelegate {
  static let shared = AutoCheckInManager()

  private static let maxSites = 20             // iOS monitors at most 20 regions per app
  private static let maxAccuracy: CLLocationAccuracy = 100
  // Must match c_max_accuracy_allowance in start_work_session_from_device.
  private static let accuracyAllowance: CLLocationAccuracy = 50
  private static let maxFixAge: TimeInterval = 120
  private static let fixTimeout: TimeInterval = 10
  private static let rpcName = "start_work_session_from_device"
  private static let checkedInNotificationId = "koord.auto.checkin"
  private static let failedNotificationId = "koord.auto.checkin.failed"

  private let store = AutoCheckInStore.shared
  private let db = AutoCheckInDb.shared
  private let checkInGate = Gate()
  private let uploadGate = Gate()

  // One-shot location fix (main thread only)
  private var fixManager: CLLocationManager?
  private var fixContinuation: CheckedContinuation<CLLocation?, Never>?

  private override init() {
    super.init()
  }

  // ─── Configuration (called from JS) ─────────────────────────────────────

  func configure(_ config: AutoCheckInConfig) {
    DeviceAuthenticator().storeCredentials(token: config.deviceToken, secret: config.deviceSecret)
    store.save(config)
    arm()
  }

  func disable() {
    store.disable()
    IOSBackgroundLocationManager.shared.replaceAutoCheckInRegions([])
  }

  // ─── Regions ────────────────────────────────────────────────────────────

  /// Registers the auto check-in regions. Does nothing while a session is tracked: session tracking
  /// owns the regions then, and IOSBackgroundLocationManager.stop() calls arm() again at check-out.
  func arm() {
    let manager = IOSBackgroundLocationManager.shared
    guard store.isEnabled, let config = store.config else {
      manager.replaceAutoCheckInRegions([])
      return
    }
    guard !manager.isTrackingSession else {
      NSLog("AutoCheckIn: a session is being tracked, regions stay off")
      return
    }
    guard manager.authorizationStatus() == "authorized_always" else {
      LocationFileLogger.shared.warning("AutoCheckIn", "Not armed: location permission is not 'Always'")
      return
    }

    let today = Self.localDate()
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
    manager.replaceAutoCheckInRegions(regions)
    LocationFileLogger.shared.info("AutoCheckIn", "Armed: \(regions.count) sites")
  }

  // ─── Check-in ───────────────────────────────────────────────────────────

  /// Called on the main thread by IOSBackgroundLocationManager when an auto check-in region is "inside".
  func handleRegionInside(_ region: CLRegion) {
    let siteKey = String(region.identifier.dropFirst(AutoCheckInStore.regionIdPrefix.count))
    // A relaunched app only gets a few seconds; ask for more to finish the fix and the upload.
    let task = BackgroundTask.begin("KoordAutoCheckIn")
    Task {
      await self.checkIn(siteKey: siteKey)
      task.end()
    }
  }

  private func checkIn(siteKey: String) async {
    guard await checkInGate.enter() else { return }
    defer { Task { await self.checkInGate.leave() } }

    guard store.isEnabled, let config = store.config else { return }
    let tracker = IOSBackgroundLocationManager.shared
    if tracker.isTrackingSession {
      log("Ignored: a session is already being tracked")
      return
    }
    if db.hasOpenSession(workerId: config.workerId, startOfTodayUtc: Self.startOfTodayUtc()) {
      log("Ignored: already checked in")
      return
    }

    // Today's assignment at this site that wasn't worked or tried yet today. After a check-out on
    // site the region reports "inside" again, and this keeps it from checking the worker back in.
    let today = Self.localDate()
    let candidates = config.assignments
      .filter { $0.assignedDate == today && $0.siteKey == siteKey }
      .sorted { $0.sortKey < $1.sortKey }
    guard !candidates.isEmpty else {
      log("Ignored: no assignment today at \(siteKey)")
      return
    }
    let used = db.assignmentIdsUsed(workerId: config.workerId, localDate: today, assignmentIds: candidates.map { $0.id })
    guard let assignment = candidates.first(where: { !used.contains($0.id) }),
          let site = config.sites.first(where: { $0.key == assignment.siteKey }) else {
      log("Ignored: today's assignments at this site already have a session")
      return
    }

    // Confirm the position with a fresh, accurate, real fix.
    var candidate = tracker.lastLocationFix.flatMap { Self.isUsable($0) ? $0 : nil }
    if candidate == nil {
      candidate = await currentFix()
    }
    guard let fix = candidate, Self.isUsable(fix) else {
      log("Not checked in: no accurate position")
      return
    }
    if IOSBackgroundLocationManager.isMock(fix) {
      // Fake GPS: no automatic check-in. The worker can still check in by hand, which flags it.
      log("Not checked in: position comes from a simulated location")
      return
    }
    let siteLocation = CLLocation(latitude: site.latitude, longitude: site.longitude)
    let distance = fix.distance(from: siteLocation)
    guard distance <= site.radius + min(fix.horizontalAccuracy, Self.accuracyAllowance) else {
      log("Not checked in: \(Int(distance)) m from \(site.name ?? siteKey), radius \(Int(site.radius)) m")
      return
    }

    // Check again right before writing: the worker may have tapped Check In while we waited for the
    // position. Already checked in means there's nothing to do, and that is fine.
    if tracker.isTrackingSession ||
        db.hasOpenSession(workerId: config.workerId, startOfTodayUtc: Self.startOfTodayUtc()) {
      log("Not checked in automatically: already checked in")
      return
    }

    // Record the check-in locally first, so it survives no signal and a killed process.
    let sessionId = UUID().uuidString.lowercased()
    let startTime = Date()
    let payloadObject: [String: Any] = [
      "id": sessionId,
      "worker_id": config.workerId,
      "company_id": config.companyId,
      "assignment_id": assignment.id,
      "start_time": AutoCheckInDb.isoUtc(startTime),
      "local_date": today,
      "latitude": fix.coordinate.latitude,
      "longitude": fix.coordinate.longitude,
      "accuracy": fix.horizontalAccuracy,
    ]
    guard let payloadData = try? JSONSerialization.data(withJSONObject: payloadObject, options: [.sortedKeys]),
          let payload = String(data: payloadData, encoding: .utf8),
          db.insertCheckIn(sessionId: sessionId, payload: payload, companyId: config.companyId,
                           workerId: config.workerId, assignment: assignment, startTime: startTime) else {
      log("Not checked in: could not save the session locally")
      return
    }
    log("Checked in at \(site.name ?? siteKey) (session \(sessionId.prefix(8)))")
    AutoCheckInEvents.emit(sessionId, "checked_in")

    // Start session tracking with all of today's sites, like the app does at check-in.
    let todaysFences: [GeofenceAssignment] = config.assignments
      .filter { $0.assignedDate == today }
      .compactMap { a in
        guard let s = config.sites.first(where: { $0.key == a.siteKey }) else { return nil }
        return GeofenceAssignment(id: a.id, latitude: s.latitude, longitude: s.longitude, radius: s.radius,
                                  type: a.refType, status: a.id == assignment.id ? "active" : "pending")
      }
    do {
      // start() also flushes the queue, which uploads this check-in.
      try tracker.start(
        workerId: config.workerId,
        assignmentId: assignment.id,
        companyId: config.companyId,
        supabaseConfig: SupabaseConfig(url: config.supabaseUrl, key: config.supabaseKey,
                                       locationName: site.name, accessToken: nil, sessionId: sessionId),
        deviceToken: config.deviceToken,
        deviceSecret: config.deviceSecret,
        geofenceAssignments: todaysFences,
        sessionId: sessionId
      )
    } catch {
      // The session is recorded; the app starts tracking for it when it's opened.
      LocationFileLogger.shared.error("AutoCheckIn", "Tracking could not start: \(error.localizedDescription)")
      let service = SupabaseService(
        config: SupabaseConfig(url: config.supabaseUrl, key: config.supabaseKey, locationName: nil, accessToken: nil),
        authenticator: DeviceAuthenticator()
      )
      _ = await flushPending(service: service)
    }

    let time = DateFormatter.localizedString(from: startTime, dateStyle: .none, timeStyle: .short)
    notify(id: Self.checkedInNotificationId,
           title: LocalizedStrings.get("autoCheckedInTitle"),
           body: LocalizedStrings.get("autoCheckedInBody", siteName: site.name, time: time))
  }

  private static func isUsable(_ location: CLLocation) -> Bool {
    location.horizontalAccuracy >= 0 &&
      location.horizontalAccuracy <= maxAccuracy &&
      -location.timestamp.timeIntervalSinceNow <= maxFixAge
  }

  private func currentFix() async -> CLLocation? {
    await withCheckedContinuation { (continuation: CheckedContinuation<CLLocation?, Never>) in
      DispatchQueue.main.async {
        // Only one fix at a time (check-ins are serialized by checkInGate).
        self.fixContinuation = continuation
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        self.fixManager = manager
        manager.requestLocation()
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.fixTimeout) { [weak self] in
          self?.finishFix(nil)
        }
      }
    }
  }

  /// Main thread only.
  private func finishFix(_ location: CLLocation?) {
    guard let continuation = fixContinuation else { return }
    fixContinuation = nil
    fixManager?.delegate = nil
    fixManager = nil
    continuation.resume(returning: location)
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard manager === fixManager else { return }
    finishFix(locations.last)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    guard manager === fixManager else { return }
    finishFix(nil)
  }

  // ─── Upload ─────────────────────────────────────────────────────────────

  /// Sends queued check-ins, oldest first. Returns how many the server accepted.
  func flushPending(service: SupabaseService) async -> Int {
    guard await uploadGate.enter() else { return 0 }
    defer { Task { await self.uploadGate.leave() } }

    var sent = 0
    for row in db.pending() {
      let response = await service.callSignedRpc(Self.rpcName, payload: row.payload)
      switch response.result {
      case .success:
        // The function returns "created" or "already_checked_in" (JSON string).
        if response.body?.contains("already_checked_in") == true {
          // Checked in some other way in the meantime: drop our copy, keep tracking, say nothing.
          db.markAlreadyCheckedIn(row.id)
          log("Auto check-in \(row.id.prefix(8)) dropped: already checked in")
          AutoCheckInEvents.emit(row.id, "already_checked_in")
        } else {
          db.markSynced(row.id)
          sent += 1
          AutoCheckInEvents.emit(row.id, "synced")
        }
      case .rejected:
        db.markRejected(row.id)
        onRejected(row)
        AutoCheckInEvents.emit(row.id, "rejected")
      case .retryable:
        return sent
      }
    }
    return sent
  }

  private func onRejected(_ row: PendingAutoCheckIn) {
    LocationFileLogger.shared.warning("AutoCheckIn", "Server refused auto check-in \(row.id.prefix(8))")
    let tracker = IOSBackgroundLocationManager.shared
    if tracker.currentSessionId == row.id {
      tracker.stop()
    }
    let siteName: String? = store.config.flatMap { config -> String? in
      let siteKey = config.assignments.first { $0.id == row.assignmentId }?.siteKey
      return config.sites.first { $0.key == siteKey }?.name
    }
    notify(id: Self.failedNotificationId,
           title: LocalizedStrings.get("autoCheckInFailedTitle"),
           body: LocalizedStrings.get("autoCheckInFailedBody", siteName: siteName))
  }

  // ─── Helpers ────────────────────────────────────────────────────────────

  private static func localDate() -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.timeZone = .current
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: Date())
  }

  /// Local midnight today, as a UTC timestamp in the same format the sessions use.
  private static func startOfTodayUtc() -> String {
    AutoCheckInDb.isoUtc(Calendar.current.startOfDay(for: Date()))
  }

  private func log(_ message: String) {
    NSLog("AutoCheckIn: \(message)")
    LocationFileLogger.shared.info("AutoCheckIn", message)
  }

  private func notify(id: String, title: String, body: String) {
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

/// Lets only one caller through at a time; others are turned away instead of waiting.
private actor Gate {
  private var busy = false
  func enter() -> Bool {
    if busy { return false }
    busy = true
    return true
  }
  func leave() { busy = false }
}

/// Wraps UIApplication background task time so the expiration handler can end it safely.
private final class BackgroundTask {
  private var id: UIBackgroundTaskIdentifier = .invalid

  static func begin(_ name: String) -> BackgroundTask {
    let task = BackgroundTask()
    task.id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak task] in task?.end() }
    return task
  }

  func end() {
    DispatchQueue.main.async {
      guard self.id != .invalid else { return }
      UIApplication.shared.endBackgroundTask(self.id)
      self.id = .invalid
    }
  }
}
