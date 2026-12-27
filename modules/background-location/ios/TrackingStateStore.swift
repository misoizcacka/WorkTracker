import Foundation
import CoreLocation

final class TrackingStateStore {
  static let shared = TrackingStateStore()

  //  App Group identifier 
  // This MUST match the App Group you add in Xcode > Signing & Capabilities:
  //   "group.app.koord.tracking"
  // Using an App Group UserDefaults suite means the state is accessible from
  // both the main app process AND the CLLocationManager delegate running in a
  // relaunched background process after a process kill.
  //
  // If the App Group is not yet configured (simulator or unsigned build), we
  // gracefully fall back to standard UserDefaults so the app still runs.
  private static let appGroupSuite = "group.app.koord.tracking"

  private let defaults: UserDefaults
  private let decoder = JSONDecoder()
  private let encoder = JSONEncoder()
  private let insideStateLock = NSLock()

  private enum Keys {
    static let workerId          = "bg.workerId"
    static let sessionId         = "bg.sessionId"
    static let assignmentId      = "bg.assignmentId"
    static let companyId         = "bg.companyId"
    static let supabaseConfig    = "bg.supabaseConfig"
    static let geofenceAssignments = "bg.geofenceAssignments"
    static let lastInsideStates  = "bg.lastInsideStates"
    static let lastLatitude      = "bg.lastLatitude"
    static let lastLongitude     = "bg.lastLongitude"
    static let lastLocationEventAt = "bg.lastLocationEventAt"
    /// Written every time a location update fires while the process is alive.
    /// On relaunch, if this is far in the past we know tracking was interrupted.
    static let lastProcessHeartbeatAt = "bg.lastProcessHeartbeatAt"
    /// Current tracking mode (PASSIVE, EXIT_PENDING, or ACTIVE)
    static let trackingMode = "bg.trackingMode"
    /// Flag indicating if exit verification is in progress
    static let isExitPending = "bg.isExitPending"
    static let isPaused = "bg.isPaused"
    /// Flag indicating if passive monitoring (auto check-in) is active
    static let isPassiveMonitoring = "bg.isPassiveMonitoring"
    /// Last time SessionStateChecker asked the server about the tracked session
    static let lastSessionStateCheckAt = "bg.lastSessionStateCheckAt"
  }

  private init() {
    if let suite = UserDefaults(suiteName: TrackingStateStore.appGroupSuite) {
      defaults = suite
      NSLog("TrackingStateStore: using App Group UserDefaults (\(TrackingStateStore.appGroupSuite))")
    } else {
      defaults = UserDefaults.standard
      NSLog("TrackingStateStore: App Group not available — falling back to standard UserDefaults. State may not survive process kill.")
    }
  }

  //  Session identity 

  var workerId: String? {
    get { defaults.string(forKey: Keys.workerId) }
    set { defaults.set(newValue, forKey: Keys.workerId) }
  }

  /// Work session the native tracking belongs to. Used to tell a new check-in from the same shift.
  var sessionId: String? {
    get { defaults.string(forKey: Keys.sessionId) }
    set { defaults.set(newValue, forKey: Keys.sessionId) }
  }

  var assignmentId: String? {
    get { defaults.string(forKey: Keys.assignmentId) }
    set { defaults.set(newValue, forKey: Keys.assignmentId) }
  }

  var companyId: String? {
    get { defaults.string(forKey: Keys.companyId) }
    set { defaults.set(newValue, forKey: Keys.companyId) }
  }

  //  Supabase config 

  var supabaseConfig: SupabaseConfig? {
    get {
      guard let data = defaults.data(forKey: Keys.supabaseConfig),
            let stored = try? decoder.decode(SupabaseConfig.self, from: data) else { return nil }
      if stored.accessToken != nil {
        // Saved by an older build with the access token inside: rewrite it without.
        let stripped = stored.withoutAccessToken()
        if let strippedData = try? encoder.encode(stripped) {
          defaults.set(strippedData, forKey: Keys.supabaseConfig)
        }
        return stripped
      }
      return stored
    }
    set {
      // The access token is never persisted.
      if let newValue, let data = try? encoder.encode(newValue.withoutAccessToken()) {
        defaults.set(data, forKey: Keys.supabaseConfig)
      } else {
        defaults.removeObject(forKey: Keys.supabaseConfig)
      }
    }
  }

  //  Geofence assignments 

  var geofenceAssignments: [GeofenceAssignment] {
    get {
      guard let data = defaults.data(forKey: Keys.geofenceAssignments),
            let assignments = try? decoder.decode([GeofenceAssignment].self, from: data) else {
        return []
      }
      return assignments
    }
    set {
      if let data = try? encoder.encode(newValue) {
        defaults.set(data, forKey: Keys.geofenceAssignments)
      } else {
        defaults.removeObject(forKey: Keys.geofenceAssignments)
      }
    }
  }

  //  Inside-state tracking 

  var lastInsideStates: [String: Bool] {
    get { defaults.dictionary(forKey: Keys.lastInsideStates) as? [String: Bool] ?? [:] }
    set { defaults.set(newValue, forKey: Keys.lastInsideStates) }
  }

  func updateInsideState(for assignmentId: String, isInside: Bool) {
    // Read-modify-write of one dictionary: serialized, callers run on different threads.
    insideStateLock.lock()
    defer { insideStateLock.unlock() }
    var states = lastInsideStates
    states[assignmentId] = isInside
    lastInsideStates = states
  }

  func insideState(for assignmentId: String) -> Bool? {
    lastInsideStates[assignmentId]
  }

  //  Last known location 

  var lastKnownLocation: CLLocationCoordinate2D? {
    get {
      guard defaults.object(forKey: Keys.lastLatitude) != nil,
            defaults.object(forKey: Keys.lastLongitude) != nil else {
        return nil
      }
      return CLLocationCoordinate2D(
        latitude: defaults.double(forKey: Keys.lastLatitude),
        longitude: defaults.double(forKey: Keys.lastLongitude)
      )
    }
    set {
      if let newValue {
        defaults.set(newValue.latitude, forKey: Keys.lastLatitude)
        defaults.set(newValue.longitude, forKey: Keys.lastLongitude)
      } else {
        defaults.removeObject(forKey: Keys.lastLatitude)
        defaults.removeObject(forKey: Keys.lastLongitude)
      }
    }
  }

  //  Last event time 

  var lastLocationEventAt: Date? {
    get { defaults.object(forKey: Keys.lastLocationEventAt) as? Date }
    set { defaults.set(newValue, forKey: Keys.lastLocationEventAt) }
  }

  //  Tracking mode 

  var trackingMode: TrackingMode {
    get {
      guard let rawValue = defaults.string(forKey: Keys.trackingMode),
            let mode = TrackingMode(rawValue: rawValue) else {
        return .passive  // Default to PASSIVE
      }
      return mode
    }
    set { defaults.set(newValue.rawValue, forKey: Keys.trackingMode) }
  }

  /// The mode saved by the running session, or nil if none was saved (fresh check-in,
  /// or after stop() cleared the store). Used to resume in the same mode after a relaunch.
  var savedTrackingMode: TrackingMode? {
    guard let rawValue = defaults.string(forKey: Keys.trackingMode) else { return nil }
    return TrackingMode(rawValue: rawValue)
  }

  var isExitPending: Bool {
    get { defaults.bool(forKey: Keys.isExitPending) }
    set { defaults.set(newValue, forKey: Keys.isExitPending) }
  }

  /// The tracked session is on a break: the session stays open, no location is recorded.
  var isPaused: Bool {
    get { defaults.bool(forKey: Keys.isPaused) }
    set { defaults.set(newValue, forKey: Keys.isPaused) }
  }

  var isPassiveMonitoring: Bool {
    get { defaults.bool(forKey: Keys.isPassiveMonitoring) }
    set { defaults.set(newValue, forKey: Keys.isPassiveMonitoring) }
  }

  var lastSessionStateCheckAt: Date? {
    get { defaults.object(forKey: Keys.lastSessionStateCheckAt) as? Date }
    set { defaults.set(newValue, forKey: Keys.lastSessionStateCheckAt) }
  }

  //  Session check 

  var isSessionActive: Bool {
    workerId != nil && assignmentId != nil && companyId != nil
  }

  //  Process heartbeat 
  // Written on every location update tick while the process is alive.
  // On relaunch after a force-swipe, if this timestamp is old we can surface
  // a "tracking was paused" warning to the worker.

  var lastProcessHeartbeatAt: Date? {
    get { defaults.object(forKey: Keys.lastProcessHeartbeatAt) as? Date }
    set { defaults.set(newValue, forKey: Keys.lastProcessHeartbeatAt) }
  }

  /// Seconds since the last process heartbeat, or -1 if never recorded.
  /// Values > 600 (10 min) reliably indicate a tracking gap on iOS.
  var trackingGapSeconds: Int {
    guard let last = lastProcessHeartbeatAt else { return -1 }
    return Int(-last.timeIntervalSinceNow)
  }

  //  Lifecycle 

  /// Forget the tracking mode, EXIT_PENDING flag and inside/outside states, but keep the
  /// session details. Used when start() begins a session that differs from the stored one.
  func clearModeState() {
    [
      Keys.trackingMode,
      Keys.isExitPending,
      Keys.lastInsideStates,
    ].forEach(defaults.removeObject(forKey:))
  }

  /// The old passive-monitoring build stored workerId and geofenceAssignments without a session,
  /// plus bg.isPassiveMonitoring. Remove them, but only while no session is tracked.
  func clearLegacyPassiveState() {
    guard defaults.object(forKey: Keys.isPassiveMonitoring) != nil, !isSessionActive else { return }
    [
      Keys.isPassiveMonitoring,
      Keys.workerId,
      Keys.geofenceAssignments,
      Keys.lastInsideStates,
    ].forEach(defaults.removeObject(forKey:))
    NSLog("TrackingStateStore: removed leftover passive-monitoring state")
  }

  func clear() {
    [
      Keys.workerId,
      Keys.sessionId,
      Keys.assignmentId,
      Keys.companyId,
      Keys.supabaseConfig,
      Keys.geofenceAssignments,
      Keys.lastInsideStates,
      Keys.lastLatitude,
      Keys.lastLongitude,
      Keys.lastLocationEventAt,
      Keys.lastProcessHeartbeatAt,
      Keys.trackingMode,
      Keys.isExitPending,
      Keys.isPaused,
      Keys.isPassiveMonitoring,
      Keys.lastSessionStateCheckAt,
    ].forEach(defaults.removeObject(forKey:))
  }
}
