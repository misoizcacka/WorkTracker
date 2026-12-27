import Foundation
import CoreLocation
import UIKit
import BackgroundTasks

/// Session location tracking.
///
/// Threading: every CLLocationManager call and every change of the tracking state (currentMode,
/// currentModeIsActive, trackingMode, shouldTreatNextLocationAsReconcile, the timers) happens on
/// the main thread. Public entry points are called from Expo's module queue, Swift Tasks and
/// BGTask handlers, so they hop to main (runOnMain / MainActor). The shared instance is first
/// created at app launch on the main thread, so CoreLocation delivers delegate calls there.
final class IOSBackgroundLocationManager: NSObject, CLLocationManagerDelegate {
  static let shared = IOSBackgroundLocationManager()

  //  Liveness flag 
  // Mirrors Android's PeriodicLocationTrackingService.isRunning AtomicBoolean.
  // Read by getDiagnostics() to report whether the tracker is currently active.
  // Set and read from several threads, so guarded by a lock.
  private static let runningLock = NSLock()
  private static var runningFlag = false
  private(set) static var isRunning: Bool {
    get {
      runningLock.lock()
      defer { runningLock.unlock() }
      return runningFlag
    }
    set {
      runningLock.lock()
      runningFlag = newValue
      runningLock.unlock()
    }
  }

  //  BGTaskScheduler identifier 
  // Must be added to Info.plist under "Permitted background task scheduler identifiers":
  //   app.koordinate.location.refresh
  static let bgTaskIdentifier = "app.koordinate.location.refresh"

  //  Tracking intervals (mirrors Android Constants) 
  // Active = worker travelling outside geofence: frequent updates
  // Exit Pending = verifying exit with GPS: very frequent updates
  // Passive = worker on site inside geofence: infrequent updates
  // Indoor passive = faster exit detection for WiFi-based locations
  private let activeInterval: TimeInterval  = 1 * 60   //  1 min (match Android)
  private let exitPendingInterval: TimeInterval = 30   // 30 sec (EXIT_PENDING mode)
  private let passiveIndoorInterval: TimeInterval = 2 * 60   //  2 min (indoor - faster exit detection)
  private let passiveOutdoorInterval: TimeInterval = 5 * 60   //  5 min (outdoor - battery efficient)

  private let locationManager = CLLocationManager()
  private let stateStore = TrackingStateStore.shared
  private let authenticator = DeviceAuthenticator()

  // Main thread only (see the class comment).
  // nil = no location updates have been configured yet. Starting at .passive made the first
  // switchToMode(.passive) a no-op, so on-site check-ins never started location updates.
  private var currentMode: TrackingMode?
  private var currentModeIsActive: Bool?  // Deprecated: use currentMode instead
  private var periodicTimer: Timer?  // Force location updates at regular intervals
  private var exitPendingTimeoutWork: DispatchWorkItem?  // EXIT_PENDING time limit
  private let exitPendingTimeout: TimeInterval = 10 * 60  // give up verifying after 10 min
  private var shouldTreatNextLocationAsReconcile = false
  private var geofenceRetryScheduled = false
  private static let geofenceRetryDelay: TimeInterval = 60  // seconds between geofence re-registration retries

  private override init() {
    super.init()
    locationManager.delegate = self
    locationManager.allowsBackgroundLocationUpdates = true
    // MUST be false for continuous updates (iOS 16.4+ requirement)
    locationManager.pausesLocationUpdatesAutomatically = false
    locationManager.activityType = .other

    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAppBecameActive),
      name: UIApplication.didBecomeActiveNotification,
      object: nil
    )
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  //  Authorization 

  func authorizationStatus() -> String {
    switch locationManager.authorizationStatus {
    case .notDetermined:   return "not_determined"
    case .restricted:      return "restricted"
    case .denied:          return "denied"
    case .authorizedAlways: return "authorized_always"
    case .authorizedWhenInUse: return "authorized_when_in_use"
    @unknown default:      return "unknown"
    }
  }

  func requestWhenInUseAuthorization() {
    runOnMain { [weak self] in
      self?.locationManager.requestWhenInUseAuthorization()
    }
  }

  func requestAlwaysAuthorization() {
    runOnMain { [weak self] in
      self?.locationManager.requestAlwaysAuthorization()
    }
  }

  //  Start / Stop 

  func start(
    workerId: String,
    assignmentId: String,
    companyId: String,
    supabaseConfig: SupabaseConfig,
    // nil = keep the credentials already in the Keychain (automatic check-in passes nil).
    deviceToken: String?,
    deviceSecret: String?,
    geofenceAssignments: [GeofenceAssignment],
    sessionId: String = ""
  ) throws {
    // Session tracking works with "When In Use" too: started in the foreground with
    // allowsBackgroundLocationUpdates, it keeps running in the background. Region monitoring
    // (session geofences, auto check-in) still needs "Always", see registerGeofences().
    let authStatus = locationManager.authorizationStatus
    guard authStatus == .authorizedAlways || authStatus == .authorizedWhenInUse else {
      if authStatus == .notDetermined {
        runOnMain { [weak self] in
          self?.locationManager.requestAlwaysAuthorization()
        }
      }
      throw NSError(
        domain: "BackgroundLocation",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Location permission is required to track the work session."]
      )
    }

    // A different work session means a new check-in. Don't inherit the previous session's mode,
    // EXIT_PENDING flag or inside/outside state, even if stop() was never called for it (e.g. the
    // shift was ended while the app was closed). The session ID also catches a new check-in to the
    // same assignment; without it, fall back to comparing worker and assignment.
    let isSameSession: Bool
    if !sessionId.isEmpty {
      isSameSession = stateStore.sessionId == sessionId
    } else {
      isSameSession = stateStore.workerId == workerId && stateStore.assignmentId == assignmentId
    }
    if !isSameSession {
      stateStore.clearModeState()
      stateStore.isPaused = false
    }
    // Automatic check-out: a new session id gets a fresh exit-detection state and today's date.
    AutoCheckOutManager.shared.sessionStarted(sessionId: sessionId)

    // Regions of the session stored before this one (e.g. a shift ended while the app was closed),
    // read before they are replaced. registerGeofences() removes them although a session is active.
    let previousRegionIds = Set(stateStore.geofenceAssignments.map { $0.id })
    stateStore.sessionId   = sessionId
    stateStore.workerId    = workerId
    stateStore.assignmentId = assignmentId
    stateStore.companyId   = companyId
    stateStore.supabaseConfig = supabaseConfig
    stateStore.geofenceAssignments = geofenceAssignments
    if let deviceToken = deviceToken, let deviceSecret = deviceSecret {
      authenticator.storeCredentials(token: deviceToken, secret: deviceSecret)
    }

    // Remember that this site had a session today, so auto check-in doesn't check in there again
    // after a check-out on site.
    AutoCheckInManager.shared.recordSiteVisited(assignmentId: assignmentId)

    // The app calls start() again when it reopens. During a break that must not resume recording.
    if stateStore.isPaused {
      LocationFileLogger.shared.info("Service", "start() during a break: session saved, recording stays paused.")
      return
    }

    IOSBackgroundLocationManager.isRunning = true

    // On the main thread, queued in order with stop()'s and arm()'s region work.
    let resetMode = !isSameSession
    runOnMain { [weak self] in
      guard let self = self else { return }
      if resetMode {
        // A new session configures location updates from scratch.
        self.currentMode = nil
        self.currentModeIsActive = nil
      }
      self.registerGeofences(assignments: geofenceAssignments, staleIds: previousRegionIds)
      self.switchToMode(self.initialMode())
      self.locationManager.startMonitoringSignificantLocationChanges()
      self.shouldTreatNextLocationAsReconcile = true
      self.locationManager.requestLocation()
    }

    scheduleBackgroundRefresh()

    LocationFileLogger.shared.info("Service", "Location tracking started: \(geofenceAssignments.count) geofences registered")
    
    flushPendingEvents()
  }

  /// Resumes tracking of the stored session (app relaunch, end of a break, BG task, permission
  /// granted again). Runs on the main thread; called from elsewhere it hops there.
  func resumeFromStoredState() {
    guard Thread.isMainThread else {
      DispatchQueue.main.async { [weak self] in
        self?.resumeFromStoredState()
      }
      return
    }
    guard stateStore.workerId != nil,
          stateStore.assignmentId != nil,
          stateStore.companyId != nil,
          stateStore.supabaseConfig != nil else {
      return
    }
    // On a break: the session stays open, recording resumes when the worker ends the break.
    guard !stateStore.isPaused else {
      LocationFileLogger.shared.info("Service", "Session is on a break - not resuming tracking.")
      return
    }
    // "When In Use" only allows starting location updates while the app is in use. Relaunched in
    // the background (BG task, launch without UI), keep the session stored: JS start() or
    // didBecomeActive (reconcileCurrentState) resumes it in the foreground.
    // Main thread (checked above), so the main-actor UIApplication state can be read here.
    let appIsActive = MainActor.assumeIsolated { UIApplication.shared.applicationState == .active }
    if locationManager.authorizationStatus == .authorizedWhenInUse, !appIsActive {
      LocationFileLogger.shared.info("Service", "When In Use and app not active: tracking resumes when the app is opened.")
      return
    }

    IOSBackgroundLocationManager.isRunning = true

    // FORCE-SWIPE DETECTION: Check if tracking was interrupted
    let gapSeconds = stateStore.trackingGapSeconds
    if gapSeconds > 600 {  // > 10 minutes
      LocationFileLogger.shared.warning("Service", "Tracking gap detected: \(gapSeconds)s since last update. Resuming from stored state after process kill.")
      NSLog("IOSBackgroundLocationManager: Detected \(gapSeconds)s tracking gap - likely force-swiped")
    } else if gapSeconds > 0 {
      LocationFileLogger.shared.info("Service", "Resuming tracking: \(gapSeconds)s gap (normal)")
    }

    registerGeofences(assignments: stateStore.geofenceAssignments)

    // Restart location updates in the saved mode (critical for post-force-swipe recovery).
    // Without this, a relaunch during EXIT_PENDING dropped back to PASSIVE and stopped verifying.
    let resumeMode = initialMode()
    switchToMode(resumeMode)

    locationManager.startMonitoringSignificantLocationChanges()
    shouldTreatNextLocationAsReconcile = true
    locationManager.requestLocation()

    scheduleBackgroundRefresh()
    flushPendingEvents()

    // The session may have been ended elsewhere while the app was closed: ask the server now
    // instead of waiting for the 15-min check. Stops tracking if it has ended.
    SessionStateChecker.shared.checkNow()
    
    LocationFileLogger.shared.info("Service", "Location tracking resumed: \(stateStore.geofenceAssignments.count) geofences, mode: \(resumeMode.rawValue)")
  }

  /// Mode to start in. An exit that was being verified (EXIT_PENDING) continues, with a fresh
  /// 10-min limit. Otherwise, if we have insideState for the current assignment, use that.
  /// Otherwise fall back to the saved mode from before the kill (if any). If both are unknown,
  /// default to ACTIVE (better to burn a bit more battery than miss an exit).
  private func initialMode() -> TrackingMode {
    // Relaunched during EXIT_PENDING: keep verifying. applyLocationConfiguration() starts a new
    // 10-min timeout for it.
    if stateStore.isExitPending {
      return .exitPending
    }

    // Prefer the inside/outside state over the saved mode: if iOS killed us while ACTIVE but we're
    // actually sitting inside a geofence, the first location update will confirm it and we'll switch
    // to PASSIVE. The reverse (saved PASSIVE but we're outside) would miss tracking movement.
    if let assignment = currentAssignment(),
       let isInside = stateStore.insideState(for: assignment.id) {
      return isInside ? .passive : .active
    }
    
    // No inside/outside state: use the saved mode if we have one
    if let saved = stateStore.savedTrackingMode {
      return saved
    }
    
    // Complete unknown: start in ACTIVE so we don't miss movement. The reconcile location will correct it.
    return .active
  }

  func stop() {
    IOSBackgroundLocationManager.isRunning = false
    // Any end of tracking ends the automatic check-out detection for this session.
    AutoCheckOutManager.shared.sessionStopped()
    // Tracking for an automatic check-in's session has ended.
    if let sessionId = stateStore.sessionId, !sessionId.isEmpty {
      AutoCheckInDb.shared.markEnded(sessionId)
    }
    // Checking out at a site: no auto check-in there today. The sites tracking last saw the worker
    // inside, plus the site at the current position (before the state is cleared below, and before
    // arm() on the main queue).
    for (assignmentId, inside) in stateStore.lastInsideStates where inside {
      AutoCheckInManager.shared.recordSiteVisited(assignmentId: assignmentId)
    }
    AutoCheckInManager.shared.recordSites(at: locationManager.location)
    // The session's region identifiers, read before the state is cleared.
    let sessionRegionIds = Set(stateStore.geofenceAssignments.map { $0.id })
    stateStore.clear()
    // Keep the device credentials while events are still queued. JS flushes right after
    // checkout; clearing here made that flush fail and the queue was lost.
    clearCredentialsIfQueueEmpty()
    // Queued auto check-ins / check-outs still need the background retry without a session.
    if AutoCheckInDb.shared.hasPending() || AutoCheckInDb.shared.hasPendingCheckOuts() {
      scheduleBackgroundRefresh()
    } else {
      cancelBackgroundRefresh()
    }

    // stop() is called from Expo's background queue. CoreLocation and the periodic Timer (scheduled on the
    // main run loop) must be stopped on the main thread, otherwise the Timer may keep firing after check-out.
    // Queued in order with start()'s main-thread work, so a quick stop() then start() stays consistent.
    runOnMain { [weak self] in
      guard let self = self else { return }
      self.currentMode = nil  // next start() must configure location updates again
      self.currentModeIsActive = nil
      self.exitPendingTimeoutWork?.cancel()
      self.exitPendingTimeoutWork = nil
      self.periodicTimer?.invalidate()
      self.periodicTimer = nil
      self.locationManager.showsBackgroundLocationIndicator = false
      self.locationManager.stopUpdatingLocation()
      self.locationManager.stopMonitoringSignificantLocationChanges()
      for region in self.locationManager.monitoredRegions
      where self.isModuleRegion(region, knownIds: sessionRegionIds) {
        self.locationManager.stopMonitoring(for: region)
      }
      // Session over: watch for the next arrival at a site again (if auto check-in is on).
      AutoCheckInManager.shared.arm()
    }
  }

  /// Break: stops recording location but keeps the session, so auto check-in stays off and
  /// resume() continues the same session. Every relaunch path (resumeFromStoredState, BG task,
  /// region events, foreground fixes) checks isPaused. Returns false if no session is tracked.
  @discardableResult
  func pause() -> Bool {
    guard stateStore.isSessionActive else { return false }
    stateStore.isPaused = true
    stateStore.isExitPending = false
    // Don't leave EXIT_PENDING saved as the mode: a relaunch after the break would verify a stale exit.
    stateStore.trackingMode = .passive
    IOSBackgroundLocationManager.isRunning = false
    // The worker may leave the site on a break: after it, automatic check-out needs a fresh
    // arrival at the last site before it can trigger.
    AutoCheckOutManager.shared.sessionStopped()
    LocationFileLogger.shared.info("Service", "Break started: location recording paused.")
    let sessionRegionIds = Set(stateStore.geofenceAssignments.map { $0.id })

    runOnMain { [weak self] in
      guard let self = self else { return }
      self.currentMode = nil  // resume() must configure location updates again
      self.currentModeIsActive = nil
      self.exitPendingTimeoutWork?.cancel()
      self.exitPendingTimeoutWork = nil
      self.periodicTimer?.invalidate()
      self.periodicTimer = nil
      self.locationManager.showsBackgroundLocationIndicator = false
      self.locationManager.stopUpdatingLocation()
      self.locationManager.stopMonitoringSignificantLocationChanges()
      // Session regions only; auto check-in regions are not monitored during a session.
      for region in self.locationManager.monitoredRegions
      where self.isModuleRegion(region, knownIds: sessionRegionIds) {
        self.locationManager.stopMonitoring(for: region)
      }
    }
    // The BG task stays scheduled: it still asks the server whether the session was ended.
    return true
  }

  /// Ends a break and records location again for the same session.
  @discardableResult
  func resume() -> Bool {
    guard stateStore.isSessionActive else { return false }
    stateStore.isPaused = false
    if let sessionId = stateStore.sessionId {
      AutoCheckOutManager.shared.sessionStarted(sessionId: sessionId)
    }
    LocationFileLogger.shared.info("Service", "Break ended: location recording resumed.")
    resumeFromStoredState()
    return true
  }

  var isPaused: Bool { stateStore.isSessionActive && stateStore.isPaused }

  private func runOnMain(_ work: @escaping () -> Void) {
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }

  /// Regions this module registers: auto check-in sites ("auto:" prefix) and session geofences
  /// (identifier = assignment id, one of `knownIds`). Without a tracked session, any UUID region
  /// also counts as ours (leftovers of earlier sessions whose ids are no longer stored). While a
  /// session is tracked, a UUID region counts only if it is in `knownIds`, so regions of other
  /// code in the app are not stopped then.
  private func isModuleRegion(_ region: CLRegion, knownIds: Set<String> = []) -> Bool {
    let id = region.identifier
    if id.hasPrefix(AutoCheckInStore.regionIdPrefix) || knownIds.contains(id) {
      return true
    }
    return !stateStore.isSessionActive && UUID(uuidString: id) != nil
  }

  /// Clears the device credentials only when tracking is stopped and nothing is left to upload.
  /// Auto check-in / check-out need them to sign uploads later, so they stay while either is on.
  /// A queue that can't be read counts as not empty.
  private func clearCredentialsIfQueueEmpty() {
    guard !IOSBackgroundLocationManager.isRunning else { return }
    guard !AutoCheckInStore.shared.isEnabled, !AutoCheckOutStore.shared.isEnabled else { return }
    if LocationDbHelper.shared.unsyncedEventCountOrNil() == 0,
       AutoCheckInDb.shared.queuedCount() == 0 {
      authenticator.clearCredentials()
    } else {
      NSLog("IOSBackgroundLocationManager: keeping device credentials until queued events are uploaded")
    }
  }

  //  Sign-out 

  /// Called by JS only after getUnsentCount() returned 0. Stops session tracking, significant
  /// changes and all of this module's regions (auto check-in included), cancels the BG task and
  /// deletes everything stored locally: location events, auto check-ins/outs, their settings and
  /// state, the device credentials, the tracking state and the log files. Safe to call when
  /// parts are already empty.
  func signOutCleanup() async {
    // Settings first, so nothing re-arms auto check-in regions or restarts tracking meanwhile.
    AutoCheckInStore.shared.clearAll()
    AutoCheckOutManager.shared.sessionStopped()
    AutoCheckOutStore.shared.clearAll()
    let sessionRegionIds = Set(stateStore.geofenceAssignments.map { $0.id })
    stateStore.clear()
    IOSBackgroundLocationManager.isRunning = false
    cancelBackgroundRefresh()

    await MainActor.run {
      self.currentMode = nil
      self.currentModeIsActive = nil
      self.shouldTreatNextLocationAsReconcile = false
      self.exitPendingTimeoutWork?.cancel()
      self.exitPendingTimeoutWork = nil
      self.periodicTimer?.invalidate()
      self.periodicTimer = nil
      self.locationManager.showsBackgroundLocationIndicator = false
      self.locationManager.stopUpdatingLocation()
      self.locationManager.stopMonitoringSignificantLocationChanges()
      for region in self.locationManager.monitoredRegions
      where self.isModuleRegion(region, knownIds: sessionRegionIds) {
        self.locationManager.stopMonitoring(for: region)
      }
    }
    // Again after the main-thread stop: a fix handled before it may have written state meanwhile.
    stateStore.clear()

    // Under the flush lock, so a running flush or single push finishes first and no upload
    // reads or marks rows while they are deleted.
    await SupabaseService.withFlushLock { () -> Void in
      LocationDbHelper.shared.deleteAllEvents()
      AutoCheckInDb.shared.deleteAll()
      self.authenticator.clearCredentials()
    }
    LocationFileLogger.shared.deleteAllLogs()
    NSLog("IOSBackgroundLocationManager: sign-out cleanup done")
  }

  //  Automatic check-in support 
  // Auto check-in regions are monitored by this location manager, so a process relaunched by a
  // region event delivers them here. AutoCheckInManager decides what to do with them.

  var isTrackingSession: Bool { stateStore.isSessionActive }
  var currentSessionId: String? { stateStore.sessionId }
  var lastLocationFix: CLLocation? { locationManager.location }

  /// Registers the auto check-in regions if no session is tracked (checked here on the main thread,
  /// a session may have started since the caller looked). Without a session, every other region
  /// of this module is a leftover (e.g. of the old passive-monitoring build) and is removed too. An
  /// empty list removes the auto check-in regions (a tracked session has none: start() replaces
  /// this module's regions).
  func armAutoCheckInRegions(_ regions: [CLCircularRegion]) {
    runOnMain { [weak self] in
      guard let self = self else { return }
      guard !self.isTrackingSession else {
        NSLog("IOSBackgroundLocationManager: session started meanwhile, auto check-in regions stay off")
        return
      }
      for region in self.locationManager.monitoredRegions where self.isModuleRegion(region) {
        self.locationManager.stopMonitoring(for: region)
      }
      self.stateStore.clearLegacyPassiveState()
      for region in regions {
        self.locationManager.startMonitoring(for: region)
      }
    }
  }

  //  Diagnostics 
  /// Returns a dictionary matching Android's getDiagnostics() map shape so
  /// the JS diagnostics screen works identically on both platforms.
  func getDiagnostics() -> [String: Any] {
    let dbHelper = LocationDbHelper.shared
    let unsyncedCount = dbHelper.unsyncedEventCount()

    let geofenceCount = stateStore.geofenceAssignments
      .filter { $0.status != "completed" }
      .count

    let monitoredRegionCount = locationManager.monitoredRegions.count
    let trackingModeString = currentMode?.rawValue ?? "NONE"

    let lastCoord = stateStore.lastKnownLocation
    let lastEventAt = stateStore.lastLocationEventAt
    let lastLocationAgeSeconds: Int
    if let date = lastEventAt {
      lastLocationAgeSeconds = Int(-date.timeIntervalSinceNow)
    } else {
      lastLocationAgeSeconds = -1
    }

    return [
      "serviceRunning":              IOSBackgroundLocationManager.isRunning,
      // We track whether a BGTask was submitted via the isRunning / stateStore state.
      // The BGTaskScheduler async API cannot be called synchronously from getDiagnostics.
      "workManagerState":            (IOSBackgroundLocationManager.isRunning && stateStore.workerId != nil) ? "SCHEDULED" : "NOT_SCHEDULED",
      "trackingMode":                trackingModeString,
      "geofenceCount":               geofenceCount,
      "monitoredRegionCount":        monitoredRegionCount,
      "lastLatitude":                lastCoord?.latitude ?? 0.0,
      "lastLongitude":               lastCoord?.longitude ?? 0.0,
      "lastLocationAgeSeconds":      lastLocationAgeSeconds,
      // iOS CLLocationManager doesn't expose last fix accuracy directly
      "lastLocationAccuracyMeters":  -1.0,
      "hasActiveSession":            stateStore.workerId != nil,
      "workerId":                    stateStore.workerId ?? "",
      "assignmentId":                stateStore.assignmentId ?? "",
      "unsyncedNativeEventCount":    unsyncedCount,
      "authorizationStatus":         authorizationStatus(),
      // Seconds since last live location tick: gap > 600s means process was killed/force-swiped
      "trackingGapSeconds":          stateStore.trackingGapSeconds,
      // An arrival is being checked right now (before a session exists).
      "autoCheckInInProgress":       AutoCheckInManager.shared.isChecking,
      // The worker left the day's last site; waiting out the 5 minutes.
      "autoCheckOutPending":         AutoCheckOutManager.shared.isCandidateOpen,
    ]
  }

  //  Public flush (called from JS) 
  /// Flush the native queues (auto check-ins, auto check-outs, location events) to Supabase and
  /// delete sent data older than 7 days. Returns the number of location events pushed.
  func flushPendingEventsFromJS(supabaseUrl: String?, supabaseKey: String?) async -> Int {
    // Prefer stored config (set during start()), then the JS-provided URL/key, then the auto
    // check-in / check-out config.
    guard let config = serverConfig(jsUrl: supabaseUrl, jsKey: supabaseKey) else {
      // Nothing can be uploaded, but old sent data is still removed.
      SupabaseService.purgeOldSentData()
      return 0
    }
    let service = SupabaseService(config: config, authenticator: authenticator)
    let flushed = await service.flushPendingEvents()
    // After checkout, this is the flush that empties the queue; drop the credentials then.
    clearCredentialsIfQueueEmpty()
    return flushed
  }

  /// Server address for uploads: the tracked session's config, else the URL/key from JS (if
  /// given), else the auto check-in config, else the auto check-out config. nil without any.
  private func serverConfig(jsUrl: String? = nil, jsKey: String? = nil) -> SupabaseConfig? {
    if let stored = stateStore.supabaseConfig {
      return stored
    }
    if let url = jsUrl, let key = jsKey, !url.isEmpty, !key.isEmpty {
      return SupabaseConfig(url: url, key: key, locationName: nil, accessToken: nil)
    }
    if let autoConfig = AutoCheckInStore.shared.config {
      return SupabaseConfig(url: autoConfig.supabaseUrl, key: autoConfig.supabaseKey, locationName: nil, accessToken: nil)
    }
    if let checkOutConfig = AutoCheckOutStore.shared.config,
       !checkOutConfig.supabaseUrl.isEmpty, !checkOutConfig.supabaseKey.isEmpty {
      return SupabaseConfig(url: checkOutConfig.supabaseUrl, key: checkOutConfig.supabaseKey, locationName: nil, accessToken: nil)
    }
    return nil
  }

  //  App Lifecycle 

  @objc
  private func handleAppBecameActive() {
    reconcileCurrentState()
  }

  //  Geofence registration 

  /// Main thread. Brings this module's monitored regions in line with `assignments`: regions that
  /// are still wanted and unchanged stay registered (re-registering all of them on every relaunch
  /// reset iOS's region state), new or changed ones are added, the rest of this module's regions
  /// are removed. Region monitoring needs "Always"; with "When In Use" none are registered.
  private func registerGeofences(assignments: [GeofenceAssignment], staleIds: Set<String> = []) {
    let hasAlways = locationManager.authorizationStatus == .authorizedAlways
    // iOS caps monitored regions at 20 per app, same as Android's .prefix(20). Completed
    // assignments are filtered first, so they don't take slots.
    var wantedById: [String: CLCircularRegion] = [:]
    if hasAlways {
      for assignment in assignments.filter({ $0.status != "completed" }).prefix(20)
      where wantedById[assignment.id] == nil {
        let region = CLCircularRegion(
          center: CLLocationCoordinate2D(latitude: assignment.latitude, longitude: assignment.longitude),
          radius: assignment.radius,
          identifier: assignment.id
        )
        region.notifyOnEntry = true
        region.notifyOnExit  = true
        wantedById[assignment.id] = region
      }
    }
    // `staleIds`: regions of a replaced session; removed even while a session is tracked.
    let knownIds = Set(assignments.map { $0.id }).union(staleIds)

    var unchanged = Set<String>()
    for region in locationManager.monitoredRegions where isModuleRegion(region, knownIds: knownIds) {
      guard let want = wantedById[region.identifier] else {
        locationManager.stopMonitoring(for: region)
        continue
      }
      if let current = region as? CLCircularRegion,
         abs(current.center.latitude - want.center.latitude) < 0.000001,
         abs(current.center.longitude - want.center.longitude) < 0.000001,
         abs(current.radius - want.radius) < 1,
         current.notifyOnEntry, current.notifyOnExit {
        unchanged.insert(region.identifier)
      }
      // Changed: startMonitoring below replaces the region with the same identifier.
    }
    for (identifier, region) in wantedById where !unchanged.contains(identifier) {
      locationManager.startMonitoring(for: region)
    }
  }

  private func currentAssignment() -> GeofenceAssignment? {
    guard let assignmentId = stateStore.assignmentId else { return nil }
    return stateStore.geofenceAssignments.first(where: { $0.id == assignmentId })
  }

  //  Location update mode 

  /**
   * Switch to a new tracking mode. Main thread; called from elsewhere it hops there.
   * 
   * PASSIVE: Inside geofence - balanced power, 2-min updates
   * EXIT_PENDING: Verifying exit - HIGH ACCURACY GPS, 30-sec updates
   * ACTIVE: Outside geofence - high accuracy GPS, 1-min updates
   */
  private func switchToMode(_ newMode: TrackingMode) {
    guard Thread.isMainThread else {
      DispatchQueue.main.async { [weak self] in
        self?.switchToMode(newMode)
      }
      return
    }
    // Allow forced refresh even if already in that mode (e.g. resume from kill wants to reapply config)
    let forcedRefresh = (currentMode == nil)
    if currentMode == newMode && !forcedRefresh { return }
    
    let oldModeName = currentMode?.rawValue ?? "NONE"
    currentMode = newMode
    currentModeIsActive = (newMode == .active)  // For backwards compatibility
    stateStore.trackingMode = newMode

    // CoreLocation configuration and the periodic Timer need the main run loop.
    applyLocationConfiguration(for: newMode, from: oldModeName)
  }

  /// Main thread.
  private func applyLocationConfiguration(for newMode: TrackingMode, from oldModeName: String) {
    // If another switch happened before this ran, that one wins.
    guard currentMode == newMode else { return }

    // EXIT_PENDING time limit: give up verifying after 10 min without a GPS decision (e.g. indoors)
    // and fall back to PASSIVE. Without a limit, one bad fix kept best-accuracy GPS on all day.
    exitPendingTimeoutWork?.cancel()
    exitPendingTimeoutWork = nil
    if newMode == .exitPending {
      let work = DispatchWorkItem { [weak self] in
        guard let self = self, self.currentMode == .exitPending else { return }
        NSLog("IOSBackgroundLocationManager: EXIT_PENDING timed out without a GPS decision - back to PASSIVE")
        LocationFileLogger.shared.warning("Geofence", "EXIT_PENDING timed out after 10 min without GPS confirmation - back to PASSIVE")
        self.stateStore.isExitPending = false
        self.switchToMode(.passive)
      }
      exitPendingTimeoutWork = work
      DispatchQueue.main.asyncAfter(deadline: .now() + exitPendingTimeout, execute: work)
    }
    
    // Stop existing timer
    periodicTimer?.invalidate()
    periodicTimer = nil
    
    locationManager.stopUpdatingLocation()
    
    // Configure location manager based on mode
    switch newMode {
    case .passive:
      // PASSIVE: Worker on-site, stationary
      // Balanced power - WiFi/network OK (100 m accuracy), slow updates. Updates keep running so
      // the app stays alive in the background.
      locationManager.activityType = .other
      
    case .exitPending:
      // EXIT_PENDING: Possible exit detected - FORCE GPS to verify
      // High accuracy GPS forced, FAST updates (30 sec)
      locationManager.activityType = .fitness  // Prevents iOS throttling
      
    case .active:
      // ACTIVE: Worker traveling between sites
      // High accuracy GPS forced, regular updates (1 min)
      locationManager.activityType = .fitness
    }
    // While an automatic check-out candidate is open (at most 10 min), best accuracy in every mode.
    locationManager.desiredAccuracy = AutoCheckOutManager.shared.wantsBestAccuracy
      ? kCLLocationAccuracyBest
      : desiredAccuracy(for: newMode)
    
    // CRITICAL: These must stay as configured for continuous background tracking
    locationManager.distanceFilter = kCLDistanceFilterNone
    locationManager.pausesLocationUpdatesAutomatically = false
    // Show the blue location pill/bar while tracking in the background. With "Always" permission iOS
    // only shows it when this is true. It tells the worker tracking is active (like Android's notification).
    locationManager.showsBackgroundLocationIndicator = true
    locationManager.startUpdatingLocation()
    
    // Start periodic timer to force location requests
    startPeriodicLocationTimer()
    
    LocationFileLogger.shared.info("Service", "Mode switched: \(oldModeName) to \(newMode.rawValue)")
    NSLog("IOSBackgroundLocationManager: location updates mode is now \(newMode.rawValue)")
  }

  /// Accuracy of a tracking mode (without the automatic check-out override).
  private func desiredAccuracy(for mode: TrackingMode) -> CLLocationAccuracy {
    switch mode {
    case .passive:     return kCLLocationAccuracyHundredMeters  // WiFi/network OK
    case .exitPending: return kCLLocationAccuracyBest           // FORCE GPS
    case .active:      return kCLLocationAccuracyNearestTenMeters
    }
  }

  /// Automatic check-out opened or cleared an exit candidate (or its 10 min of best accuracy
  /// ran out): best accuracy and no distance filter while wanted, the current mode's settings
  /// again afterwards. Mode, timer and updates stay as they are.
  func applyAutoCheckOutAccuracy() {
    runOnMain { [weak self] in
      guard let self = self, IOSBackgroundLocationManager.isRunning, let mode = self.currentMode else { return }
      let best = AutoCheckOutManager.shared.wantsBestAccuracy
      self.locationManager.desiredAccuracy = best ? kCLLocationAccuracyBest : self.desiredAccuracy(for: mode)
      self.locationManager.distanceFilter = kCLDistanceFilterNone
      LocationFileLogger.shared.info("Service", best
        ? "Auto check-out: best accuracy while the exit is confirmed"
        : "Auto check-out: accuracy back to \(mode.rawValue) settings")
    }
  }
  
  /**
   * DEPRECATED: Use switchToMode() instead.
   * Kept for backwards compatibility with old code paths.
   */
  private func startLocationUpdates(active: Bool) {
    switchToMode(active ? .active : .passive)
  }
  
  /// Main thread (the Timer runs on the main run loop).
  private func startPeriodicLocationTimer() {
    // Determine interval based on current mode
    let interval = determineCurrentInterval()
    
    // Create timer that fires periodically to request location
    // This ensures we get updates even if startUpdatingLocation() is throttled by iOS
    periodicTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      guard let self = self else { return }
      
      // Check if we need to adjust interval based on the current mode
      let newInterval = self.determineCurrentInterval()
      if abs(newInterval - interval) > 1 { // If interval changed by more than 1 second
        self.startLocationUpdates(active: self.currentModeIsActive ?? false) // Restart with new interval
        return
      }
      
      // Force a location request
      if CLLocationManager.locationServicesEnabled() {
        self.locationManager.requestLocation()
        NSLog("IOSBackgroundLocationManager: Periodic timer fired, requesting location")
      }
    }
    
    // Make timer work in background
    if let timer = periodicTimer {
      RunLoop.current.add(timer, forMode: .common)
    }
    
    LocationFileLogger.shared.info("Service", "Periodic timer started with interval: \(interval)s")
  }
  
  /// Timer interval of the current mode. PASSIVE uses the indoor interval (2 min) for faster
  /// exit detection; the timer can't tell indoor from outdoor.
  private func determineCurrentInterval() -> TimeInterval {
    switch currentMode ?? .passive {
    case .active:
      return activeInterval  // Always 1 minute
    case .exitPending:
      return exitPendingInterval  // Always 30 seconds
    case .passive:
      return passiveIndoorInterval
    }
  }

  //  Location processing 

  /// Main thread (didBecomeActive notification).
  private func reconcileCurrentState() {
    // Without a session (or on a break) nothing is recorded, so no fix is requested.
    guard stateStore.isSessionActive && !stateStore.isPaused else { return }
    guard CLLocationManager.locationServicesEnabled() else { return }
    // Location updates not running for the open session (e.g. "When In Use" and the relaunch was
    // in the background, see resumeFromStoredState): start them now that the app is in use.
    let status = locationManager.authorizationStatus
    if currentMode == nil, status == .authorizedAlways || status == .authorizedWhenInUse {
      resumeFromStoredState()  // also requests a reconcile fix
      return
    }
    shouldTreatNextLocationAsReconcile = true
    locationManager.requestLocation()
  }

  /// Main thread (CLLocationManager delegate).
  private func handleLocation(_ location: CLLocation) {
    // Without a session nothing is recorded; on a break neither, not even the last known position.
    guard stateStore.isSessionActive && !stateStore.isPaused else { return }
    // Reject stale cached fixes older than 2 minutes
    guard abs(location.timestamp.timeIntervalSinceNow) < 120 else { 
      NSLog("IOSBackgroundLocationManager: Rejecting stale location (\(abs(location.timestamp.timeIntervalSinceNow))s old)")
      return 
    }
    
    // QUALITY FILTERING (mirrors Android's hybrid GPS+WiFi policy)
    // Reject locations with poor accuracy (>200m = unreliable WiFi or cell tower)
    guard location.horizontalAccuracy > 0 && location.horizontalAccuracy < 200 else {
      NSLog("IOSBackgroundLocationManager: Rejecting poor accuracy location: \(location.horizontalAccuracy)m")
      return
    }
    
    stateStore.lastKnownLocation = location.coordinate
    // Heartbeat: stamp every live location tick so we can detect gaps after a force swipe.
    stateStore.lastProcessHeartbeatAt = Date()
    let source = shouldTreatNextLocationAsReconcile ? "reconcile" : "location_update"
    shouldTreatNextLocationAsReconcile = false
    performBackgroundWork {
      await self.processLocation(location, source: source)
    }
  }

  /// Plain-text label of a fix's accuracy for the log.
  private static func accuracyLabel(_ accuracy: CLLocationAccuracy) -> String {
    accuracy <= 20 ? "[GPS high]" : (accuracy <= 50 ? "[GPS]" : "[network]")
  }

  /// Runs on the main actor: the mode, the inside/outside state and the upload throttle are
  /// decided and updated there, one fix at a time. Only the uploads (emitEvent) run elsewhere.
  @MainActor
  private func processLocation(_ location: CLLocation, source: String) async {
    // The break may have started after the fix was accepted (it reaches here via a Task).
    guard !stateStore.isPaused,
          let workerId = stateStore.workerId,
          let companyId = stateStore.companyId,
          let config = stateStore.supabaseConfig,
          let currentAssignmentId = stateStore.assignmentId else { return }

    // Ask the server whether the session was ended elsewhere (throttled to once per 15 min).
    SessionStateChecker.shared.checkIfDue()

    // ============ IMPROVED GEOFENCE POLICY WITH EXIT_PENDING STATE ============
    // Mirrors Android's 3-state system: PASSIVE, EXIT_PENDING, ACTIVE
    
    var transitionType: String? = nil
    var modeChangeNeeded = false
    var newMode: TrackingMode? = nil
    
    // Find the current assignment
    guard let currentAssignment = stateStore.geofenceAssignments.first(where: { $0.id == currentAssignmentId && $0.status != "completed" }) else {
      return
    }
    
    let target = CLLocation(latitude: currentAssignment.latitude, longitude: currentAssignment.longitude)
    let distance = location.distance(from: target)
    let isNowInside = distance <= currentAssignment.radius
    let wasInside = stateStore.insideState(for: currentAssignment.id)
    let accuracyLabel = IOSBackgroundLocationManager.accuracyLabel(location.horizontalAccuracy)
    
    NSLog("IOSBackgroundLocationManager: Fence \(currentAssignment.id.prefix(8)): Dist \(Int(distance))m -> \(isNowInside ? "INSIDE" : "OUTSIDE")")
    
    // Handle transitions
    if wasInside == nil || wasInside != isNowInside {
      let isGPS = location.horizontalAccuracy <= 50  // Good GPS
      
      if isNowInside {
        // ============ ENTER LOGIC ============
        // Accept GPS OR high-quality WiFi (accuracy < 60m for 150m geofence)
        let isGoodWiFi = location.horizontalAccuracy < currentAssignment.radius * 0.4
        let canEnter = isGPS || isGoodWiFi
        
        if canEnter {
          // CONFIRMED ENTER - switch to PASSIVE immediately
          NSLog("IOSBackgroundLocationManager: CONFIRMED ENTER for \(currentAssignment.id.prefix(8))")
          stateStore.updateInsideState(for: currentAssignment.id, isInside: true)
          stateStore.isExitPending = false
          transitionType = "enter_geofence"
          modeChangeNeeded = true
          newMode = .passive
          
          LocationFileLogger.shared.info("Geofence", "\(accuracyLabel) ENTER geofence \(currentAssignment.id.prefix(8)) (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
        } else {
          // Entry quality insufficient - log and skip
          let reason = "WiFi quality insufficient for entry (accuracy: \(Int(location.horizontalAccuracy))m)"
          LocationFileLogger.shared.warning("Geofence", "Geofence entry blocked: \(reason)")
          NSLog("IOSBackgroundLocationManager: Skipping geofence entry: \(reason)")
        }
      } else {
        // ============ EXIT LOGIC WITH EXIT_PENDING STATE ============
        
        if isGPS {
          // CONFIRMED EXIT WITH GPS - switch to ACTIVE immediately
          NSLog("IOSBackgroundLocationManager: CONFIRMED EXIT for \(currentAssignment.id.prefix(8)) with GPS")
          stateStore.updateInsideState(for: currentAssignment.id, isInside: false)
          stateStore.isExitPending = false
          transitionType = "exit_geofence"
          modeChangeNeeded = true
          newMode = .active
          
          LocationFileLogger.shared.info("Geofence", "\(accuracyLabel) EXIT geofence \(currentAssignment.id.prefix(8)) (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
        } else if !stateStore.isExitPending {
          // POSSIBLE EXIT DETECTED - switch to EXIT_PENDING to verify with GPS
          NSLog("IOSBackgroundLocationManager: POSSIBLE EXIT detected for \(currentAssignment.id.prefix(8)) - switching to EXIT_PENDING mode")
          LocationFileLogger.shared.warning("Geofence", "Possible exit detected (accuracy: \(Int(location.horizontalAccuracy))m, dist: \(Int(distance))m) - activating high-accuracy GPS to verify")
          stateStore.isExitPending = true
          modeChangeNeeded = true
          newMode = .exitPending
        } else {
          // Already in EXIT_PENDING mode, still no GPS confirmation
          NSLog("IOSBackgroundLocationManager: EXIT_PENDING: Waiting for GPS confirmation (got accuracy: \(Int(location.horizontalAccuracy))m)")
          LocationFileLogger.shared.warning("Geofence", "EXIT_PENDING: Waiting for GPS (accuracy: \(Int(location.horizontalAccuracy))m, dist: \(Int(distance))m)")
        }
      }
    } else if stateStore.isExitPending && isNowInside {
      if location.horizontalAccuracy <= 50 {
        // FALSE ALARM - we thought we were exiting but GPS confirms we're still inside
        NSLog("IOSBackgroundLocationManager: FALSE ALARM: GPS confirms still inside \(currentAssignment.id.prefix(8))")
        LocationFileLogger.shared.info("Geofence", "Exit false alarm - GPS confirms still inside (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
        stateStore.isExitPending = false
        modeChangeNeeded = true
        newMode = .passive
      } else {
        // An imprecise (WiFi/cell) fix "inside" must not cancel a pending exit: WiFi often snaps
        // to the site after the worker has left. Same rule as Android (GPS required to cancel).
        NSLog("IOSBackgroundLocationManager: EXIT_PENDING: inside reading too imprecise to cancel (accuracy: \(Int(location.horizontalAccuracy))m)")
      }
    }
    
    // Apply mode change if needed (before any upload, so fixes arriving meanwhile see the new mode)
    if modeChangeNeeded, let newMode = newMode {
      NSLog("IOSBackgroundLocationManager: Mode change requested: \(currentMode?.rawValue ?? "NONE") to \(newMode.rawValue)")
      switchToMode(newMode)
    }
    
    if let transitionType = transitionType {
      // Throttle stamp before the upload: fixes that arrive during a slow upload are throttled.
      stateStore.lastLocationEventAt = Date()
      await emitEvent(
        type: transitionType,
        assignmentId: currentAssignment.id,
        workerId: workerId,
        companyId: companyId,
        latitude: location.coordinate.latitude,
        longitude: location.coordinate.longitude,
        notes: source == "reconcile" ? "Reconciled on app resume" : "Transition detected via \(source)",
        config: config,
        timestamp: location.timestamp,
        mock: IOSBackgroundLocationManager.isMock(location)
      )
    }

    // ============ PERIODIC TRACKING LOGIC ============
    // While verifying a possible exit, the 30-second GPS fixes only feed the transition logic above.
    // They are not stored as events: they add no value to hours or reports, only rows and uploads.
    // Also stop here if tracking ended or a break started during the upload above.
    guard let mode = currentMode, mode != .exitPending, stateStore.isSessionActive, !stateStore.isPaused else {
      return
    }

    let isPassive = mode == .passive
    let isIndoor = location.horizontalAccuracy > 65
    let interval: TimeInterval = isPassive
      ? (isIndoor ? passiveIndoorInterval : passiveOutdoorInterval)
      : activeInterval  // 1 min
    
    if let lastSent = stateStore.lastLocationEventAt,
       Date().timeIntervalSince(lastSent) < interval {
      return
    }

    // Send periodic update
    let trackingType = isPassive ? "passive_tracking" : "active_tracking"
    let modeLabel = isPassive ? (isIndoor ? "passive_indoor" : "passive_outdoor") : "active"

    // Throttle stamp before the upload (see above).
    stateStore.lastLocationEventAt = Date()
    LocationFileLogger.shared.info("LocationUpdate", "\(accuracyLabel) Periodic update (\(modeLabel)): (\(String(format: "%.6f", location.coordinate.latitude)), \(String(format: "%.6f", location.coordinate.longitude))) accuracy: \(String(format: "%.1f", location.horizontalAccuracy))m")
    
    await emitEvent(
      type: trackingType,
      assignmentId: currentAssignmentId,
      workerId: workerId,
      companyId: companyId,
      latitude: location.coordinate.latitude,
      longitude: location.coordinate.longitude,
      notes: "Periodic update (\(trackingType))",
      config: config,
      timestamp: location.timestamp,
      mock: IOSBackgroundLocationManager.isMock(location)
    )
  }

  //  Geofence delegate transition handler 

  /// Main thread (CLLocationManager delegate).
  private func handleRegionTransition(region: CLRegion, isInside: Bool, source: String) {
    guard !stateStore.isPaused else { return }
    guard let assignment = stateStore.geofenceAssignments
            .first(where: { $0.id == region.identifier && $0.status != "completed" }),
          let workerId = stateStore.workerId,
          let companyId = stateStore.companyId,
          let config = stateStore.supabaseConfig else {
      // Not a region of the tracked session. Without a session nothing is recorded.
      guard stateStore.isSessionActive else { return }
      shouldTreatNextLocationAsReconcile = true
      locationManager.requestLocation()
      return
    }

    // QUALITY VERIFICATION (mirrors Android's GeofenceBroadcastReceiver)
    // Verify OS geofence transitions with actual location quality. The cached location can be
    // minutes old, so only use it if it is recent.
    guard let location = locationManager.location,
          location.horizontalAccuracy > 0,
          location.horizontalAccuracy < 200,
          -location.timestamp.timeIntervalSinceNow <= 30 else {
      let accuracy = locationManager.location?.horizontalAccuracy ?? -1
      LocationFileLogger.shared.warning("Geofence", "OS geofence \(isInside ? "enter" : "exit") not confirmed: no recent good-quality fix (\(Int(accuracy))m)")
      NSLog("IOSBackgroundLocationManager: Ignoring OS geofence event - no recent good-quality fix")
      if !isInside {
        beginExitVerification(for: assignment)
      }
      shouldTreatNextLocationAsReconcile = true
      locationManager.requestLocation()
      return
    }
    
    // For exits, the fix must actually be outside the fence, and either GPS-quality or clearly outside
    if !isInside {
      let target = CLLocation(latitude: assignment.latitude, longitude: assignment.longitude)
      let distance = location.distance(from: target)
      let isGPS = location.horizontalAccuracy <= 50
      let isOutside = distance > assignment.radius
      let isWellOutside = distance > assignment.radius * 1.5  // > 225m
      
      if !isOutside || (!isGPS && !isWellOutside) {
        LocationFileLogger.shared.warning("Geofence", "OS geofence exit not confirmed (got \(Int(location.horizontalAccuracy))m accuracy at \(Int(distance))m) - verifying with GPS")
        NSLog("IOSBackgroundLocationManager: OS geofence exit not confirmed - switching to EXIT_PENDING")
        beginExitVerification(for: assignment)
        shouldTreatNextLocationAsReconcile = true
        locationManager.requestLocation()
        return
      }
    }

    stateStore.updateInsideState(for: assignment.id, isInside: isInside)
    stateStore.lastLocationEventAt = Date()
    if assignment.id == stateStore.assignmentId {
      let newMode: TrackingMode = isInside ? .passive : .active
      switchToMode(newMode)
    }

    let latitude = location.coordinate.latitude
    let longitude = location.coordinate.longitude
    let fixTime = location.timestamp
    let fixIsMock = IOSBackgroundLocationManager.isMock(location)
    let type = isInside ? "enter_geofence" : "exit_geofence"

    let accuracyLabel = IOSBackgroundLocationManager.accuracyLabel(location.horizontalAccuracy)
    LocationFileLogger.shared.info("Geofence", "\(accuracyLabel) \(isInside ? "ENTER" : "EXIT") geofence \(assignment.id.prefix(8)) via \(source) (accuracy: \(Int(location.horizontalAccuracy))m)")

    performBackgroundWork {
      await self.emitEvent(
        type: type,
        assignmentId: assignment.id,
        workerId: workerId,
        companyId: companyId,
        latitude: latitude,
        longitude: longitude,
        notes: "Transition detected via \(source)",
        config: config,
        timestamp: fixTime,
        mock: fixIsMock
      )
      let service = SupabaseService(config: config, authenticator: self.authenticator)
      await service.flushPendingEvents()
    }

    shouldTreatNextLocationAsReconcile = true
    locationManager.requestLocation()
  }

  /// An OS exit we couldn't confirm. Verify it with high-accuracy GPS (EXIT_PENDING), like
  /// Android's GeofenceBroadcastReceiver, instead of relying on a single requestLocation()
  /// during the short background wake. Only for the current assignment, and only if the
  /// worker is not already known to be outside.
  private func beginExitVerification(for assignment: GeofenceAssignment) {
    guard assignment.id == stateStore.assignmentId,
          stateStore.insideState(for: assignment.id) != false else { return }
    stateStore.isExitPending = true
    switchToMode(.exitPending)
  }

  //  Event emission 

  /// True if iOS says this reading came from a software simulator (a fake GPS app or Xcode simulation).
  /// Note: a jailbroken phone can hide the flag, so this catches casual faking only.
  static func isMock(_ location: CLLocation) -> Bool {
    location.sourceInformation?.isSimulatedBySoftware ?? false
  }

  /// Event time for a location event: the time of the reading, not the send time. Falls back to
  /// now if the fix time looks wrong (older than 1 hour or more than 1 minute ahead). Same rule as
  /// Android's Constants.eventTimeFor.
  static func eventTime(for fixTime: Date) -> Date {
    let age = -fixTime.timeIntervalSinceNow
    return (age <= 60 * 60 && age >= -60) ? fixTime : Date()
  }

  private func emitEvent(
    type: String,
    assignmentId: String,
    workerId: String,
    companyId: String,
    latitude: Double,
    longitude: Double,
    notes: String?,
    config: SupabaseConfig,
    // Time of the location reading, not the send time. Defaults to now for events without a fix.
    timestamp: Date = Date(),
    // True if iOS says the reading came from a software simulator (fake GPS); recorded in the event notes.
    mock: Bool = false
  ) async {
    // Tracking stopped, sign-out or a break since the fix was taken: nothing is stored.
    guard stateStore.isSessionActive && !stateStore.isPaused else {
      NSLog("IOSBackgroundLocationManager: no active session - \(type) event dropped")
      return
    }
    // Arriving at one of today's sites during the session: no auto check-in there today.
    if type == "enter_geofence" {
      AutoCheckInManager.shared.recordSiteVisited(assignmentId: assignmentId)
    }
    let event = LocationEventRecord(
      id: UUID().uuidString.lowercased(),
      createdAt: IOSBackgroundLocationManager.eventTime(for: timestamp),
      companyId: companyId,
      workerId: workerId,
      assignmentId: assignmentId,
      type: type,
      latitude: latitude,
      longitude: longitude,
      notes: mock ? ((notes ?? "") + " | [MOCK_LOCATION]") : notes,
      sessionId: stateStore.sessionId
    )
    let service = SupabaseService(config: config, authenticator: authenticator)
    _ = await service.sendEvent(event)
  }

  //  Flush helpers 

  private func flushPendingEvents() {
    performBackgroundWork {
      await self.flushPendingEventsAsync()
    }
  }

  private func flushPendingEventsAsync() async {
    guard let config = stateStore.supabaseConfig else { return }
    let service = SupabaseService(config: config, authenticator: authenticator)
    await service.flushPendingEvents()
  }

  //  Background task management 

  /// Runs `work` in a Task with its own UIApplication background task, so overlapping calls
  /// don't end each other's background time.
  private func performBackgroundWork(_ work: @escaping () async -> Void) {
    let task = BackgroundTask.begin("KoordBackgroundLocation")
    Task {
      await work()
      task.end()
    }
  }

  //  BGTaskScheduler (iOS equivalent of Android WorkManager) 
  // This fires approximately every 15 minutes even when the app is fully suspended.
  // It flushes the pending event queue so nothing is lost if the CLLocationManager
  // delegate is not woken up by the OS.
  //
  // Setup required in Xcode:
  //   1. Add BGTaskScheduler to Signing & Capabilities > Background Modes
  //   2. Add "app.koordinate.location.refresh" to Info.plist key
  //      "BGTaskSchedulerPermittedIdentifiers" (array of strings)

  private var didRegisterBGTask = false

  func registerBGTaskScheduler() {
    // Registering the same identifier twice crashes the app, so only do it once.
    guard !didRegisterBGTask else { return }
    let registered = BGTaskScheduler.shared.register(
      forTaskWithIdentifier: IOSBackgroundLocationManager.bgTaskIdentifier,
      using: nil
    ) { task in
      self.handleBackgroundRefreshTask(task as! BGAppRefreshTask)
    }
    didRegisterBGTask = registered
    if !registered {
      NSLog("IOSBackgroundLocationManager: BGTask registration failed - is \(IOSBackgroundLocationManager.bgTaskIdentifier) in BGTaskSchedulerPermittedIdentifiers?")
    }
  }

  func scheduleBackgroundRefresh() {
    let request = BGAppRefreshTaskRequest(identifier: IOSBackgroundLocationManager.bgTaskIdentifier)
    // Earliest fire time: 14 minutes from now (system may delay further)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 14 * 60)
    do {
      try BGTaskScheduler.shared.submit(request)
      NSLog("IOSBackgroundLocationManager: BGAppRefreshTask scheduled in ~14 min")
    } catch {
      NSLog("IOSBackgroundLocationManager: failed to schedule BGTask: \(error.localizedDescription)")
    }
  }

  private func cancelBackgroundRefresh() {
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: IOSBackgroundLocationManager.bgTaskIdentifier)
  }

  private func handleBackgroundRefreshTask(_ task: BGAppRefreshTask) {
    // Reschedule immediately so the chain continues
    scheduleBackgroundRefresh()

    // Nothing to do without a session, unless automatic check-ins / check-outs are still queued.
    let hasSession = stateStore.workerId != nil
    let hasQueuedCheckIns = AutoCheckInDb.shared.hasPending() || AutoCheckInDb.shared.hasPendingCheckOuts()
    guard hasSession || hasQueuedCheckIns else {
      task.setTaskCompleted(success: true)
      return
    }

    // setTaskCompleted must be called exactly once: by the work below or by the expiration handler.
    let completion = OnceFlag()
    let work = Task {
      if hasSession {
        // Resume location tracking if it was stopped (CoreLocation work: main thread).
        await MainActor.run {
          self.resumeFromStoredState()
        }
      }
      // Flush any queued events (auto check-ins first)
      await self.flushPendingEventsWithFallbackConfig()
      // After the flush, so an auto check-in is on the server before its state is asked for.
      if hasSession {
        await SessionStateChecker.shared.checkIfDueAndWait()
      }
      if completion.claim() {
        task.setTaskCompleted(success: !Task.isCancelled)
      }
    }

    task.expirationHandler = {
      work.cancel()
      if completion.claim() {
        task.setTaskCompleted(success: false)
      }
    }
  }

  /// Like flushPendingEventsAsync(), but without a tracked session it takes the server address
  /// from the auto check-in (or check-out) config, so queued auto check-ins / check-outs upload
  /// without the app.
  private func flushPendingEventsWithFallbackConfig() async {
    guard let config = serverConfig() else {
      NSLog("IOSBackgroundLocationManager: no server config, nothing flushed")
      SupabaseService.purgeOldSentData()
      return
    }
    let service = SupabaseService(config: config, authenticator: authenticator)
    await service.flushPendingEvents()
  }

  //  CLLocationManagerDelegate 

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // A fix that was already on its way when the break started.
    guard !stateStore.isPaused else { return }
    // Automatic check-out sees every fix, before the filters and upload throttling below.
    for location in locations {
      AutoCheckOutManager.shared.evaluate(location)
    }
    guard let location = locations.last else { return }
    handleLocation(location)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if let clError = error as? CLError, clError.code == .denied {
      // The worker took away the location permission. Stop the updates (Apple: stop the service
      // on kCLErrorDenied). The session stays stored: locationManagerDidChangeAuthorization resumes
      // tracking when the permission is granted again.
      NSLog("IOSBackgroundLocationManager: location permission denied - location recording stopped")
      LocationFileLogger.shared.error("Service", "Location permission denied: location recording stopped until the permission is granted again")
      IOSBackgroundLocationManager.isRunning = false
      currentMode = nil
      currentModeIsActive = nil
      exitPendingTimeoutWork?.cancel()
      exitPendingTimeoutWork = nil
      periodicTimer?.invalidate()
      periodicTimer = nil
      locationManager.showsBackgroundLocationIndicator = false
      locationManager.stopUpdatingLocation()
      return
    }
    NSLog("IOSBackgroundLocationManager: location update failed: \(error.localizedDescription)")
  }

  func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
    // Auto check-in regions are handled in didDetermineState.
    guard !region.identifier.hasPrefix(AutoCheckInStore.regionIdPrefix) else { return }
    handleRegionTransition(region: region, isInside: true, source: "os_geofence_enter")
  }

  func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
    guard !region.identifier.hasPrefix(AutoCheckInStore.regionIdPrefix) else { return }
    handleRegionTransition(region: region, isInside: false, source: "os_geofence_exit")
  }

  func locationManager(_ manager: CLLocationManager, didStartMonitoringFor region: CLRegion) {
    // Ask right away whether the worker is already inside (auto check-in switched on while on site).
    if region.identifier.hasPrefix(AutoCheckInStore.regionIdPrefix) {
      manager.requestState(for: region)
    }
  }

  func locationManager(_ manager: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion) {
    // Delivered on entering the region and as the answer to requestState().
    guard region.identifier.hasPrefix(AutoCheckInStore.regionIdPrefix), state == .inside else { return }
    AutoCheckInManager.shared.handleRegionInside(region)
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let status = manager.authorizationStatus
    // Session tracking works with "Always" and "When In Use".
    if status == .authorizedAlways || status == .authorizedWhenInUse {
      resumeFromStoredState()
    }
    // Auto check-in needs "Always".
    if status != .authorizedAlways && AutoCheckInStore.shared.isEnabled {
      AutoCheckInManager.shared.disableForPermissions(reason: "location")
    }
  }

  func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) {
    NSLog("IOSBackgroundLocationManager: monitoring failed for \(region?.identifier ?? "unknown"): \(error.localizedDescription)")
    LocationFileLogger.shared.warning("Geofence", "Monitoring failed for \(region?.identifier ?? "unknown"): \(error.localizedDescription)")

    // Re-registering geofences fails again whenever region monitoring is unavailable (location services
    // off, permission reduced, simulator). Calling resumeFromStoredState() straight from this callback
    // therefore looped forever on the main thread: UI froze and iOS killed the app (watchdog 0x8BADF00D).
    // Retry at most once per minute, and only one retry may be pending at a time.
    guard !geofenceRetryScheduled else { return }
    geofenceRetryScheduled = true
    DispatchQueue.main.asyncAfter(deadline: .now() + IOSBackgroundLocationManager.geofenceRetryDelay) { [weak self] in
      guard let self = self else { return }
      self.geofenceRetryScheduled = false
      guard IOSBackgroundLocationManager.isRunning else { return }
      self.registerGeofences(assignments: self.stateStore.geofenceAssignments)
    }
  }
}

/// Thread-safe "only once" flag (BGTask completion from the work or the expiration handler).
private final class OnceFlag {
  private let lock = NSLock()
  private var done = false

  /// True for the first caller only.
  func claim() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if done { return false }
    done = true
    return true
  }
}
