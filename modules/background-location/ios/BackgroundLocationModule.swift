import ExpoModulesCore

public class BackgroundLocationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackgroundLocation")

    // Fired when native code checks in automatically and when the server answers the upload.
    // Body: { sessionId, status: "checked_in" | "synced" | "already_checked_in" | "open_session_earlier" | "rejected"
    //         | "disabled_permissions" (sessionId "") | "session_ended"
    //         | "checked_out" | "checkout_synced" | "checkout_already_ended" | "checkout_rejected" }.
    Events("onAutoCheckIn")

    OnCreate {
      AutoCheckInEvents.listener = { [weak self] sessionId, status in
        self?.sendEvent("onAutoCheckIn", ["sessionId": sessionId, "status": status])
      }
    }

    OnDestroy {
      AutoCheckInEvents.listener = nil
    }

    //  start 
    AsyncFunction("start") { (
      workerId: String,
      assignmentId: String,
      companyId: String,
      supabaseConfig: String,
      deviceToken: String,
      deviceSecret: String,
      geofenceAssignments: String
    ) in
      let decoder = JSONDecoder()
      guard let supabaseConfigData = supabaseConfig.data(using: .utf8),
            let assignmentsData = geofenceAssignments.data(using: .utf8) else {
        throw NSError(domain: "BackgroundLocation", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid input payload."])
      }

      let parsedConfig      = try decoder.decode(SupabaseConfig.self, from: supabaseConfigData)
      let parsedAssignments = try decoder.decode([GeofenceAssignment].self, from: assignmentsData)

      try IOSBackgroundLocationManager.shared.start(
        workerId: workerId,
        assignmentId: assignmentId,
        companyId: companyId,
        supabaseConfig: parsedConfig,
        deviceToken: deviceToken,
        deviceSecret: deviceSecret,
        geofenceAssignments: parsedAssignments,
        sessionId: parsedConfig.sessionId ?? ""
      )
    }

    //  stop 
    AsyncFunction("stop") {
      IOSBackgroundLocationManager.shared.stop()
    }

    // Break: stop recording location but keep the session open. false if no session is tracked.
    AsyncFunction("pause") { () -> Bool in
      return IOSBackgroundLocationManager.shared.pause()
    }

    // End of a break: record location again for the same session.
    AsyncFunction("resume") { () -> Bool in
      return IOSBackgroundLocationManager.shared.resume()
    }

    AsyncFunction("isPaused") { () -> Bool in
      return IOSBackgroundLocationManager.shared.isPaused
    }

    //  getDiagnostics 
    // Returns a map matching Android's getDiagnostics() shape exactly, so the
    // JS diagnostics screen works on both platforms without platform branching.
    AsyncFunction("getDiagnostics") { () -> [String: Any] in
      return IOSBackgroundLocationManager.shared.getDiagnostics()
    }

    //  flushPendingEvents 
    // Manually flush the native queues (auto check-ins, auto check-outs, location events) to
    // Supabase, one flush at a time. Afterwards sent data older than 7 days is deleted.
    // Called from JS when the app comes to the foreground (same as Android).
    // supabaseUrl / supabaseKey are optional; stored config is preferred.
    AsyncFunction("flushPendingEvents") { (supabaseUrl: String?, supabaseKey: String?) -> Int in
      return await IOSBackgroundLocationManager.shared.flushPendingEventsFromJS(
        supabaseUrl: supabaseUrl,
        supabaseKey: supabaseKey
      )
    }

    // Rows the server has not yet accepted or permanently rejected, across all native queues:
    // location events, auto check-ins and auto check-outs. Rejects if the database can't be read
    // (never reports 0 then, because 0 lets the app call signOutCleanup()).
    AsyncFunction("getUnsentCount") { () -> Int in
      guard let events = LocationDbHelper.shared.unsyncedEventCountOrNil(),
            let autoRows = AutoCheckInDb.shared.queuedCount() else {
        throw NSError(domain: "BackgroundLocation", code: 3, userInfo: [NSLocalizedDescriptionKey: "Could not read the native location database."])
      }
      return events + autoRows
    }

    // Sign-out, called by JS only after getUnsentCount() returned 0: stops all tracking and
    // region monitoring and deletes everything this module stored on the phone (location DB,
    // auto check-in/out data and settings, device credentials, tracking state, log files).
    AsyncFunction("signOutCleanup") {
      await IOSBackgroundLocationManager.shared.signOutCleanup()
    }

    //  Authorization helpers 
    AsyncFunction("requestWhenInUseAuthorization") {
      IOSBackgroundLocationManager.shared.requestWhenInUseAuthorization()
    }

    AsyncFunction("requestAlwaysAuthorization") {
      IOSBackgroundLocationManager.shared.requestAlwaysAuthorization()
    }

    AsyncFunction("getAuthorizationStatus") {
      IOSBackgroundLocationManager.shared.authorizationStatus()
    }

    //  Logging / Diagnostics (matching Android API) 
    AsyncFunction("getRecentLogs") { (maxLines: Int) -> String in
      return LocationFileLogger.shared.getRecentLogs(maxLines: maxLines)
    }

    AsyncFunction("exportLogs") { () -> String in
      return LocationFileLogger.shared.exportAllLogs()
    }

    AsyncFunction("getLogStats") { () -> [String: Any] in
      return LocationFileLogger.shared.getLogStats()
    }

    AsyncFunction("clearLogs") {
      LocationFileLogger.shared.clearLogs()
    }

    // Deletes local location data that already reached the server. `olderThanDays` 0 also
    // removes recent sent data and the stored auto check-in sites (used at sign-out).
    // Unsent events and queued auto check-ins/outs are always kept so they still upload.
    AsyncFunction("purgeLocalData") { (olderThanDays: Int) -> Int in
      let days = max(0, olderThanDays)
      let cutoff = days == 0
        ? Date().addingTimeInterval(24 * 60 * 60)
        : Date().addingTimeInterval(-Double(days) * 24 * 60 * 60)
      let events = LocationDbHelper.shared.deleteSentEvents(before: cutoff)
      let autoRows = AutoCheckInDb.shared.deleteFinished(before: cutoff)
      if days == 0 {
        AutoCheckInStore.shared.clearConfigIfDisabled()
      }
      return max(0, events) + max(0, autoRows)
    }

    //  Automatic check-in 
    // The app sends the worker's upcoming sites and assignments plus everything native code needs
    // to check in on its own. See AutoCheckInManager for the flow.
    AsyncFunction("startGeofenceMonitoring") { (configJson: String) in
      guard let data = configJson.data(using: .utf8) else {
        throw NSError(domain: "BackgroundLocation", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid auto check-in config."])
      }
      let config = try JSONDecoder().decode(AutoCheckInConfig.self, from: data)
      AutoCheckInManager.shared.configure(config)
    }

    AsyncFunction("stopGeofenceMonitoring") {
      AutoCheckInManager.shared.disable()
    }

    AsyncFunction("isGeofenceMonitoringActive") { () -> Bool in
      return AutoCheckInStore.shared.isEnabled
    }

    // Notification texts in the app's language (native code can't use i18next).
    AsyncFunction("setLocalizedStrings") { (stringsJson: String) in
      LocalizedStrings.save(stringsJson)
    }

    // Auto check-ins whose current status the app hasn't acknowledged yet (see AUTO_CHECKIN.md).
    AsyncFunction("getAutoCheckIns") { () -> [[String: Any]] in
      return AutoCheckInDb.shared.unseen()
    }

    // JSON array [{ "id": "...", "status": 1 }]: statuses the app has imported.
    AsyncFunction("ackAutoCheckIns") { (json: String) in
      AutoCheckInDb.shared.ack(json: json)
    }

    // Cancels a queued (not yet uploaded) auto check-in. Returns false if it already reached the server.
    AsyncFunction("cancelAutoCheckIn") { (id: String) -> Bool in
      return await AutoCheckInManager.shared.cancel(id: id)
    }

    // "location" / "notifications" when native code switched auto check-in off for a missing
    // permission, null otherwise.
    AsyncFunction("getAutoCheckInDisabledReason") { () -> String? in
      return AutoCheckInStore.shared.disabledReason
    }

    // The worker switched auto check-in on again; startGeofenceMonitoring() may enable it now.
    AsyncFunction("clearAutoCheckInDisabledReason") {
      AutoCheckInStore.shared.clearDisabledReason()
    }

    //  Automatic check-out 
    // The last site of each day plus what native code needs to check out on its own, or
    // { "enabled": false }. See AutoCheckOutManager.
    AsyncFunction("setAutoCheckOutConfig") { (configJson: String) in
      guard let data = configJson.data(using: .utf8) else {
        throw NSError(domain: "BackgroundLocation", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid auto check-out config."])
      }
      let config = try JSONDecoder().decode(AutoCheckOutConfig.self, from: data)
      AutoCheckOutManager.shared.configure(config)
    }

    // Auto check-outs whose current status the app hasn't acknowledged yet.
    AsyncFunction("getAutoCheckOuts") { () -> [[String: Any]] in
      return AutoCheckInDb.shared.unseenCheckOuts()
    }

    // JSON array [{ "sessionId": "...", "status": 1 }]: statuses the app has imported.
    AsyncFunction("ackAutoCheckOuts") { (json: String) in
      AutoCheckInDb.shared.ackCheckOuts(json: json)
    }
  }
}
