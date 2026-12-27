import Foundation
import CoreLocation

//  Config sent by JS in setAutoCheckOutConfig() 
// See AUTO_CHECKIN.md, "Automatic check-out".

/// The last site of one day's assignment list.
struct AutoCheckOutSite: Codable {
  let assignedDate: String // yyyy-MM-dd, the worker's local day
  let assignmentId: String
  let siteKey: String
  let latitude: Double
  let longitude: Double
  let radius: Double
  let name: String?
}

struct AutoCheckOutConfig: Codable {
  var enabled: Bool
  let workerId: String
  let supabaseUrl: String
  let supabaseKey: String
  /// Only transported from JS. Stored in the Keychain; the saved config keeps "" here.
  var deviceToken: String
  var deviceSecret: String
  /// At most one entry per day (today and the next 6 days).
  let lastSites: [AutoCheckOutSite]

  private enum CodingKeys: String, CodingKey {
    case enabled, workerId, supabaseUrl, supabaseKey, deviceToken, deviceSecret, lastSites
  }

  // Lenient: `{ "enabled": false }` has nothing else.
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? false
    workerId = try c.decodeIfPresent(String.self, forKey: .workerId) ?? ""
    supabaseUrl = try c.decodeIfPresent(String.self, forKey: .supabaseUrl) ?? ""
    supabaseKey = try c.decodeIfPresent(String.self, forKey: .supabaseKey) ?? ""
    deviceToken = try c.decodeIfPresent(String.self, forKey: .deviceToken) ?? ""
    deviceSecret = try c.decodeIfPresent(String.self, forKey: .deviceSecret) ?? ""
    lastSites = try c.decodeIfPresent([AutoCheckOutSite].self, forKey: .lastSites) ?? []
  }

  /// Copy without the device credentials, for storing in UserDefaults.
  func withoutCredentials() -> AutoCheckOutConfig {
    var copy = self
    copy.deviceToken = ""
    copy.deviceSecret = ""
    return copy
  }
}

/// Exit detection state of the tracked session. Persisted so a relaunch in the background (after
/// iOS killed the app) continues where it was. Belongs to one session id.
struct AutoCheckOutState: Codable, Equatable {
  let sessionId: String
  /// The phone's local date when tracking of this session started (yyyy-MM-dd). Picks the target.
  let sessionLocalDate: String
  /// The target the detection below refers to. A different day's last site (assignments edited)
  /// starts the detection over.
  var targetAssignmentId: String? = nil
  var targetSiteKey: String? = nil
  /// A usable fix was inside the target at least once.
  var arrived: Bool = false
  /// Exit candidate: time of the first clearly-outside fix, nil when there is none.
  var leftAt: Date? = nil
  var outsideFixes: Int = 0
  /// Latest clearly-outside fix (sent as the check-out position).
  var lastLatitude: Double? = nil
  var lastLongitude: Double? = nil
  var lastAccuracy: Double? = nil

  var hasCandidate: Bool { leftAt != nil }

  mutating func clearCandidate() {
    leftAt = nil
    outsideFixes = 0
    lastLatitude = nil
    lastLongitude = nil
    lastAccuracy = nil
  }

  mutating func resetDetection() {
    arrived = false
    clearCandidate()
  }
}

/// Automatic check-out settings and state. Own keys (TrackingStateStore.clear() runs at every
/// check-out), same App Group suite as the auto check-in settings. The device credentials are never
/// stored here; DeviceAuthenticator keeps them in the Keychain.
final class AutoCheckOutStore {
  static let shared = AutoCheckOutStore()

  private enum Keys {
    static let config = "autoCheckOut.config"
    static let state = "autoCheckOut.state"
  }

  private let defaults = UserDefaults(suiteName: "group.app.koord.tracking") ?? .standard

  /// Decoded config kept in memory: evaluate() and the accuracy checks read it for every fix.
  /// Only this process writes it; save() and clearAll() update the cache.
  private let cacheLock = NSLock()
  private var cachedConfig: AutoCheckOutConfig?
  private var cacheLoaded = false

  var config: AutoCheckOutConfig? {
    cacheLock.lock()
    defer { cacheLock.unlock() }
    if !cacheLoaded {
      cachedConfig = defaults.data(forKey: Keys.config).flatMap { try? JSONDecoder().decode(AutoCheckOutConfig.self, from: $0) }
      cacheLoaded = true
    }
    return cachedConfig
  }

  var isEnabled: Bool { config?.enabled == true }

  /// Saves the config without the credentials (store those with DeviceAuthenticator first).
  func save(_ config: AutoCheckOutConfig) {
    let stripped = config.withoutCredentials()
    cacheLock.lock()
    defer { cacheLock.unlock() }
    defaults.set(try? JSONEncoder().encode(stripped), forKey: Keys.config)
    cachedConfig = stripped
    cacheLoaded = true
  }

  /// Sign-out: removes the config and the detection state.
  func clearAll() {
    cacheLock.lock()
    defer { cacheLock.unlock() }
    defaults.removeObject(forKey: Keys.config)
    defaults.removeObject(forKey: Keys.state)
    cachedConfig = nil
    cacheLoaded = true
  }

  /// Callers hold AutoCheckOutManager's lock.
  var state: AutoCheckOutState? {
    get {
      guard let data = defaults.data(forKey: Keys.state) else { return nil }
      return try? JSONDecoder().decode(AutoCheckOutState.self, from: data)
    }
    set {
      if let newValue, let data = try? JSONEncoder().encode(newValue) {
        defaults.set(data, forKey: Keys.state)
      } else {
        defaults.removeObject(forKey: Keys.state)
      }
    }
  }
}

/// Automatic check-out, run in native code while a session is tracked (also with the app closed).
/// Contract: AUTO_CHECKIN.md, "Automatic check-out".
///
/// 1. evaluate(): IOSBackgroundLocationManager passes every fix it receives. Once the worker was
///    inside the last site of the session's day and then clearly outside it for 3 fixes and 5 min,
///    the check-out is confirmed.
/// 2. confirm(): writes an auto_checkouts row (status 0), stops tracking like stop(), posts a
///    notification and uploads.
/// 3. flushPending(): sends queued check-outs to end_work_session_from_device. Runs from every
///    SupabaseService.flushPendingEvents(), after the auto check-ins.
final class AutoCheckOutManager {
  static let shared = AutoCheckOutManager()

  private static let maxAccuracy: CLLocationAccuracy = 100
  private static let accuracyAllowance: CLLocationAccuracy = 50
  private static let maxFixAge: TimeInterval = 120
  private static let minOutsideFixes = 3
  private static let confirmDelay: TimeInterval = 5 * 60
  /// While a candidate is open, fixes come about once a second (best accuracy): count at most one
  /// per 20 s, so the 3 outside fixes are spread over time.
  private static let candidateEvaluationInterval: TimeInterval = 20
  /// Best accuracy while a candidate is open, but at most this long after leaving (battery).
  /// Afterwards the tracking mode's normal accuracy applies again.
  private static let bestAccuracyLimit: TimeInterval = 10 * 60
  private static let rpcName = "end_work_session_from_device"
  private static let checkedOutNotificationId = "koord.auto.checkout"
  private static let failedNotificationId = "koord.auto.checkout.failed"

  private enum ConfirmResult {
    case checkedOut
    /// The session already has a check-out row; ignored.
    case duplicate
    /// Conditions no longer hold (came back, tracking stopped, turned off) or saving failed.
    case aborted
  }

  private struct StepResult {
    var candidateChanged = false
    var confirm = false
    var message: String?
  }

  private let store = AutoCheckOutStore.shared
  private let db = AutoCheckInDb.shared
  private let stateStore = TrackingStateStore.shared

  /// Guards the persisted state and the fields below. Never held while calling into
  /// IOSBackgroundLocationManager (its main-thread work reads isCandidateOpen).
  private let lock = NSLock()
  /// Time of the last fix evaluated (throttling while a candidate is open). In memory only.
  private var lastEvaluatedFixAt: Date?
  /// Session whose confirmation is running, so later fixes don't start a second one.
  private var confirmingSessionId: String?
  /// Session that already had a check-out row when it was confirmed again.
  private var ignoredSessionId: String?
  /// The open candidate passed bestAccuracyLimit and the accuracy was set back. In memory only.
  private var bestAccuracyExpired = false

  private init() {}

  //  Configuration (called from JS) 

  func configure(_ config: AutoCheckOutConfig) {
    guard config.enabled else {
      disable()
      return
    }
    // Credentials go to the Keychain only; the stored config has them blanked.
    if !config.deviceToken.isEmpty, !config.deviceSecret.isEmpty {
      DeviceAuthenticator().storeCredentials(token: config.deviceToken, secret: config.deviceSecret)
    }
    let wasEnabled = store.isEnabled
    store.save(config)
    if !wasEnabled {
      log("Turned on (\(config.lastSites.count) days)")
    }
  }

  /// Switch off. The saved config keeps the server address (queued check-outs still upload) and
  /// the detection state is cleared.
  func disable() {
    if var existing = store.config, existing.enabled {
      existing.enabled = false
      store.save(existing)
      log("Turned off")
    }
    lock.lock()
    var hadCandidate = false
    if var state = store.state, state.arrived || state.hasCandidate {
      hadCandidate = state.hasCandidate
      state.resetDetection()
      store.state = state
    }
    lastEvaluatedFixAt = nil
    bestAccuracyExpired = false
    lock.unlock()
    if hadCandidate {
      IOSBackgroundLocationManager.shared.applyAutoCheckOutAccuracy()
    }
  }

  //  Session lifecycle (IOSBackgroundLocationManager) 

  /// start(): a different session id gets a fresh state with today's date. Resuming the same
  /// session id keeps it.
  func sessionStarted(sessionId: String) {
    lock.lock()
    defer { lock.unlock() }
    let current = store.state
    guard !sessionId.isEmpty else {
      // No session id, nothing to send a check-out for.
      if current != nil { store.state = nil }
      return
    }
    guard current?.sessionId != sessionId else { return }
    store.state = AutoCheckOutState(sessionId: sessionId, sessionLocalDate: AutoCheckInDb.localDate())
    lastEvaluatedFixAt = nil
    bestAccuracyExpired = false
  }

  /// stop() (manual, remote or automatic check-out): forget the state. Taken under the lock, so a
  /// confirmation running at the same time either saved its row before or sees no state after.
  func sessionStopped() {
    lock.lock()
    store.state = nil
    lastEvaluatedFixAt = nil
    bestAccuracyExpired = false
    lock.unlock()
  }

  /// An exit candidate is open for the tracked session (diagnostics, location accuracy).
  var isCandidateOpen: Bool {
    guard store.isEnabled, let sessionId = stateStore.sessionId else { return false }
    lock.lock()
    defer { lock.unlock() }
    guard let state = store.state else { return false }
    return state.sessionId == sessionId && state.hasCandidate
  }

  /// Best location accuracy wanted: a candidate is open and the worker left less than 10 min ago.
  var wantsBestAccuracy: Bool {
    guard store.isEnabled, let sessionId = stateStore.sessionId else { return false }
    lock.lock()
    defer { lock.unlock() }
    guard let state = store.state, state.sessionId == sessionId, let leftAt = state.leftAt else { return false }
    return Date().timeIntervalSince(leftAt) < Self.bestAccuracyLimit
  }

  //  Exit detection 

  /// Main thread. Called for every fix the session tracker receives, before any upload throttling.
  func evaluate(_ location: CLLocation) {
    let tracker = IOSBackgroundLocationManager.shared
    guard tracker.isTrackingSession, let sessionId = tracker.currentSessionId, !sessionId.isEmpty else { return }
    guard let config = store.config, config.enabled, config.workerId == stateStore.workerId else { return }

    // Usable fix: accurate, recent, real.
    let accuracy = location.horizontalAccuracy
    guard accuracy > 0, accuracy <= Self.maxAccuracy,
          -location.timestamp.timeIntervalSinceNow <= Self.maxFixAge,
          !IOSBackgroundLocationManager.isMock(location) else { return }

    lock.lock()
    let result = step(location, sessionId: sessionId, config: config)
    lock.unlock()

    if let message = result.message { log(message) }
    if result.candidateChanged {
      tracker.applyAutoCheckOutAccuracy()
    }
    if result.confirm {
      startConfirmation(sessionId: sessionId)
    }
  }

  /// Caller holds `lock`.
  private func step(_ location: CLLocation, sessionId: String, config: AutoCheckOutConfig) -> StepResult {
    var result = StepResult()
    guard var state = store.state, state.sessionId == sessionId,
          confirmingSessionId != sessionId, ignoredSessionId != sessionId else {
      return result
    }
    let sessionLocalDate = state.sessionLocalDate
    // No entry for the session's day  no automatic check-out for this session.
    guard let target = config.lastSites.first(where: { $0.assignedDate == sessionLocalDate }) else {
      return result
    }
    let original = state
    defer {
      if state != original { store.state = state }
    }

    // The day's last site changed (assignments edited): start over for the new one.
    if state.targetAssignmentId != target.assignmentId || state.targetSiteKey != target.siteKey {
      if state.targetAssignmentId != nil, state.arrived || state.hasCandidate {
        result.message = "Last site of the day changed, exit detection starts over"
      }
      result.candidateChanged = state.hasCandidate
      state.targetAssignmentId = target.assignmentId
      state.targetSiteKey = target.siteKey
      state.resetDetection()
    }

    // Best accuracy only for the first 10 min of a candidate: switch back once, then keep evaluating.
    if let leftAt = state.leftAt, !bestAccuracyExpired,
       Date().timeIntervalSince(leftAt) >= Self.bestAccuracyLimit {
      bestAccuracyExpired = true
      result.candidateChanged = true
      result.message = "Exit not confirmed within 10 min, back to normal accuracy"
    }

    // While a candidate is open, at most one fix per 20 s (an older fix is skipped too).
    if state.hasCandidate, let last = lastEvaluatedFixAt,
       location.timestamp.timeIntervalSince(last) < Self.candidateEvaluationInterval {
      return result
    }
    lastEvaluatedFixAt = location.timestamp

    let accuracy = location.horizontalAccuracy
    let distance = location.distance(from: CLLocation(latitude: target.latitude, longitude: target.longitude))
    let name = target.name ?? target.siteKey

    if distance <= target.radius {
      // Inside.
      if !state.arrived {
        state.arrived = true
        result.message = "Arrived at the last site of the day (\(name))"
      }
      if state.hasCandidate {
        state.clearCandidate()
        result.candidateChanged = true
        result.message = "Back at \(name), automatic check-out cancelled"
      }
    } else if distance > target.radius + min(accuracy, Self.accuracyAllowance) {
      // Clearly outside. Only counts after the worker was at the site.
      guard state.arrived else { return result }
      if state.leftAt == nil {
        state.leftAt = location.timestamp
        state.outsideFixes = 1
        bestAccuracyExpired = false
        result.candidateChanged = true
        result.message = "Left \(name) (\(Int(distance)) m, accuracy \(Int(accuracy)) m), checking out after 5 min outside"
      } else {
        state.outsideFixes += 1
      }
      state.lastLatitude = location.coordinate.latitude
      state.lastLongitude = location.coordinate.longitude
      state.lastAccuracy = accuracy

      if let leftAt = state.leftAt,
         state.outsideFixes >= Self.minOutsideFixes,
         location.timestamp.timeIntervalSince(leftAt) >= Self.confirmDelay {
        confirmingSessionId = sessionId
        result.confirm = true
      }
    }
    // In between (inside the accuracy allowance): neither inside nor outside, ignored.
    return result
  }

  //  Confirmation 

  private func startConfirmation(sessionId: String) {
    log("Outside the last site for 5 min, checking out session \(sessionId.prefix(8))")
    // A relaunched app only gets a few seconds; ask for more to finish the upload.
    let task = BackgroundTask.begin("KoordAutoCheckOut")
    Task {
      let result = await AutoCheckInManager.shared.withCheckLock {
        await self.confirm(sessionId: sessionId)
      }
      self.finishConfirmation(sessionId: sessionId, duplicate: result == .duplicate)

      if result == .checkedOut, let service = self.uploadService() {
        // Full flush: a queued auto check-in of this session goes first, then the check-out,
        // then the session's last location events. A retryable result schedules the BG retry.
        await service.flushPendingEvents()
      }
      task.end()
    }
  }

  /// Sync so the lock isn't taken directly in an async context.
  private func finishConfirmation(sessionId: String, duplicate: Bool) {
    lock.lock()
    if confirmingSessionId == sessionId { confirmingSessionId = nil }
    if duplicate { ignoredSessionId = sessionId }
    lock.unlock()
  }

  /// Runs under AutoCheckInManager's check lock (one at a time with auto check-in work).
  private func confirm(sessionId: String) async -> ConfirmResult {
    let tracker = IOSBackgroundLocationManager.shared
    guard let config = store.config, config.enabled else {
      log("Not checked out: automatic check-out was turned off")
      return .aborted
    }
    guard tracker.isTrackingSession, tracker.currentSessionId == sessionId,
          stateStore.workerId == config.workerId else {
      log("Not checked out: session \(sessionId.prefix(8)) is no longer tracked")
      return .aborted
    }

    let saved: SavedCheckOut
    switch saveRow(sessionId: sessionId, config: config) {
    case .saved(let row):
      saved = row
    case .duplicate:
      log("Ignored: session \(sessionId.prefix(8)) already has an automatic check-out")
      return .duplicate
    case .failed(let reason):
      log("Not checked out: \(reason)")
      return .aborted
    }

    let name = saved.target.name ?? saved.target.siteKey
    log("Checked out at \(name) (session \(sessionId.prefix(8)), left at \(saved.endTime))")
    // Retry later without the app if the upload doesn't get through.
    tracker.scheduleBackgroundRefresh()

    // Send notification while still tracking (keeps background privileges)
    let time = DateFormatter.localizedString(from: saved.leftAt, dateStyle: .none, timeStyle: .short)
    AutoCheckInManager.shared.notify(id: Self.checkedOutNotificationId,
                                     title: LocalizedStrings.get("autoCheckedOutTitle"),
                                     body: LocalizedStrings.get("autoCheckedOutBody", siteName: saved.target.name, time: time))
    AutoCheckInEvents.emit(sessionId, "checked_out")

    // Stop tracking after notification is scheduled (marks the auto check-in ended, clears the
    // state above, re-arms auto check-in). Not if the app stopped it meanwhile.
    if tracker.currentSessionId == sessionId {
      tracker.stop()
    }

    return .checkedOut
  }

  private struct SavedCheckOut {
    let target: AutoCheckOutSite
    let leftAt: Date
    let endTime: String
  }

  private enum SaveResult {
    case saved(SavedCheckOut)
    case duplicate
    case failed(String)
  }

  /// Checks the state again and inserts the auto_checkouts row, under the lock: a stop() at the
  /// same time clears the state, so it either comes after the row is saved or this sees no state
  /// and saves nothing.
  private func saveRow(sessionId: String, config: AutoCheckOutConfig) -> SaveResult {
    lock.lock()
    defer { lock.unlock() }
    guard let state = store.state, state.sessionId == sessionId, state.arrived,
          let leftAt = state.leftAt, state.outsideFixes >= Self.minOutsideFixes,
          let latitude = state.lastLatitude, let longitude = state.lastLongitude,
          let accuracy = state.lastAccuracy else {
      return .failed("the worker came back or tracking stopped")
    }
    let sessionLocalDate = state.sessionLocalDate
    guard let target = config.lastSites.first(where: { $0.assignedDate == sessionLocalDate }),
          target.assignmentId == state.targetAssignmentId else {
      return .failed("the last site of the day changed")
    }
    let endTime = AutoCheckInDb.isoUtc(leftAt)
    let payloadObject: [String: Any] = [
      "session_id": sessionId,
      "worker_id": config.workerId,
      "assignment_id": target.assignmentId,
      "end_time": endTime,
      "latitude": latitude,
      "longitude": longitude,
      "accuracy": accuracy,
    ]
    guard let payloadData = try? JSONSerialization.data(withJSONObject: payloadObject, options: [.sortedKeys]),
          let payload = String(data: payloadData, encoding: .utf8) else {
      return .failed("could not build the payload")
    }
    let inserted = db.insertCheckOut(NewAutoCheckOut(sessionId: sessionId, payload: payload,
                                                     workerId: config.workerId,
                                                     assignmentId: target.assignmentId, endTime: endTime))
    guard inserted else {
      return db.hasCheckOut(sessionId: sessionId) ? .duplicate : .failed("could not save the check-out locally")
    }
    return .saved(SavedCheckOut(target: target, leftAt: leftAt, endTime: endTime))
  }

  //  Upload 

  /// Service for the check-out uploads: server address from the saved check-out config,
  /// credentials from the Keychain. nil without a config.
  private func uploadService() -> SupabaseService? {
    guard let config = store.config, !config.supabaseUrl.isEmpty, !config.supabaseKey.isEmpty else { return nil }
    return SupabaseService(
      config: SupabaseConfig(url: config.supabaseUrl, key: config.supabaseKey, locationName: nil, accessToken: nil),
      authenticator: DeviceAuthenticator()
    )
  }

  /// Sends queued check-outs (status 0), oldest first. Returns how many the server ended.
  /// Shares the auto check-in upload lock. `fallback` is used when there is no saved config.
  func flushPending(fallback: SupabaseService) async -> Int {
    guard db.hasPendingCheckOuts() else { return 0 }
    let service = uploadService() ?? fallback
    return await AutoCheckInManager.shared.withUploadLock {
      await self.uploadQueued(service: service)
    }
  }

  /// Caller holds the upload lock.
  private func uploadQueued(service: SupabaseService) async -> Int {
    var ended = 0
    var retryLater = false
    for row in db.pendingCheckOuts() {
      let response = await service.callSignedRpc(Self.rpcName, payload: row.payload)
      switch response.result {
      case .success:
        // The function returns a JSON string: "ended", "already_ended" or "missing".
        // "already_ended" first: it contains "ended".
        let body = response.body ?? ""
        if body.contains("already_ended") {
          guard db.updateQueuedCheckOut(row.sessionId, to: AutoCheckInDb.checkOutAlreadyEnded) else { continue }
          log("Auto check-out \(row.sessionId.prefix(8)): session was already ended")
          AutoCheckInEvents.emit(row.sessionId, "checkout_already_ended")
        } else if body.contains("ended") {
          guard db.updateQueuedCheckOut(row.sessionId, to: AutoCheckInDb.checkOutEnded) else { continue }
          ended += 1
          AutoCheckInEvents.emit(row.sessionId, "checkout_synced")
        } else if body.contains("missing") {
          // The session isn't on the server yet (offline check-in). Other rows may go through.
          log("Auto check-out \(row.sessionId.prefix(8)): session not on the server yet, retry later")
          retryLater = true
        } else {
          LocationFileLogger.shared.warning("AutoCheckOut", "Unexpected answer for \(row.sessionId.prefix(8)): \(body.prefix(80)) - retry later")
          IOSBackgroundLocationManager.shared.scheduleBackgroundRefresh()
          return ended
        }
      case .rejected:
        guard db.updateQueuedCheckOut(row.sessionId, to: AutoCheckInDb.checkOutRefused) else { continue }
        onRejected(row)
        AutoCheckInEvents.emit(row.sessionId, "checkout_rejected")
      case .retryable:
        IOSBackgroundLocationManager.shared.scheduleBackgroundRefresh()
        return ended
      }
    }
    if retryLater {
      IOSBackgroundLocationManager.shared.scheduleBackgroundRefresh()
    }
    return ended
  }

  private func onRejected(_ row: PendingAutoCheckOut) {
    LocationFileLogger.shared.warning("AutoCheckOut", "Server refused auto check-out \(row.sessionId.prefix(8))")
    let siteName = store.config?.lastSites.first { $0.assignmentId == row.assignmentId }?.name
    AutoCheckInManager.shared.notify(id: Self.failedNotificationId,
                                     title: LocalizedStrings.get("autoCheckOutFailedTitle"),
                                     body: LocalizedStrings.get("autoCheckOutFailedBody", siteName: siteName))
  }

  //  Helpers 

  private func log(_ message: String) {
    NSLog("AutoCheckOut: \(message)")
    LocationFileLogger.shared.info("AutoCheckOut", message)
  }
}
