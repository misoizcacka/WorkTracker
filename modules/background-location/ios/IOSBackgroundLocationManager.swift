import Foundation
import CoreLocation
import UIKit
import BackgroundTasks

final class IOSBackgroundLocationManager: NSObject, CLLocationManagerDelegate {
  static let shared = IOSBackgroundLocationManager()

  // ─── Liveness flag ────────────────────────────────────────────────────────
  // Mirrors Android's PeriodicLocationTrackingService.isRunning AtomicBoolean.
  // Read by getDiagnostics() to report whether the tracker is currently active.
  private(set) static var isRunning: Bool = false

  // ─── BGTaskScheduler identifier ──────────────────────────────────────────
  // Must be added to Info.plist under "Permitted background task scheduler identifiers":
  //   app.koordinate.location.refresh
  static let bgTaskIdentifier = "app.koordinate.location.refresh"

  // ─── Tracking intervals (mirrors Android Constants) ──────────────────────
  // Active = worker travelling outside geofence  → frequent updates
  // Exit Pending = verifying exit with GPS       → very frequent updates
  // Passive = worker on site inside geofence     → infrequent updates
  // Indoor passive = faster exit detection for WiFi-based locations
  private let activeInterval: TimeInterval  = 1 * 60   //  1 min (match Android)
  private let exitPendingInterval: TimeInterval = 30   // 30 sec (EXIT_PENDING mode) 🔑
  private let passiveIndoorInterval: TimeInterval = 2 * 60   //  2 min (indoor - faster exit detection)
  private let passiveOutdoorInterval: TimeInterval = 5 * 60   //  5 min (outdoor - battery efficient)

  private let locationManager = CLLocationManager()
  private let stateStore = TrackingStateStore.shared
  private let authenticator = DeviceAuthenticator()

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
  private var backgroundTask: UIBackgroundTaskIdentifier = .invalid
  private var notificationId = "koord.work.session"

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

  // ─── Authorization ────────────────────────────────────────────────────────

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
    locationManager.requestWhenInUseAuthorization()
  }

  func requestAlwaysAuthorization() {
    locationManager.requestAlwaysAuthorization()
  }

  // ─── Start / Stop ─────────────────────────────────────────────────────────

  func start(
    workerId: String,
    assignmentId: String,
    companyId: String,
    supabaseConfig: SupabaseConfig,
    deviceToken: String,
    deviceSecret: String,
    geofenceAssignments: [GeofenceAssignment],
    sessionId: String = ""
  ) throws {
    let authStatus = locationManager.authorizationStatus
    guard authStatus == .authorizedAlways else {
      if authStatus == .notDetermined {
        locationManager.requestAlwaysAuthorization()
      }
      throw NSError(
        domain: "BackgroundLocation",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Background location permission must be set to 'Always Allow'."]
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
      currentMode = nil
    }

    stateStore.sessionId   = sessionId
    stateStore.workerId    = workerId
    stateStore.assignmentId = assignmentId
    stateStore.companyId   = companyId
    stateStore.supabaseConfig = supabaseConfig
    stateStore.geofenceAssignments = geofenceAssignments
    authenticator.storeCredentials(token: deviceToken, secret: deviceSecret)

    IOSBackgroundLocationManager.isRunning = true

    registerGeofences(assignments: geofenceAssignments)

    switchToMode(initialMode())

    locationManager.startMonitoringSignificantLocationChanges()
    shouldTreatNextLocationAsReconcile = true
    locationManager.requestLocation()

    // Notification disabled — blue location indicator shows tracking status
    // showForegroundNotification(locationName: supabaseConfig.locationName)
    scheduleBackgroundRefresh()

    LocationFileLogger.shared.info("Service", "Location tracking started: \(geofenceAssignments.count) geofences registered")
    
    flushPendingEvents()
  }

  func resumeFromStoredState() {
    guard stateStore.workerId != nil,
          stateStore.assignmentId != nil,
          stateStore.companyId != nil,
          stateStore.supabaseConfig != nil else {
      return
    }

    IOSBackgroundLocationManager.isRunning = true

    // FORCE-SWIPE DETECTION: Check if tracking was interrupted
    let gapSeconds = stateStore.trackingGapSeconds
    if gapSeconds > 600 {  // > 10 minutes
      LocationFileLogger.shared.warning("Service", "⚠️ Tracking gap detected: \(gapSeconds)s since last update. Resuming from stored state after process kill.")
      NSLog("IOSBackgroundLocationManager: Detected \(gapSeconds)s tracking gap - likely force-swiped")
    } else if gapSeconds > 0 {
      LocationFileLogger.shared.info("Service", "✓ Resuming tracking: \(gapSeconds)s gap (normal)")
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
    
    LocationFileLogger.shared.info("Service", "Location tracking resumed: \(stateStore.geofenceAssignments.count) geofences, mode: \(resumeMode.rawValue)")
  }

  /// Mode to start in: If we have insideState for the current assignment, use that. Otherwise fall
  /// back to the saved mode from before the kill (if any). If both are unknown, default to ACTIVE
  /// (better to burn a bit more battery than miss an exit).
  private func initialMode() -> TrackingMode {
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
    currentMode = nil  // next start() must configure location updates again
    currentModeIsActive = nil
    stateStore.clear()
    // Keep the device credentials while events are still queued. JS flushes right after
    // checkout; clearing here made that flush fail and the queue was lost.
    clearCredentialsIfQueueEmpty()
    removeNotification()
    cancelBackgroundRefresh()
    endBackgroundTask()

    // stop() is called from Expo's background queue. CoreLocation and the periodic Timer (scheduled on the
    // main run loop) must be stopped on the main thread, otherwise the Timer may keep firing after check-out.
    // Queued in order with start()'s main-thread work, so a quick stop() then start() stays consistent.
    runOnMain { [weak self] in
      guard let self = self else { return }
      self.exitPendingTimeoutWork?.cancel()
      self.exitPendingTimeoutWork = nil
      self.periodicTimer?.invalidate()
      self.periodicTimer = nil
      self.locationManager.showsBackgroundLocationIndicator = false
      self.locationManager.stopUpdatingLocation()
      self.locationManager.stopMonitoringSignificantLocationChanges()
      for region in self.locationManager.monitoredRegions {
        self.locationManager.stopMonitoring(for: region)
      }
    }
  }

  private func runOnMain(_ work: @escaping () -> Void) {
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }

  /// Clears the device credentials only when tracking is stopped and nothing is left to upload.
  private func clearCredentialsIfQueueEmpty() {
    guard !IOSBackgroundLocationManager.isRunning else { return }
    if LocationDbHelper.shared.unsyncedEventCount() == 0 {
      authenticator.clearCredentials()
    } else {
      NSLog("IOSBackgroundLocationManager: keeping device credentials until queued events are uploaded")
    }
  }

  // ─── Passive Geofence Monitoring (Auto Check-In) ─────────────────────────

  /**
   * Start passive geofence monitoring for auto check-in feature.
   * This registers OS-level geofence monitoring WITHOUT starting GPS tracking.
   * When the worker enters a geofence, the OS will trigger didEnterRegion delegate
   * which inserts an enter_geofence event into location_events table.
   * 
   * Battery efficient: ~0.5%/hour (uses cell tower + WiFi positioning)
   */
  func startGeofenceMonitoring(workerId: String, geofencesJson: String) throws {
    let authStatus = locationManager.authorizationStatus
    guard authStatus == .authorizedAlways else {
      throw NSError(
        domain: "BackgroundLocation",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Background location permission must be set to 'Always Allow' for geofence monitoring."]
      )
    }

    // Parse geofences JSON
    guard let jsonData = geofencesJson.data(using: .utf8),
          let geofences = try? JSONDecoder().decode([GeofenceAssignment].self, from: jsonData) else {
      throw NSError(
        domain: "BackgroundLocation",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "Failed to parse geofences JSON"]
      )
    }

    // Store minimal state for passive monitoring (no active session)
    stateStore.workerId = workerId
    stateStore.geofenceAssignments = geofences
    stateStore.isPassiveMonitoring = true

    // Register geofences with OS (no GPS tracking started)
    for region in locationManager.monitoredRegions {
      locationManager.stopMonitoring(for: region)
    }
    
    for geofence in geofences.prefix(20) where geofence.status != "completed" {
      let region = CLCircularRegion(
        center: CLLocationCoordinate2D(latitude: geofence.latitude, longitude: geofence.longitude),
        radius: geofence.radius,
        identifier: geofence.id
      )
      region.notifyOnEntry = true
      region.notifyOnExit = true
      locationManager.startMonitoring(for: region)
    }

    LocationFileLogger.shared.info("Service", "✅ Passive geofence monitoring started: \(geofences.count) geofences registered for auto check-in")
    NSLog("IOSBackgroundLocationManager: Passive monitoring started (\(geofences.count) geofences)")
  }

  /**
   * Stop passive geofence monitoring.
   * Called when auto check-in is disabled or when worker checks in (active tracking takes over).
   */
  func stopGeofenceMonitoring() {
    guard stateStore.isPassiveMonitoring else { return }

    stateStore.isPassiveMonitoring = false
    stateStore.workerId = nil
    stateStore.geofenceAssignments = []

    runOnMain { [weak self] in
      guard let self = self else { return }
      for region in self.locationManager.monitoredRegions {
        self.locationManager.stopMonitoring(for: region)
      }
    }

    LocationFileLogger.shared.info("Service", "🛑 Passive geofence monitoring stopped")
    NSLog("IOSBackgroundLocationManager: Passive monitoring stopped")
  }

  /**
   * Check if passive geofence monitoring is currently active.
   * Returns true if geofences are being monitored for auto check-in.
   */
  func isGeofenceMonitoringActive() -> Bool {
    return stateStore.isPassiveMonitoring
  }

  /**
   * Update the list of geofences being monitored (called when assignments change).
   * Only updates if passive monitoring is active.
   */
  func updateGeofences(geofencesJson: String) throws {
    guard stateStore.isPassiveMonitoring else {
      throw NSError(
        domain: "BackgroundLocation",
        code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Passive monitoring is not active. Call startGeofenceMonitoring first."]
      )
    }

    // Parse new geofences JSON
    guard let jsonData = geofencesJson.data(using: .utf8),
          let geofences = try? JSONDecoder().decode([GeofenceAssignment].self, from: jsonData) else {
      throw NSError(
        domain: "BackgroundLocation",
        code: 2,
        userInfo: [NSLocalizedDescriptionKey: "Failed to parse geofences JSON"]
      )
    }

    stateStore.geofenceAssignments = geofences

    // Re-register geofences with OS
    runOnMain { [weak self] in
      guard let self = self else { return }
      
      for region in self.locationManager.monitoredRegions {
        self.locationManager.stopMonitoring(for: region)
      }
      
      for geofence in geofences.prefix(20) where geofence.status != "completed" {
        let region = CLCircularRegion(
          center: CLLocationCoordinate2D(latitude: geofence.latitude, longitude: geofence.longitude),
          radius: geofence.radius,
          identifier: geofence.id
        )
        region.notifyOnEntry = true
        region.notifyOnExit = true
        self.locationManager.startMonitoring(for: region)
      }
    }

    LocationFileLogger.shared.info("Service", "🔄 Passive monitoring geofences updated: \(geofences.count) geofences")
    NSLog("IOSBackgroundLocationManager: Geofences updated (\(geofences.count) total)")
  }

  // ─── Diagnostics ──────────────────────────────────────────────────────────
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
      // Seconds since last live location tick — gap > 600s means process was killed/force-swiped
      "trackingGapSeconds":          stateStore.trackingGapSeconds,
    ]
  }

  // ─── Public flush (called from JS) ────────────────────────────────────────
  /// Flush unsynced native events to Supabase. Returns the number pushed.
  func flushPendingEventsFromJS(supabaseUrl: String?, supabaseKey: String?) async -> Int {
    // Prefer stored config (set during start()), fall back to JS-provided URL/key
    let config: SupabaseConfig
    if let stored = stateStore.supabaseConfig {
      config = stored
    } else if let url = supabaseUrl, let key = supabaseKey {
      config = SupabaseConfig(url: url, key: key, locationName: nil, accessToken: nil)
    } else {
      return 0
    }
    let service = SupabaseService(config: config, authenticator: authenticator)
    let flushed = await service.flushPendingEvents()
    // After checkout, this is the flush that empties the queue; drop the credentials then.
    clearCredentialsIfQueueEmpty()
    return flushed
  }

  // ─── App Lifecycle ────────────────────────────────────────────────────────

  @objc
  private func handleAppBecameActive() {
    reconcileCurrentState()
    
    // Notification disabled — blue location indicator shows tracking status
    // Re-show notification when app comes to foreground if session is active
    // iOS dismisses local notifications when the app is opened, so we need to re-show it
    // if stateStore.isSessionActive,
    //    let locationName = stateStore.supabaseConfig?.locationName {
    //   showForegroundNotification(locationName: locationName)
    // }
  }

  // ─── Geofence registration ────────────────────────────────────────────────

  private func registerGeofences(assignments: [GeofenceAssignment]) {
    for region in locationManager.monitoredRegions {
      locationManager.stopMonitoring(for: region)
    }
    // iOS caps monitored regions at 20 per app — same as Android's .prefix(20)
    for assignment in assignments.prefix(20) where assignment.status != "completed" {
      let region = CLCircularRegion(
        center: CLLocationCoordinate2D(latitude: assignment.latitude, longitude: assignment.longitude),
        radius: assignment.radius,
        identifier: assignment.id
      )
      region.notifyOnEntry = true
      region.notifyOnExit  = true
      locationManager.startMonitoring(for: region)
    }
  }

  private func currentAssignment() -> GeofenceAssignment? {
    guard let assignmentId = stateStore.assignmentId else { return nil }
    return stateStore.geofenceAssignments.first(where: { $0.id == assignmentId })
  }

  // ─── Location update mode ─────────────────────────────────────────────────

  /**
   * Switch to a new tracking mode.
   * 
   * PASSIVE: Inside geofence - balanced power, 5-min updates
   * EXIT_PENDING: Verifying exit - HIGH ACCURACY GPS, 30-sec updates 🔑
   * ACTIVE: Outside geofence - high accuracy GPS, 1-min updates
   */
  private func switchToMode(_ newMode: TrackingMode) {
    // Allow forced refresh even if already in that mode (e.g. resume from kill wants to reapply config)
    let forcedRefresh = (currentMode == nil)
    if currentMode == newMode && !forcedRefresh { return }
    
    let oldModeName = currentMode?.rawValue ?? "NONE"
    currentMode = newMode
    currentModeIsActive = (newMode == .active)  // For backwards compatibility
    stateStore.trackingMode = newMode

    // The mode itself is updated synchronously above, so callers read the new mode right away.
    // CoreLocation configuration and the periodic Timer need the main run loop: start() runs on
    // Expo's background queue and location processing runs in Tasks, where a Timer never fires.
    if Thread.isMainThread {
      applyLocationConfiguration(for: newMode, from: oldModeName)
    } else {
      DispatchQueue.main.async { [weak self] in
        self?.applyLocationConfiguration(for: newMode, from: oldModeName)
      }
    }
  }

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
      // Balanced power - WiFi/network OK, slow updates
      locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters
      locationManager.activityType = .other
      
    case .exitPending:
      // EXIT_PENDING: Possible exit detected - FORCE GPS to verify 🔑
      // High accuracy GPS forced, FAST updates (30 sec)
      locationManager.desiredAccuracy = kCLLocationAccuracyBest  // FORCE GPS 🔑
      locationManager.activityType = .fitness  // Prevents iOS throttling
      
    case .active:
      // ACTIVE: Worker traveling between sites
      // High accuracy GPS forced, regular updates (1 min)
      locationManager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
      locationManager.activityType = .fitness
    }
    
    // CRITICAL: These must stay as configured for continuous background tracking
    locationManager.distanceFilter = kCLDistanceFilterNone
    locationManager.pausesLocationUpdatesAutomatically = false
    // Show the blue location pill/bar while tracking in the background. With "Always" permission iOS
    // only shows it when this is true. It tells the worker tracking is active (like Android's notification).
    locationManager.showsBackgroundLocationIndicator = true
    locationManager.startUpdatingLocation()
    
    // Start periodic timer to force location requests
    startPeriodicLocationTimer()
    
    LocationFileLogger.shared.info("Service", "Mode switched: \(oldModeName) → \(newMode.rawValue)")
    NSLog("IOSBackgroundLocationManager: location updates mode → \(newMode.rawValue)")
  }
  
  /**
   * DEPRECATED: Use switchToMode() instead.
   * Kept for backwards compatibility with old code paths.
   */
  private func startLocationUpdates(active: Bool) {
    switchToMode(active ? .active : .passive)
  }
  
  private func startPeriodicLocationTimer() {
    // Determine interval based on current mode
    let interval = determineCurrentInterval()
    
    // Create timer that fires periodically to request location
    // This ensures we get updates even if startUpdatingLocation() is throttled by iOS
    periodicTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      guard let self = self else { return }
      
      // Check if we need to adjust interval based on last location (indoor/outdoor detection)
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
  
  private func determineCurrentInterval() -> TimeInterval {
    guard let lastLocation = stateStore.lastKnownLocation else {
      // No last location, use default based on mode
      switch currentMode ?? .passive {
      case .active:
        return activeInterval
      case .exitPending:
        return exitPendingInterval
      case .passive:
        return passiveOutdoorInterval
      }
    }
    
    switch currentMode ?? .passive {
    case .active:
      return activeInterval  // Always 1 minute
    case .exitPending:
      return exitPendingInterval  // Always 30 seconds 🔑
    case .passive:
      // Passive mode: indoor vs outdoor detection
      // Note: We can't get the actual CLLocation here, so we use stored coordinate
      // This is approximate but good enough for interval selection
      let isIndoor = true  // Default to indoor (faster updates) for safety
      return isIndoor ? passiveIndoorInterval : passiveOutdoorInterval
    }
  }

  // ─── Location processing ──────────────────────────────────────────────────

  private func reconcileCurrentState() {
    guard CLLocationManager.locationServicesEnabled() else { return }
    shouldTreatNextLocationAsReconcile = true
    locationManager.requestLocation()
  }

  private func handleLocation(_ location: CLLocation) {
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

  private func processLocation(_ location: CLLocation, source: String) async {
    guard let workerId = stateStore.workerId,
          let companyId = stateStore.companyId,
          let config = stateStore.supabaseConfig,
          let currentAssignmentId = stateStore.assignmentId else { return }

    // ============ IMPROVED GEOFENCE POLICY WITH EXIT_PENDING STATE ============
    // Mirrors Android's 3-state system: PASSIVE → EXIT_PENDING → ACTIVE
    
    var transitionDetected = false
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
          NSLog("IOSBackgroundLocationManager: ✅ CONFIRMED ENTER for \(currentAssignment.id.prefix(8))")
          stateStore.updateInsideState(for: currentAssignment.id, isInside: true)
          stateStore.isExitPending = false
          transitionDetected = true
          modeChangeNeeded = true
          newMode = .passive
          
          let icon = location.horizontalAccuracy <= 20 ? "🟢" : (location.horizontalAccuracy <= 50 ? "🟡" : "🔵")
          LocationFileLogger.shared.info("Geofence", "\(icon) ENTER geofence \(currentAssignment.id.prefix(8)) (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
          
          await emitEvent(
            type: "enter_geofence",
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
        } else {
          // Entry quality insufficient - log and skip
          let reason = "WiFi quality insufficient for entry (accuracy: \(Int(location.horizontalAccuracy))m)"
          LocationFileLogger.shared.warning("Geofence", "⚠️ Geofence entry blocked: \(reason)")
          NSLog("IOSBackgroundLocationManager: Skipping geofence entry: \(reason)")
        }
      } else {
        // ============ EXIT LOGIC WITH EXIT_PENDING STATE ============
        
        if isGPS {
          // CONFIRMED EXIT WITH GPS - switch to ACTIVE immediately
          NSLog("IOSBackgroundLocationManager: ✅ CONFIRMED EXIT for \(currentAssignment.id.prefix(8)) with GPS")
          stateStore.updateInsideState(for: currentAssignment.id, isInside: false)
          stateStore.isExitPending = false
          transitionDetected = true
          modeChangeNeeded = true
          newMode = .active
          
          let icon = location.horizontalAccuracy <= 20 ? "🟢" : "🟡"
          LocationFileLogger.shared.info("Geofence", "\(icon) EXIT geofence \(currentAssignment.id.prefix(8)) (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
          
          await emitEvent(
            type: "exit_geofence",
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
        } else if !stateStore.isExitPending {
          // POSSIBLE EXIT DETECTED - switch to EXIT_PENDING to verify with GPS
          NSLog("IOSBackgroundLocationManager: 🔍 POSSIBLE EXIT detected for \(currentAssignment.id.prefix(8)) - switching to EXIT_PENDING mode")
          LocationFileLogger.shared.warning("Geofence", "🔍 Possible exit detected (accuracy: \(Int(location.horizontalAccuracy))m, dist: \(Int(distance))m) - activating high-accuracy GPS to verify")
          stateStore.isExitPending = true
          modeChangeNeeded = true
          newMode = .exitPending
        } else {
          // Already in EXIT_PENDING mode, still no GPS confirmation
          NSLog("IOSBackgroundLocationManager: ⏳ EXIT_PENDING: Waiting for GPS confirmation (got accuracy: \(Int(location.horizontalAccuracy))m)")
          LocationFileLogger.shared.warning("Geofence", "⏳ EXIT_PENDING: Waiting for GPS (accuracy: \(Int(location.horizontalAccuracy))m, dist: \(Int(distance))m)")
        }
      }
    } else if stateStore.isExitPending && isNowInside {
      if location.horizontalAccuracy <= 50 {
        // FALSE ALARM - we thought we were exiting but GPS confirms we're still inside
        NSLog("IOSBackgroundLocationManager: ❌ FALSE ALARM: GPS confirms still inside \(currentAssignment.id.prefix(8))")
        LocationFileLogger.shared.info("Geofence", "❌ Exit false alarm - GPS confirms still inside (dist: \(Int(distance))m, accuracy: \(Int(location.horizontalAccuracy))m)")
        stateStore.isExitPending = false
        modeChangeNeeded = true
        newMode = .passive
      } else {
        // An imprecise (WiFi/cell) fix "inside" must not cancel a pending exit: WiFi often snaps
        // to the site after the worker has left. Same rule as Android (GPS required to cancel).
        NSLog("IOSBackgroundLocationManager: ⏳ EXIT_PENDING: inside reading too imprecise to cancel (accuracy: \(Int(location.horizontalAccuracy))m)")
      }
    }
    
    // Apply mode change if needed
    if modeChangeNeeded, let newMode = newMode {
      NSLog("IOSBackgroundLocationManager: 🔄 Mode change requested: \(currentMode?.rawValue ?? "NONE") → \(newMode.rawValue)")
      switchToMode(newMode)
    }
    
    if transitionDetected {
      stateStore.lastLocationEventAt = Date()
    }

    // ============ PERIODIC TRACKING LOGIC ============
    // While verifying a possible exit, the 30-second GPS fixes only feed the transition logic above.
    // They are not stored as events: they add no value to hours or reports, only rows and uploads.
    if (currentMode ?? .passive) == .exitPending {
      return
    }

    let interval: TimeInterval
    switch currentMode ?? .passive {
    case .active:
      interval = activeInterval  // 1 min
    case .exitPending:
      interval = exitPendingInterval  // 30 sec 🔑
    case .passive:
      let isIndoor = location.horizontalAccuracy > 65
      interval = isIndoor ? passiveIndoorInterval : passiveOutdoorInterval
    }
    
    if let lastSent = stateStore.lastLocationEventAt,
       Date().timeIntervalSince(lastSent) < interval {
      return
    }

    // Send periodic update
    let trackingType: String
    let modeLabel: String
    switch currentMode ?? .passive {
    case .active:
      trackingType = "active_tracking"
      modeLabel = "active"
    case .exitPending:
      trackingType = "active_tracking"  // unreachable: exitPending returns above
      modeLabel = "exit_pending"
    case .passive:
      trackingType = "passive_tracking"
      let isIndoor = location.horizontalAccuracy > 65
      modeLabel = isIndoor ? "passive_indoor" : "passive_outdoor"
    }
    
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
    
    let icon = location.horizontalAccuracy <= 20 ? "🟢" : (location.horizontalAccuracy <= 50 ? "🟡" : "🔵")
    LocationFileLogger.shared.info("LocationUpdate", "\(icon) Periodic update (\(modeLabel)): (\(String(format: "%.6f", location.coordinate.latitude)), \(String(format: "%.6f", location.coordinate.longitude))) accuracy: \(String(format: "%.1f", location.horizontalAccuracy))m")
    
    stateStore.lastLocationEventAt = Date()
  }

  // ─── Geofence delegate transition handler ────────────────────────────────

  private func handleRegionTransition(region: CLRegion, isInside: Bool, source: String) {
    guard let assignment = stateStore.geofenceAssignments
            .first(where: { $0.id == region.identifier && $0.status != "completed" }),
          let workerId = stateStore.workerId,
          let companyId = stateStore.companyId,
          let config = stateStore.supabaseConfig else {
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
      LocationFileLogger.shared.warning("Geofence", "⚠️ OS geofence \(isInside ? "enter" : "exit") not confirmed: no recent good-quality fix (\(Int(accuracy))m)")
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
        LocationFileLogger.shared.warning("Geofence", "⚠️ OS geofence exit not confirmed (got \(Int(location.horizontalAccuracy))m accuracy at \(Int(distance))m) - verifying with GPS")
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

    let icon = location.horizontalAccuracy <= 20 ? "🟢" : (location.horizontalAccuracy <= 50 ? "🟡" : "🔵")
    LocationFileLogger.shared.info("Geofence", "\(icon) \(isInside ? "ENTER" : "EXIT") geofence \(assignment.id.prefix(8)) via \(source) (accuracy: \(Int(location.horizontalAccuracy))m)")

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

  // ─── Passive Monitoring Transition Handler (Auto Check-In) ───────────────

  /**
   * Handle geofence transitions during passive monitoring (auto check-in mode).
   * This inserts enter_geofence/exit_geofence events into location_events table
   * WITHOUT starting active GPS tracking. The React Native layer polls this table
   * and triggers auto check-in after 60s verification delay.
   */
  private func handlePassiveMonitoringTransition(region: CLRegion, isInside: Bool) {
    guard let assignment = stateStore.geofenceAssignments
            .first(where: { $0.id == region.identifier && $0.status != "completed" }),
          let workerId = stateStore.workerId else {
      NSLog("IOSBackgroundLocationManager: Passive monitoring event ignored - assignment not found")
      return
    }

    // Get current location for event coordinates (use geofence center if no recent location)
    let location: CLLocation
    if let recentLocation = locationManager.location,
       -recentLocation.timestamp.timeIntervalSinceNow <= 30 {
      location = recentLocation
    } else {
      // No recent location - use geofence center coordinates
      location = CLLocation(
        latitude: assignment.latitude,
        longitude: assignment.longitude
      )
    }

    let type = isInside ? "enter_geofence" : "exit_geofence"
    let icon = isInside ? "🟢" : "🔴"
    
    LocationFileLogger.shared.info("Geofence", "\(icon) PASSIVE \(type) for \(assignment.id.prefix(8)) - will trigger auto check-in after 60s verification")
    NSLog("IOSBackgroundLocationManager: Passive monitoring \(type) detected for \(assignment.id.prefix(8))")

    // Insert event into location_events table (React Native will poll and handle auto check-in)
    performBackgroundWork {
      // For passive monitoring, we need minimal Supabase config to insert events
      // The config will be provided by React Native when it starts monitoring
      guard let config = self.stateStore.supabaseConfig else {
        // Store event locally if no config available yet
        let event = LocationEventRecord(
          id: UUID().uuidString.lowercased(),
          createdAt: Date(),
          companyId: "", // Will be filled when synced
          workerId: workerId,
          assignmentId: assignment.id,
          type: type,
          latitude: location.coordinate.latitude,
          longitude: location.coordinate.longitude,
          notes: "Passive monitoring \(type) - awaiting auto check-in"
        )
        LocationDbHelper.shared.insertLocationEvent(event)
        LocationFileLogger.shared.info("Service", "Event queued locally (no Supabase config yet)")
        return
      }

      await self.emitEvent(
        type: type,
        assignmentId: assignment.id,
        workerId: workerId,
        companyId: "", // Company ID will be set by React Native during auto check-in
        latitude: location.coordinate.latitude,
        longitude: location.coordinate.longitude,
        notes: "Passive monitoring \(type) - awaiting auto check-in",
        config: config,
        timestamp: location.timestamp,
        mock: IOSBackgroundLocationManager.isMock(location)
      )
      
      let service = SupabaseService(config: config, authenticator: self.authenticator)
      await service.flushPendingEvents()
    }
  }

  // ─── Event emission ───────────────────────────────────────────────────────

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
    let event = LocationEventRecord(
      id: UUID().uuidString.lowercased(),
      createdAt: IOSBackgroundLocationManager.eventTime(for: timestamp),
      companyId: companyId,
      workerId: workerId,
      assignmentId: assignmentId,
      type: type,
      latitude: latitude,
      longitude: longitude,
      notes: mock ? ((notes ?? "") + " | [MOCK_LOCATION]") : notes
    )
    let service = SupabaseService(config: config, authenticator: authenticator)
    _ = await service.sendEvent(event)
  }

  // ─── Flush helpers ────────────────────────────────────────────────────────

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

  // ─── Background task management ──────────────────────────────────────────

  private func performBackgroundWork(_ work: @escaping () async -> Void) {
    beginBackgroundTask()
    Task {
      await work()
      endBackgroundTask()
    }
  }

  private func beginBackgroundTask() {
    guard backgroundTask == .invalid else { return }
    backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "KoordBackgroundLocation") { [weak self] in
      self?.endBackgroundTask()
    }
  }

  private func endBackgroundTask() {
    guard backgroundTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backgroundTask)
    backgroundTask = .invalid
  }

  // ─── BGTaskScheduler (iOS equivalent of Android WorkManager) ─────────────
  // This fires approximately every 15 minutes even when the app is fully suspended.
  // It flushes the pending event queue so nothing is lost if the CLLocationManager
  // delegate is not woken up by the OS.
  //
  // Setup required in Xcode:
  //   1. Add BGTaskScheduler to Signing & Capabilities → Background Modes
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

  private func scheduleBackgroundRefresh() {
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

    // Guard: nothing to do if there's no active session
    guard stateStore.workerId != nil else {
      task.setTaskCompleted(success: true)
      return
    }

    task.expirationHandler = {
      task.setTaskCompleted(success: false)
    }

    Task {
      // Resume location tracking if it was stopped
      resumeFromStoredState()
      // Flush any queued events
      await flushPendingEventsAsync()
      task.setTaskCompleted(success: true)
    }
  }

  // ─── Foreground notification (mirrors Android showForegroundNotification) ─
  // iOS doesn't have foreground services but we can show a persistent local
  // notification while a work session is active, matching Android's behavior.

  private func showForegroundNotification(locationName: String?) {
    let content = UNMutableNotificationContent()
    let name = locationName?.trimmingCharacters(in: .whitespaces)
    content.title = (name?.isEmpty == false) ? "Working at \(name!)" : "Koordinate - Work Session Active"
    content.body  = "Location tracking is active."
    content.sound = .none

    // Persistent notification — no trigger means it fires immediately and stays
    let request = UNNotificationRequest(
      identifier: notificationId,
      content: content,
      trigger: nil
    )

    UNUserNotificationCenter.current().add(request) { error in
      if let error {
        NSLog("IOSBackgroundLocationManager: notification error: \(error.localizedDescription)")
      }
    }
  }

  private func removeNotification() {
    UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [notificationId])
    UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [notificationId])
  }

  // ─── CLLocationManagerDelegate ────────────────────────────────────────────

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else { return }
    handleLocation(location)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    NSLog("IOSBackgroundLocationManager: location update failed: \(error.localizedDescription)")
  }

  func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
    // Check if this is passive monitoring (auto check-in) or active tracking
    if stateStore.isPassiveMonitoring {
      handlePassiveMonitoringTransition(region: region, isInside: true)
    } else {
      handleRegionTransition(region: region, isInside: true, source: "os_geofence_enter")
    }
  }

  func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
    // Check if this is passive monitoring (auto check-in) or active tracking
    if stateStore.isPassiveMonitoring {
      handlePassiveMonitoringTransition(region: region, isInside: false)
    } else {
      handleRegionTransition(region: region, isInside: false, source: "os_geofence_exit")
    }
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if manager.authorizationStatus == .authorizedAlways {
      resumeFromStoredState()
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
