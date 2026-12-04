import Foundation
import SQLite3

private let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

// ─── Config sent by JS in startGeofenceMonitoring() ──────────────────────────
// Same shape as Android's AutoCheckInConfig.

struct AutoCheckInSite: Codable {
  let key: String          // "project:<uuid>" or "common_location:<uuid>"
  let latitude: Double
  let longitude: Double
  let radius: Double
  let name: String?
}

struct AutoCheckInAssignment: Codable {
  let id: String
  let siteKey: String
  let assignedDate: String // yyyy-MM-dd, the worker's local day
  let sortKey: String
  let refId: String
  let refType: String
}

struct AutoCheckInConfig: Codable {
  let workerId: String
  let companyId: String
  let supabaseUrl: String
  let supabaseKey: String
  let deviceToken: String
  let deviceSecret: String
  let sites: [AutoCheckInSite]
  let assignments: [AutoCheckInAssignment]
}

/// Auto check-in settings. Separate keys from TrackingStateStore because its clear() runs at every
/// check-out, and auto check-in has to survive that. Same App Group suite, so a process relaunched
/// by a region event can read it.
final class AutoCheckInStore {
  static let shared = AutoCheckInStore()

  /// Region identifiers of auto check-in sites start with this, so the delegate can tell them apart.
  static let regionIdPrefix = "auto:"

  private enum Keys {
    static let enabled = "autoCheckIn.enabled"
    static let config = "autoCheckIn.config"
  }

  private let defaults = UserDefaults(suiteName: "group.app.koord.tracking") ?? .standard

  var isEnabled: Bool { defaults.bool(forKey: Keys.enabled) }

  var config: AutoCheckInConfig? {
    guard let data = defaults.data(forKey: Keys.config) else { return nil }
    return try? JSONDecoder().decode(AutoCheckInConfig.self, from: data)
  }

  func save(_ config: AutoCheckInConfig) {
    defaults.set(true, forKey: Keys.enabled)
    defaults.set(try? JSONEncoder().encode(config), forKey: Keys.config)
  }

  /// Switch off. Queued check-ins stay in SQLite and still upload.
  func disable() {
    defaults.set(false, forKey: Keys.enabled)
    defaults.removeObject(forKey: Keys.config)
  }
}

/// Notification texts in the app's language. JS sends them with setLocalizedStrings() because
/// native code can't use i18next. {{name}} and {{time}} are filled in here.
enum LocalizedStrings {
  private static let key = "localizedStrings.json"
  private static let defaults = UserDefaults(suiteName: "group.app.koord.tracking") ?? .standard

  private static let fallback: [String: String] = [
    "workingAt": "Working at {{name}}",
    "sessionActive": "Work session active",
    "trackingActive": "Location tracking is active.",
    "autoCheckedInTitle": "Checked in automatically",
    "autoCheckedInBody": "{{name}} at {{time}}",
    "autoCheckInFailedTitle": "Automatic check-in not confirmed",
    "autoCheckInFailedBody": "Please check in manually at {{name}}.",
    "autoCheckInChannel": "Automatic check-in",
  ]

  static func save(_ json: String) {
    defaults.set(json, forKey: key)
  }

  static func get(_ name: String, siteName: String? = nil, time: String? = nil) -> String {
    var stored: [String: Any] = [:]
    if let json = defaults.string(forKey: key),
       let data = json.data(using: .utf8),
       let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
      stored = parsed
    }
    let template = (stored[name] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? fallback[name] ?? name
    return template
      .replacingOccurrences(of: "{{name}}", with: siteName ?? "")
      .replacingOccurrences(of: "{{time}}", with: time ?? "")
      .trimmingCharacters(in: .whitespaces)
  }
}

/// A check-in started on the phone that still has to reach (or was refused by) the server.
struct PendingAutoCheckIn {
  let id: String
  let payload: String
  let assignmentId: String
  let localDate: String
}

/// Auto check-in rows in the app's shared SQLite file, next to the location events.
///  - local_work_sessions: the table the app uses, so the app shows the worker as checked in, even
///    offline. Rows are written with synced = 0.
///  - pending_auto_checkins: the upload queue. The app's session sync skips sessions still queued
///    here, so auto check-ins always reach the server through start_work_session_from_device.
/// Schemas must match src/db/database.ts and Android's AutoCheckInDb.
final class AutoCheckInDb {
  static let shared = AutoCheckInDb()

  static let statusPending: Int32 = 0
  static let statusSynced: Int32 = 1
  static let statusRejected: Int32 = 2
  static let statusAlreadyCheckedIn: Int32 = 3

  private let createSQL = """
    CREATE TABLE IF NOT EXISTS pending_auto_checkins (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      local_date TEXT NOT NULL,
      status INTEGER DEFAULT 0 NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_work_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      created_at TEXT NOT NULL,
      company_id TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT,
      total_break_minutes INTEGER DEFAULT 0 NOT NULL,
      correction_minutes INTEGER DEFAULT 0 NOT NULL,
      assigned_date TEXT,
      sort_key TEXT,
      ref_id TEXT,
      ref_type TEXT,
      synced INTEGER DEFAULT 0 NOT NULL
    );
  """

  private init() {}

  static func isoUtc(_ date: Date) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f.string(from: date)
  }

  private func withDb<T>(_ fallback: T, _ body: (OpaquePointer) -> T) -> T {
    guard let db = LocationDbHelper.shared.openDatabase() else { return fallback }
    defer { sqlite3_close(db) }
    guard sqlite3_exec(db, createSQL, nil, nil, nil) == SQLITE_OK else { return fallback }
    return body(db)
  }

  private func bind(_ text: String?, _ index: Int32, _ statement: OpaquePointer?) {
    if let text {
      sqlite3_bind_text(statement, index, text, -1, SQLITE_TRANSIENT)
    } else {
      sqlite3_bind_null(statement, index)
    }
  }

  private func run(_ db: OpaquePointer, _ sql: String, _ args: [String?]) -> Bool {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(statement) }
    for (i, arg) in args.enumerated() { bind(arg, Int32(i + 1), statement) }
    return sqlite3_step(statement) == SQLITE_DONE
  }

  private func strings(_ db: OpaquePointer, _ sql: String, _ args: [String]) -> [String] {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
    defer { sqlite3_finalize(statement) }
    for (i, arg) in args.enumerated() { bind(arg, Int32(i + 1), statement) }
    var result: [String] = []
    while sqlite3_step(statement) == SQLITE_ROW {
      if let c = sqlite3_column_text(statement, 0) { result.append(String(cString: c)) }
    }
    return result
  }

  /// Writes the local session and the upload row in one transaction.
  func insertCheckIn(sessionId: String, payload: String, companyId: String, workerId: String,
                     assignment: AutoCheckInAssignment, startTime: Date) -> Bool {
    withDb(false) { db in
      let now = AutoCheckInDb.isoUtc(Date())
      guard sqlite3_exec(db, "BEGIN TRANSACTION;", nil, nil, nil) == SQLITE_OK else { return false }
      let ok =
        run(db, """
          INSERT INTO pending_auto_checkins (id, payload, assignment_id, local_date, status, created_at)
          VALUES (?, ?, ?, ?, 0, ?);
          """, [sessionId, payload, assignment.id, assignment.assignedDate, now]) &&
        run(db, """
          INSERT INTO local_work_sessions
            (id, created_at, company_id, worker_id, assignment_id, start_time, end_time,
             total_break_minutes, correction_minutes, assigned_date, sort_key, ref_id, ref_type, synced)
          VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 0, ?, ?, ?, ?, 0);
          """, [sessionId, now, companyId, workerId, assignment.id, AutoCheckInDb.isoUtc(startTime),
                assignment.assignedDate, assignment.sortKey, assignment.refId, assignment.refType])
      sqlite3_exec(db, ok ? "COMMIT;" : "ROLLBACK;", nil, nil, nil)
      return ok
    }
  }

  /// Assignments that already had a session (manual or auto) or an auto attempt on this day.
  func assignmentIdsUsed(workerId: String, localDate: String, assignmentIds: [String]) -> Set<String> {
    guard !assignmentIds.isEmpty else { return [] }
    let placeholders = assignmentIds.map { _ in "?" }.joined(separator: ",")
    return withDb([]) { db in
      let sessions = strings(db,
        "SELECT DISTINCT assignment_id FROM local_work_sessions WHERE worker_id = ? AND assignment_id IN (\(placeholders));",
        [workerId] + assignmentIds)
      let attempts = strings(db,
        "SELECT DISTINCT assignment_id FROM pending_auto_checkins WHERE local_date = ? AND assignment_id IN (\(placeholders));",
        [localDate] + assignmentIds)
      return Set(sessions + attempts)
    }
  }

  /// True if the worker is already checked in as far as this phone knows: an open session that
  /// hasn't reached the server yet (any day), or any open session started today (manual check-ins
  /// are mirrored here by the app). Older synced open rows are ignored, they can be left over from a
  /// shift a manager ended while the app was closed.
  func hasOpenSession(workerId: String, startOfTodayUtc: String) -> Bool {
    withDb(false) { db in
      !strings(db, """
        SELECT id FROM local_work_sessions
        WHERE worker_id = ? AND (end_time IS NULL OR end_time = '')
          AND (synced = 0 OR substr(start_time, 1, 19) >= substr(?, 1, 19))
        LIMIT 1;
        """, [workerId, startOfTodayUtc]).isEmpty
    }
  }

  func pending(limit: Int = 20) -> [PendingAutoCheckIn] {
    withDb([]) { db in
      var statement: OpaquePointer?
      let sql = "SELECT id, payload, assignment_id, local_date FROM pending_auto_checkins WHERE status = 0 ORDER BY created_at ASC LIMIT ?;"
      guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(statement) }
      sqlite3_bind_int(statement, 1, Int32(limit))
      var rows: [PendingAutoCheckIn] = []
      while sqlite3_step(statement) == SQLITE_ROW {
        func col(_ i: Int32) -> String { sqlite3_column_text(statement, i).map { String(cString: $0) } ?? "" }
        rows.append(PendingAutoCheckIn(id: col(0), payload: col(1), assignmentId: col(2), localDate: col(3)))
      }
      return rows
    }
  }

  func hasPending() -> Bool { !pending(limit: 1).isEmpty }

  /// The server stored the session. If it is still open locally it is in sync now; if the app
  /// already ended it offline, leave synced = 0 so the app uploads the end time.
  func markSynced(_ id: String) {
    _ = withDb(false) { db in
      run(db, "UPDATE pending_auto_checkins SET status = 1 WHERE id = ?;", [id]) &&
        run(db, "UPDATE local_work_sessions SET synced = 1 WHERE id = ? AND (end_time IS NULL OR end_time = '');", [id])
    }
  }

  /// The server refused the check-in. Remove the local session so the app doesn't upload it either.
  func markRejected(_ id: String) {
    _ = withDb(false) { db in
      run(db, "UPDATE pending_auto_checkins SET status = 2 WHERE id = ?;", [id]) &&
        run(db, "DELETE FROM local_work_sessions WHERE id = ?;", [id])
    }
  }

  /// The worker was already checked in (button, manager, another phone). Drop our copy.
  func markAlreadyCheckedIn(_ id: String) {
    _ = withDb(false) { db in
      run(db, "UPDATE pending_auto_checkins SET status = 3 WHERE id = ?;", [id]) &&
        run(db, "DELETE FROM local_work_sessions WHERE id = ?;", [id])
    }
  }
}

/// Tells the app (if it is running) that the auto check-in state changed, so an open screen shows
/// "checked in" right away. BackgroundLocationModule connects this to its "onAutoCheckIn" event.
enum AutoCheckInEvents {
  static var listener: ((_ sessionId: String, _ status: String) -> Void)?

  static func emit(_ sessionId: String, _ status: String) {
    DispatchQueue.main.async { listener?(sessionId, status) }
  }
}
