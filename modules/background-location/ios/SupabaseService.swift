import Foundation

final class SupabaseService {
  /// Outcome of a single upload attempt. Only `.success` and `.rejected` change the row's status.
  /// `.retryable` leaves the row queued (synced = 0) so a later flush tries again.
  enum PushResult {
    case success
    case retryable
    case rejected
  }

  /// HTTP codes PostgREST returns for errors that a retry won't fix (RAISE EXCEPTION,
  /// invalid input, conflicts). Everything else (401/403/404/408/429/5xx, network errors)
  /// is treated as temporary.
  private static let permanentHttpCodes: Set<Int> = [400, 409, 422]

  private let config: SupabaseConfig
  private let authenticator: DeviceAuthenticator
  private let dbHelper = LocationDbHelper.shared
  private let session: URLSession
  /// ISO8601DateFormatter is thread-safe; one shared instance (a service is created per event).
  private static let isoFormatter: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    return formatter
  }()
  private var formatter: ISO8601DateFormatter { SupabaseService.isoFormatter }

  init(config: SupabaseConfig, authenticator: DeviceAuthenticator, session: URLSession = .shared) {
    self.config = config
    self.authenticator = authenticator
    self.session = session
  }

  //  Public API 

  /// Insert the event into the local DB and attempt to push it immediately.
  /// Returns true if the event was accepted by the server.
  func sendEvent(_ event: LocationEventRecord) async -> Bool {
    guard dbHelper.insertLocationEvent(event) else {
      NSLog("SupabaseService: skipping \(event.type) for assignment \(event.assignmentId) - local insert rejected (duplicate)")
      return false
    }
    // Same lock as the flush, so a running flush and this push never upload the same row at once.
    await SupabaseService.flushLock.lock()
    // A flush that held the lock meanwhile may have sent (or rejected) the row already, and a
    // sign-out may have deleted it: push only a row that is still queued.
    let status = dbHelper.syncStatus(id: event.id)
    guard status == 0 else {
      await SupabaseService.flushLock.unlock()
      return status == LocationDbHelper.syncStatusSynced
    }
    let result = await push(event)
    await SupabaseService.flushLock.unlock()
    return result == .success
  }

  /// Runs `body` while holding the flush lock (no flush or single push runs meanwhile).
  /// Used by sign-out to delete the queues.
  static func withFlushLock<T>(_ body: () async throws -> T) async rethrows -> T {
    await flushLock.lock()
    do {
      let result = try await body()
      await flushLock.unlock()
      return result
    } catch {
      await flushLock.unlock()
      throw error
    }
  }

  /// One flush (or single push) of the native queues at a time, across all SupabaseService
  /// instances. A second caller waits for the first one.
  private static let flushLock = AsyncLock()

  /// Sent location events (and finished auto check-ins/outs the app imported) are kept on the
  /// phone for at most this long. Same as purgeLocalData(7).
  static let sentRetentionDays = 7

  /// Deletes sent/rejected location events and finished auto check-ins/outs older than 7 days.
  /// Unsent rows are kept. Returns the number of deleted rows.
  @discardableResult
  static func purgeOldSentData() -> Int {
    let cutoff = Date().addingTimeInterval(-Double(sentRetentionDays) * 24 * 60 * 60)
    let events = LocationDbHelper.shared.deleteSentEvents(before: cutoff)
    let autoRows = AutoCheckInDb.shared.deleteFinished(before: cutoff)
    return max(0, events) + max(0, autoRows)
  }

  /// Flush unsynced events from the local DB, oldest first.
  /// Mirrors Android SupabaseService.flushPendingEvents():
  ///   - `.success`: row marked synced.
  ///   - `.rejected` (permanent 4xx): row moved to the rejected status so it doesn't block the queue.
  ///   - `.retryable` (network error, 5xx, credentials unavailable e.g. phone locked): the flush stops
  ///     and the row stays queued. The same condition would hit every following row, and continuing
  ///     would re-read the same rows forever.
  /// Single-flight (flushLock). Afterwards sent data older than 7 days is deleted, so background
  /// flushes without the app purge too.
  /// Returns the number of events successfully pushed.
  @discardableResult
  func flushPendingEvents(limit: Int = 25) async -> Int {
    await SupabaseService.flushLock.lock()
    let flushed = await flushQueues(limit: limit)
    await SupabaseService.flushLock.unlock()
    SupabaseService.purgeOldSentData()
    return flushed
  }

  /// Caller holds flushLock.
  private func flushQueues(limit: Int) async -> Int {
    // Auto check-ins first: the session has to exist on the server before the app syncs its end
    // time, and it is the most important row in the queue.
    _ = await AutoCheckInManager.shared.flushPending(service: self)
    // Then automatic check-outs (after the check-ins, so their sessions exist on the server).
    _ = await AutoCheckOutManager.shared.flushPending(fallback: self)

    var totalFlushed = 0
    var totalRejected = 0

    flush: while true {
      let pending = dbHelper.unsyncedEvents(limit: limit)
      guard !pending.isEmpty else { break }

      NSLog("SupabaseService: flushPendingEvents - flushing batch of \(pending.count)")

      for event in pending {
        switch await push(event) {
        case .success:
          totalFlushed += 1
        case .rejected:
          totalRejected += 1
        case .retryable:
          NSLog("SupabaseService: flushPendingEvents - temporary failure, stopping. Remaining events stay queued.")
          break flush
        }
      }
    }

    NSLog("SupabaseService: flushPendingEvents - flushed \(totalFlushed), rejected \(totalRejected)")
    return totalFlushed
  }

  //  Private helpers 

  /// Attempt to push a single persisted event and record the outcome in the local DB.
  private func push(_ event: LocationEventRecord) async -> PushResult {
    // The Keychain can be unreadable (e.g. before first unlock after a reboot). That is temporary.
    guard let deviceToken = authenticator.deviceToken else {
      NSLog("SupabaseService: no device token available — event \(event.id) stays queued for retry")
      return .retryable
    }

    let body: Data
    switch buildRequestBody(event: event, deviceToken: deviceToken) {
    case .success(let data):
      body = data
    case .failure(let error):
      switch error {
      case .secretUnavailable:
        NSLog("SupabaseService: device secret unavailable — event \(event.id) stays queued for retry")
        return .retryable
      case .serializationFailed:
        // A row that can't be encoded will never succeed; don't let it block the queue.
        NSLog("SupabaseService: event \(event.id) can't be serialized - marking rejected")
        // If the status can't be saved, stop the flush instead of reading the row again.
        return dbHelper.markRejected(id: event.id) ? .rejected : .retryable
      }
    }

    let response = await post(function: "insert_location_event", body: body, label: "event \(event.id)")
    switch response.result {
    case .success:
      // Stored on the server. If the local status can't be saved, stop: continuing would push the
      // same row again in this flush (the next flush retries it).
      guard dbHelper.markSynced(id: event.id) else {
        NSLog("SupabaseService: event \(event.id) uploaded but could not be marked synced - stopping the flush")
        return .retryable
      }
      return .success
    case .rejected:
      return dbHelper.markRejected(id: event.id) ? .rejected : .retryable
    case .retryable:
      // 401/403/404 are usually temporary (expired device token, deploy in progress), but a row
      // that keeps failing with them must not stall the queue: rejected after 20 such answers.
      // Network errors and missing credentials don't count against the row.
      guard let status = response.httpStatus else { return .retryable }
      let attempts = dbHelper.incrementAttempts(id: event.id) ?? 0
      if SupabaseService.authFailureHttpCodes.contains(status),
         attempts >= LocationDbHelper.maxAuthFailureAttempts {
        NSLog("SupabaseService: event \(event.id) failed \(attempts) times (HTTP \(status)) - marking rejected")
        return dbHelper.markRejected(id: event.id) ? .rejected : .retryable
      }
      return .retryable
    }
  }

  /// Retryable answers that end a row's retries after LocationDbHelper.maxAuthFailureAttempts.
  private static let authFailureHttpCodes: Set<Int> = [401, 403, 404]

  /// Outcome of a signed RPC plus the response body (the function's return value on success).
  struct SignedResponse {
    let result: PushResult
    var body: String? = nil
    /// HTTP status when the server answered, nil for network errors and requests never sent.
    var httpStatus: Int? = nil
  }

  /// Calls a device-signed RPC (insert_location_event, start_work_session_from_device). No user
  /// token is needed: the payload is signed with the device secret and the server checks it.
  func callSignedRpc(_ function: String, payload: String) async -> SignedResponse {
    // The Keychain can be unreadable (e.g. before first unlock after a reboot). That is temporary.
    guard let deviceToken = authenticator.deviceToken else { return SignedResponse(result: .retryable) }
    let hmac = authenticator.computeHmac(payload)
    guard !hmac.isEmpty else { return SignedResponse(result: .retryable) }
    let body: [String: String] = ["p_payload": payload, "p_device_token": deviceToken, "p_hmac": hmac]
    guard let data = try? JSONSerialization.data(withJSONObject: body, options: []) else {
      return SignedResponse(result: .rejected)
    }
    return await post(function: function, body: data, label: function)
  }

  /// Posts a signed body to /rest/v1/rpc/[function] and classifies the response.
  private func post(function: String, body: Data, label: String) async -> SignedResponse {
    guard let requestURL = URL(string: config.url + "/rest/v1/rpc/" + function) else {
      NSLog("SupabaseService: invalid Supabase URL — \(label) stays queued for retry")
      return SignedResponse(result: .retryable)
    }

    var request = URLRequest(url: requestURL)
    request.httpMethod = "POST"
    request.setValue(config.key, forHTTPHeaderField: "apikey")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    request.timeoutInterval = 15

    let response: URLResponse
    let data: Data
    do {
      let result = try await session.data(for: request)
      data = result.0
      response = result.1
    } catch {
      // No connectivity, timeout, DNS failure, etc.
      NSLog("SupabaseService: network error for \(label): \(error.localizedDescription) — stays queued for retry")
      return SignedResponse(result: .retryable)
    }

    guard let httpResponse = response as? HTTPURLResponse else {
      return SignedResponse(result: .retryable)
    }

    let status = httpResponse.statusCode
    if (200..<300).contains(status) {
      return SignedResponse(result: .success, body: String(data: data, encoding: .utf8), httpStatus: status)
    }
    if SupabaseService.permanentHttpCodes.contains(status) {
      NSLog("SupabaseService: server permanently rejected \(label) (HTTP \(status))")
      return SignedResponse(result: .rejected, httpStatus: status)
    }

    NSLog("SupabaseService: server returned HTTP \(status) for \(label) - stays queued for retry")
    return SignedResponse(result: .retryable, httpStatus: status)
  }

  private enum BuildError: Error {
    case secretUnavailable
    case serializationFailed
  }

  /// Builds the canonical JSON payload and signs it with HMAC.
  private func buildRequestBody(event: LocationEventRecord, deviceToken: String) -> Result<Data, BuildError> {
    var payload: [String: Any] = [
      "id": event.id,
      "created_at": formatter.string(from: event.createdAt),
      "company_id": event.companyId,
      "worker_id": event.workerId,
      "assignment_id": event.assignmentId,
      "type": event.type,
      "latitude": event.latitude,
      "longitude": event.longitude,
    ]
    if let notes = event.notes {
      payload["notes"] = notes
    }

    guard let payloadData = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
          let payloadString = String(data: payloadData, encoding: .utf8) else {
      NSLog("SupabaseService: failed to serialize payload for event \(event.id)")
      return .failure(.serializationFailed)
    }

    let hmac = authenticator.computeHmac(payloadString)
    guard !hmac.isEmpty else {
      return .failure(.secretUnavailable)
    }

    let body: [String: String] = [
      "p_payload": payloadString,
      "p_device_token": deviceToken,
      "p_hmac": hmac,
    ]

    guard let bodyData = try? JSONSerialization.data(withJSONObject: body, options: []) else {
      return .failure(.serializationFailed)
    }

    return .success(bodyData)
  }
}
