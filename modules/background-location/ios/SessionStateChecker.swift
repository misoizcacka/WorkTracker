import Foundation

/// Asks the server whether the tracked session is still open, so a check-out made elsewhere (e.g. by
/// a manager while the app is closed) stops native tracking. Contract: AUTO_CHECKIN.md, "Session
/// state check". Offline or on errors nothing changes; the next check tries again.
final class SessionStateChecker {
  static let shared = SessionStateChecker()

  private static let interval: TimeInterval = 15 * 60
  private static let rpcName = "get_work_session_state_from_device"

  private struct Request {
    let sessionId: String
    let workerId: String
    let config: SupabaseConfig
  }

  private let stateStore = TrackingStateStore.shared
  private let lock = NSLock()
  private var isRunning = false

  private init() {}

  /// Cheap to call often: runs at most once per 15 min, only while a session is tracked.
  /// Holds background task time so it can finish with the app in the background.
  func checkIfDue() {
    guard let request = begin(force: false) else { return }
    runInBackground(request)
  }

  /// Like checkIfDue(), but ignores the 15-min interval: on resume after a relaunch the session
  /// may have been ended while the app was closed, so ask right away.
  func checkNow() {
    guard let request = begin(force: true) else { return }
    runInBackground(request)
  }

  private func runInBackground(_ request: Request) {
    let task = BackgroundTask.begin("KoordSessionStateCheck")
    Task {
      await self.run(request)
      self.finishRun()
      task.end()
    }
  }

  /// Same as checkIfDue(), but waits for the answer (BGAppRefreshTask handler).
  func checkIfDueAndWait() async {
    guard let request = begin(force: false) else { return }
    await run(request)
    finishRun()
  }

  /// Returns the request if a check is due (or `force`) and marks it running, nil otherwise.
  private func begin(force: Bool) -> Request? {
    if !force, let last = stateStore.lastSessionStateCheckAt {
      let elapsed = Date().timeIntervalSince(last)
      // A negative value means the clock was set back; check then.
      if elapsed >= 0 && elapsed < Self.interval { return nil }
    }
    guard stateStore.isSessionActive,
          let sessionId = stateStore.sessionId, !sessionId.isEmpty,
          let workerId = stateStore.workerId,
          let config = stateStore.supabaseConfig else { return nil }

    lock.lock()
    defer { lock.unlock() }
    guard !isRunning else { return nil }
    isRunning = true
    stateStore.lastSessionStateCheckAt = Date()
    return Request(sessionId: sessionId, workerId: workerId, config: config)
  }

  private func finishRun() {
    lock.lock()
    isRunning = false
    lock.unlock()
  }

  private func run(_ request: Request) async {
    let payloadObject: [String: Any] = [
      "session_id": request.sessionId,
      "worker_id": request.workerId,
      "requested_at": AutoCheckInDb.isoUtc(Date()),
    ]
    guard let payloadData = try? JSONSerialization.data(withJSONObject: payloadObject, options: [.sortedKeys]),
          let payload = String(data: payloadData, encoding: .utf8) else { return }

    let service = SupabaseService(config: request.config, authenticator: DeviceAuthenticator())
    let response = await service.callSignedRpc(Self.rpcName, payload: payload)
    // The function returns a JSON string: "open", "ended" or "missing". Only "ended" acts.
    guard response.result == .success,
          let body = response.body, body.contains("ended") else { return }
    // The worker may have checked out (or in again) meanwhile.
    guard stateStore.sessionId == request.sessionId else { return }

    let message = "Session \(request.sessionId.prefix(8)) was ended on the server, stopping tracking"
    NSLog("SessionStateChecker: \(message)")
    LocationFileLogger.shared.info("SessionState", message)
    // Same as a check-out in the app; stop() re-arms auto check-in.
    IOSBackgroundLocationManager.shared.stop()
    AutoCheckInEvents.emit(request.sessionId, "session_ended")
  }
}
