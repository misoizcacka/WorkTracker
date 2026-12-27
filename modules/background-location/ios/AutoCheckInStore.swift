import Foundation
import SQLite3

//  Config sent by JS in startGeofenceMonitoring() 
// Same shape as Android's AutoCheckInConfig. See AUTO_CHECKIN.md.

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
  /// Only transported from JS. Stored in the Keychain; the saved config keeps "" here.
  var deviceToken: String
  var deviceSecret: String
  let sites: [AutoCheckInSite]
  let assignments: [AutoCheckInAssignment]
  /// The phone's local date when JS built the config (yyyy-MM-dd).
  let today: String
  /// Sites that already had a session on `today`. Only valid while `today` is the current date.
  let sitesWithSessionToday: [String]

  private enum CodingKeys: String, CodingKey {
    case workerId, companyId, supabaseUrl, supabaseKey, deviceToken, deviceSecret
    case sites, assignments, today, sitesWithSessionToday
  }

  // Lenient: configs stored by an older build have no today / sitesWithSessionToday.
  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    workerId = try c.decode(String.self, forKey: .workerId)
    companyId = try c.decode(String.self, forKey: .companyId)
    supabaseUrl = try c.decode(String.self, forKey: .supabaseUrl)
    supabaseKey = try c.decode(String.self, forKey: .supabaseKey)
    deviceToken = try c.decodeIfPresent(String.self, forKey: .deviceToken) ?? ""
    deviceSecret = try c.decodeIfPresent(String.self, forKey: .deviceSecret) ?? ""
    sites = try c.decode([AutoCheckInSite].self, forKey: .sites)
    assignments = try c.decode([AutoCheckInAssignment].self, forKey: .assignments)
    today = try c.decodeIfPresent(String.self, forKey: .today) ?? ""
    sitesWithSessionToday = try c.decodeIfPresent([String].self, forKey: .sitesWithSessionToday) ?? []
  }

  /// Copy without the device credentials, for storing in UserDefaults.
  func withoutCredentials() -> AutoCheckInConfig {
    var copy = self
    copy.deviceToken = ""
    copy.deviceSecret = ""
    return copy
  }
}

/// Auto check-in settings. Separate keys from TrackingStateStore because its clear() runs at every
/// check-out, and auto check-in has to survive that. Same App Group suite, so a process relaunched
/// by a region event can read it. The device credentials are never stored here (UserDefaults goes
/// into backups); DeviceAuthenticator keeps them in the Keychain.
final class AutoCheckInStore {
  static let shared = AutoCheckInStore()

  /// Region identifiers of auto check-in sites start with this, so the delegate can tell them apart.
  static let regionIdPrefix = "auto:"

  private enum Keys {
    static let enabled = "autoCheckIn.enabled"
    static let config = "autoCheckIn.config"
    static let disabledReason = "autoCheckIn.disabledReason"
  }

  private let defaults = UserDefaults(suiteName: "group.app.koord.tracking") ?? .standard

  var isEnabled: Bool { defaults.bool(forKey: Keys.enabled) }

  /// Why native code switched auto check-in off ("location" or "notifications"), nil if it didn't.
  /// Kept until the app clears it; disable() leaves it alone.
  var disabledReason: String? {
    get { defaults.string(forKey: Keys.disabledReason) }
    set { defaults.set(newValue, forKey: Keys.disabledReason) }
  }

  func clearDisabledReason() {
    defaults.removeObject(forKey: Keys.disabledReason)
  }

  var config: AutoCheckInConfig? {
    guard let data = defaults.data(forKey: Keys.config),
          let stored = try? JSONDecoder().decode(AutoCheckInConfig.self, from: data) else { return nil }
    if !stored.deviceToken.isEmpty || !stored.deviceSecret.isEmpty {
      // Saved by an older build with the credentials inside. Move them to the Keychain if it has
      // none, then rewrite the config without them.
      let authenticator = DeviceAuthenticator()
      if authenticator.deviceToken == nil, !stored.deviceToken.isEmpty, !stored.deviceSecret.isEmpty {
        authenticator.storeCredentials(token: stored.deviceToken, secret: stored.deviceSecret)
      }
      let stripped = stored.withoutCredentials()
      defaults.set(try? JSONEncoder().encode(stripped), forKey: Keys.config)
      return stripped
    }
    return stored
  }

  /// Saves the config without the credentials (store those with DeviceAuthenticator first).
  /// `enable: false` only saves the config and leaves the enabled flag as it is.
  func save(_ config: AutoCheckInConfig, enable: Bool = true) {
    if enable {
      defaults.set(true, forKey: Keys.enabled)
    }
    defaults.set(try? JSONEncoder().encode(config.withoutCredentials()), forKey: Keys.config)
  }

  /// Switch off. Queued check-ins stay in SQLite and still upload.
  /// Switch off. The config (already without credentials) stays, so check-ins still queued can
  /// upload; everything that acts on it checks isEnabled first.
  func disable() {
    defaults.set(false, forKey: Keys.enabled)
  }

  /// Removes the stored sites and schedule, but only while auto check-in is off.
  func clearConfigIfDisabled() {
    guard !isEnabled else { return }
    defaults.removeObject(forKey: Keys.config)
  }

  /// Sign-out: forgets the enabled flag, the config and the disabled reason.
  func clearAll() {
    [Keys.enabled, Keys.config, Keys.disabledReason].forEach(defaults.removeObject(forKey:))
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
    // Android only (foreground notification while confirming); kept so both platforms share keys.
    "autoCheckInVerifying": "Confirming your arrival at {{name}}",
    "autoCheckInOpenSessionTitle": "You're still checked in",
    "autoCheckInOpenSessionBody": "Your session from an earlier day is still open. Check out in the app first.",
    "autoCheckInDisabledTitle": "Automatic check-in turned off",
    "autoCheckInDisabledBody": "Koordinate no longer has the permissions it needs (location all the time and notifications). Turn it back on in your account.",
    "autoCheckedOutTitle": "Checked out automatically",
    "autoCheckedOutBody": "{{name}} at {{time}}",
    "autoCheckOutFailedTitle": "Automatic check-out failed",
    "autoCheckOutFailedBody": "Please check out in the app at {{name}}.",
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

/// A check-in started on the phone that still has to reach the server (status 0).
struct PendingAutoCheckIn {
  let id: String
  let payload: String
  let assignmentId: String
  let siteKey: String
  let localDate: String
  /// Native tracking for it was already stopped (the worker checked out).
  let ended: Bool
}

/// Values of a new auto_checkins row.
struct NewAutoCheckIn {
  let id: String
  let payload: String
  let workerId: String
  let companyId: String
  let assignment: AutoCheckInAssignment
  let localDate: String
  let startTime: String
}

/// An automatic check-out that still has to reach the server (status 0).
struct PendingAutoCheckOut {
  let sessionId: String
  let payload: String
  let assignmentId: String
}

/// Values of a new auto_checkouts row.
struct NewAutoCheckOut {
  let sessionId: String
  let payload: String
  let workerId: String
  let assignmentId: String
  let endTime: String
}

/// Auto check-in tables in the native-only SQLite file (LocationDbHelper.openDatabase()).
///  - auto_checkins: one row per automatic check-in, never deleted. The app reads changed rows with
///    getAutoCheckIns() and mirrors them into its own database. Schema: AUTO_CHECKIN.md.
///  - used_sites: sites that had a session started on this phone on a given day (manual or auto),
///    so a check-out on site doesn't lead to a new automatic check-in there the same day.
///  - auto_checkouts: one row per automatic check-out (keyed by session id), never deleted. The app
///    reads changed rows with getAutoCheckOuts(). Schema: AUTO_CHECKIN.md, "Automatic check-out".
final class AutoCheckInDb {
  static let shared = AutoCheckInDb()

  static let statusQueued: Int32 = 0
  static let statusOnServer: Int32 = 1
  static let statusRefused: Int32 = 2
  static let statusAlreadyCheckedIn: Int32 = 3
  static let statusOpenSessionEarlier: Int32 = 4
  static let statusCancelled: Int32 = 5

  // auto_checkouts statuses
  static let checkOutQueued: Int32 = 0
  static let checkOutEnded: Int32 = 1
  static let checkOutRefused: Int32 = 2
  static let checkOutAlreadyEnded: Int32 = 3

  private let createSQL = """
    CREATE TABLE IF NOT EXISTS auto_checkins (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      company_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      site_key TEXT NOT NULL,
      local_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      assigned_date TEXT NOT NULL,
      sort_key TEXT NOT NULL,
      ref_id TEXT NOT NULL,
      ref_type TEXT NOT NULL,
      status INTEGER NOT NULL DEFAULT 0,
      ended INTEGER NOT NULL DEFAULT 0,
      app_seen_status INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS used_sites (
      site_key TEXT NOT NULL,
      local_date TEXT NOT NULL,
      PRIMARY KEY (site_key, local_date)
    );
    CREATE TABLE IF NOT EXISTS auto_checkouts (
      session_id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status INTEGER NOT NULL DEFAULT 0,
      app_seen_status INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  """

  private init() {}

  /// ISO8601DateFormatter is thread-safe; one shared instance instead of one per call.
  private static let isoFormatter: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f
  }()

  static func isoUtc(_ date: Date) -> String {
    isoFormatter.string(from: date)
  }

  /// The phone's local date, yyyy-MM-dd.
  static func localDate(_ date: Date = Date()) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.timeZone = .current
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: date)
  }

  //  SQLite helpers 

  private func withDb<T>(_ fallback: T, _ body: (OpaquePointer) -> T) -> T {
    guard let db = LocationDbHelper.shared.openDatabase() else { return fallback }
    defer { sqlite3_close(db) }
    guard sqlite3_exec(db, createSQL, nil, nil, nil) == SQLITE_OK else { return fallback }
    return body(db)
  }

  /// Binds String, Int, Int32, Double or nil (NULL).
  private func bind(_ value: Any?, _ index: Int32, _ statement: OpaquePointer?) {
    guard let value = value else {
      sqlite3_bind_null(statement, index)
      return
    }
    switch value {
    case let text as String:
      sqlite3_bind_text(statement, index, text, -1, SQLITE_TRANSIENT)
    case let number as Int32:
      sqlite3_bind_int(statement, index, number)
    case let number as Int:
      sqlite3_bind_int64(statement, index, Int64(number))
    case let number as Double:
      sqlite3_bind_double(statement, index, number)
    default:
      sqlite3_bind_null(statement, index)
    }
  }

  /// Runs one statement. Returns the number of changed rows, or -1 on error.
  @discardableResult
  private func execute(_ db: OpaquePointer, _ sql: String, _ args: [Any?]) -> Int32 {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else {
      NSLog("AutoCheckInDb: prepare failed: \(String(cString: sqlite3_errmsg(db)))")
      return -1
    }
    defer { sqlite3_finalize(statement) }
    for (i, arg) in args.enumerated() { bind(arg, Int32(i + 1), statement) }
    guard sqlite3_step(statement) == SQLITE_DONE else {
      NSLog("AutoCheckInDb: step failed: \(String(cString: sqlite3_errmsg(db)))")
      return -1
    }
    return sqlite3_changes(db)
  }

  private func exists(_ db: OpaquePointer, _ sql: String, _ args: [Any?]) -> Bool {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(statement) }
    for (i, arg) in args.enumerated() { bind(arg, Int32(i + 1), statement) }
    return sqlite3_step(statement) == SQLITE_ROW
  }

  private static func text(_ statement: OpaquePointer?, _ column: Int32) -> String {
    sqlite3_column_text(statement, column).map { String(cString: $0) } ?? ""
  }

  //  Queries 

  /// Deletes auto check-ins and check-outs that are finished (no longer queued), already
  /// imported by the app, and created before `before`. Also drops used_sites of earlier days.
  /// Returns the number of deleted rows, or -1 on error.
  @discardableResult
  func deleteFinished(before: Date) -> Int {
    withDb(-1) { db in
      let cutoff = AutoCheckInDb.isoUtc(before)
      let a = execute(db, "DELETE FROM auto_checkins WHERE status <> ? AND app_seen_status IS NOT NULL AND created_at < ?;", [AutoCheckInDb.statusQueued, cutoff])
      let b = execute(db, "DELETE FROM auto_checkouts WHERE status <> ? AND app_seen_status IS NOT NULL AND created_at < ?;", [AutoCheckInDb.checkOutQueued, cutoff])
      let c = execute(db, "DELETE FROM used_sites WHERE local_date < ?;", [AutoCheckInDb.localDate(min(before, Date()))])
      if a < 0 || b < 0 || c < 0 { return -1 }
      return Int(a + b + c)
    }
  }

  func insert(_ row: NewAutoCheckIn) -> Bool {
    withDb(false) { db in
      let now = AutoCheckInDb.isoUtc(Date())
      return execute(db, """
        INSERT INTO auto_checkins
          (id, payload, worker_id, company_id, assignment_id, site_key, local_date, start_time,
           assigned_date, sort_key, ref_id, ref_type, status, ended, app_seen_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?);
        """, [row.id, row.payload, row.workerId, row.companyId, row.assignment.id, row.assignment.siteKey,
              row.localDate, row.startTime, row.assignment.assignedDate, row.assignment.sortKey,
              row.assignment.refId, row.assignment.refType, now, now]) > 0
    }
  }

  /// An automatic check-in today that is queued or on the server and whose tracking hasn't ended.
  func hasActiveCheckIn(localDate: String) -> Bool {
    withDb(false) { db in
      exists(db, """
        SELECT 1 FROM auto_checkins
        WHERE local_date = ? AND status IN (0, 1) AND ended = 0
        LIMIT 1;
        """, [localDate])
    }
  }

  /// The site already had an automatic check-in (any status) or a tracked session on this day.
  func isSiteUsed(siteKey: String, localDate: String) -> Bool {
    withDb(false) { db in
      exists(db, "SELECT 1 FROM auto_checkins WHERE site_key = ? AND local_date = ? LIMIT 1;", [siteKey, localDate]) ||
        exists(db, "SELECT 1 FROM used_sites WHERE site_key = ? AND local_date = ? LIMIT 1;", [siteKey, localDate])
    }
  }

  func recordUsedSite(siteKey: String, localDate: String) {
    _ = withDb(false) { db in
      execute(db, "INSERT OR IGNORE INTO used_sites (site_key, local_date) VALUES (?, ?);", [siteKey, localDate]) >= 0
    }
  }

  /// Queued rows (status 0), oldest first.
  func pending(limit: Int = 20) -> [PendingAutoCheckIn] {
    withDb([]) { db in
      var statement: OpaquePointer?
      let sql = """
        SELECT id, payload, assignment_id, site_key, local_date, ended FROM auto_checkins
        WHERE status = 0 ORDER BY created_at ASC LIMIT ?;
        """
      guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(statement) }
      sqlite3_bind_int(statement, 1, Int32(limit))
      var rows: [PendingAutoCheckIn] = []
      while sqlite3_step(statement) == SQLITE_ROW {
        rows.append(PendingAutoCheckIn(
          id: AutoCheckInDb.text(statement, 0),
          payload: AutoCheckInDb.text(statement, 1),
          assignmentId: AutoCheckInDb.text(statement, 2),
          siteKey: AutoCheckInDb.text(statement, 3),
          localDate: AutoCheckInDb.text(statement, 4),
          ended: sqlite3_column_int(statement, 5) != 0
        ))
      }
      return rows
    }
  }

  func hasPending() -> Bool { !pending(limit: 1).isEmpty }

  /// Queued auto check-ins plus queued auto check-outs (status 0), nil if the DB can't be read.
  func queuedCount() -> Int? {
    withDb(nil) { db -> Int? in
      var total = 0
      for sql in ["SELECT COUNT(*) FROM auto_checkins WHERE status = 0;",
                  "SELECT COUNT(*) FROM auto_checkouts WHERE status = 0;"] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return nil }
        defer { sqlite3_finalize(statement) }
        guard sqlite3_step(statement) == SQLITE_ROW else { return nil }
        total += Int(sqlite3_column_int(statement, 0))
      }
      return total
    }
  }

  /// Sign-out: deletes every auto check-in, auto check-out and used site. Returns false on error.
  @discardableResult
  func deleteAll() -> Bool {
    withDb(false) { db in
      let a = execute(db, "DELETE FROM auto_checkins;", [])
      let b = execute(db, "DELETE FROM auto_checkouts;", [])
      let c = execute(db, "DELETE FROM used_sites;", [])
      sqlite3_exec(db, "PRAGMA wal_checkpoint(TRUNCATE);", nil, nil, nil)
      return a >= 0 && b >= 0 && c >= 0
    }
  }

  /// Moves a row from status 0 to `status`. Returns true if the row changed.
  @discardableResult
  func updateQueued(_ id: String, to status: Int32) -> Bool {
    withDb(false) { db in
      execute(db, "UPDATE auto_checkins SET status = ?, updated_at = ? WHERE id = ? AND status = 0;",
              [status, AutoCheckInDb.isoUtc(Date()), id]) > 0
    }
  }

  /// Native tracking for this session stopped.
  func markEnded(_ id: String) {
    _ = withDb(false) { db in
      execute(db, "UPDATE auto_checkins SET ended = 1, updated_at = ? WHERE id = ? AND ended = 0;",
              [AutoCheckInDb.isoUtc(Date()), id]) >= 0
    }
  }

  /// Rows whose current status the app hasn't acknowledged yet (getAutoCheckIns()).
  func unseen() -> [[String: Any]] {
    withDb([]) { db in
      var statement: OpaquePointer?
      let sql = """
        SELECT id, status, worker_id, company_id, assignment_id, site_key, local_date, start_time,
               assigned_date, sort_key, ref_id, ref_type, ended
        FROM auto_checkins
        WHERE app_seen_status IS NULL OR app_seen_status != status
        ORDER BY created_at ASC;
        """
      guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(statement) }
      var rows: [[String: Any]] = []
      while sqlite3_step(statement) == SQLITE_ROW {
        let row: [String: Any] = [
          "id": AutoCheckInDb.text(statement, 0),
          "status": Int(sqlite3_column_int(statement, 1)),
          "workerId": AutoCheckInDb.text(statement, 2),
          "companyId": AutoCheckInDb.text(statement, 3),
          "assignmentId": AutoCheckInDb.text(statement, 4),
          "siteKey": AutoCheckInDb.text(statement, 5),
          "localDate": AutoCheckInDb.text(statement, 6),
          "startTime": AutoCheckInDb.text(statement, 7),
          "assignedDate": AutoCheckInDb.text(statement, 8),
          "sortKey": AutoCheckInDb.text(statement, 9),
          "refId": AutoCheckInDb.text(statement, 10),
          "refType": AutoCheckInDb.text(statement, 11),
          "ended": Int(sqlite3_column_int(statement, 12)),
        ]
        rows.append(row)
      }
      return rows
    }
  }

  /// ackAutoCheckIns(): `[{ "id": "...", "status": 1 }]`. Sets app_seen_status where the status
  /// still matches, so a status that changed meanwhile is reported again.
  func ack(json: String) {
    guard let data = json.data(using: .utf8),
          let items = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
      NSLog("AutoCheckInDb: ackAutoCheckIns got invalid JSON")
      return
    }
    let acks: [(id: String, status: Int)] = items.compactMap { item in
      guard let id = item["id"] as? String, let status = (item["status"] as? NSNumber)?.intValue else { return nil }
      return (id: id, status: status)
    }
    guard !acks.isEmpty else { return }
    _ = withDb(false) { db in
      guard sqlite3_exec(db, "BEGIN IMMEDIATE;", nil, nil, nil) == SQLITE_OK else { return false }
      var ok = true
      for item in acks {
        if execute(db, "UPDATE auto_checkins SET app_seen_status = ? WHERE id = ? AND status = ?;",
                   [item.status, item.id, item.status]) < 0 {
          ok = false
          break
        }
      }
      sqlite3_exec(db, ok ? "COMMIT;" : "ROLLBACK;", nil, nil, nil)
      return ok
    }
  }

  //  Automatic check-outs 

  /// Inserts a queued check-out. Returns false if the session already has one (a second
  /// confirmation for the same session is ignored) or on error.
  func insertCheckOut(_ row: NewAutoCheckOut) -> Bool {
    withDb(false) { db in
      let now = AutoCheckInDb.isoUtc(Date())
      return execute(db, """
        INSERT OR IGNORE INTO auto_checkouts
          (session_id, payload, worker_id, assignment_id, end_time, status, app_seen_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?);
        """, [row.sessionId, row.payload, row.workerId, row.assignmentId, row.endTime, now, now]) > 0
    }
  }

  /// Queued check-outs (status 0), oldest first.
  func pendingCheckOuts(limit: Int = 20) -> [PendingAutoCheckOut] {
    withDb([]) { db in
      var statement: OpaquePointer?
      let sql = """
        SELECT session_id, payload, assignment_id FROM auto_checkouts
        WHERE status = 0 ORDER BY created_at ASC LIMIT ?;
        """
      guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(statement) }
      sqlite3_bind_int(statement, 1, Int32(limit))
      var rows: [PendingAutoCheckOut] = []
      while sqlite3_step(statement) == SQLITE_ROW {
        rows.append(PendingAutoCheckOut(
          sessionId: AutoCheckInDb.text(statement, 0),
          payload: AutoCheckInDb.text(statement, 1),
          assignmentId: AutoCheckInDb.text(statement, 2)
        ))
      }
      return rows
    }
  }

  func hasPendingCheckOuts() -> Bool { !pendingCheckOuts(limit: 1).isEmpty }

  /// The session already has an automatic check-out row (any status).
  func hasCheckOut(sessionId: String) -> Bool {
    withDb(false) { db in
      exists(db, "SELECT 1 FROM auto_checkouts WHERE session_id = ? LIMIT 1;", [sessionId])
    }
  }

  /// Moves a check-out from status 0 to `status`. Returns true if the row changed.
  @discardableResult
  func updateQueuedCheckOut(_ sessionId: String, to status: Int32) -> Bool {
    withDb(false) { db in
      execute(db, "UPDATE auto_checkouts SET status = ?, updated_at = ? WHERE session_id = ? AND status = 0;",
              [status, AutoCheckInDb.isoUtc(Date()), sessionId]) > 0
    }
  }

  /// Check-outs whose current status the app hasn't acknowledged yet (getAutoCheckOuts()).
  func unseenCheckOuts() -> [[String: Any]] {
    withDb([]) { db in
      var statement: OpaquePointer?
      let sql = """
        SELECT session_id, status, worker_id, assignment_id, end_time
        FROM auto_checkouts
        WHERE app_seen_status IS NULL OR app_seen_status != status
        ORDER BY created_at ASC;
        """
      guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
      defer { sqlite3_finalize(statement) }
      var rows: [[String: Any]] = []
      while sqlite3_step(statement) == SQLITE_ROW {
        let row: [String: Any] = [
          "sessionId": AutoCheckInDb.text(statement, 0),
          "status": Int(sqlite3_column_int(statement, 1)),
          "workerId": AutoCheckInDb.text(statement, 2),
          "assignmentId": AutoCheckInDb.text(statement, 3),
          "endTime": AutoCheckInDb.text(statement, 4),
        ]
        rows.append(row)
      }
      return rows
    }
  }

  /// ackAutoCheckOuts(): `[{ "sessionId": "...", "status": 1 }]`. Sets app_seen_status where the
  /// status still matches, so a status that changed meanwhile is reported again.
  func ackCheckOuts(json: String) {
    guard let data = json.data(using: .utf8),
          let items = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
      NSLog("AutoCheckInDb: ackAutoCheckOuts got invalid JSON")
      return
    }
    let acks: [(sessionId: String, status: Int)] = items.compactMap { item in
      guard let sessionId = item["sessionId"] as? String,
            let status = (item["status"] as? NSNumber)?.intValue else { return nil }
      return (sessionId: sessionId, status: status)
    }
    guard !acks.isEmpty else { return }
    _ = withDb(false) { db in
      guard sqlite3_exec(db, "BEGIN IMMEDIATE;", nil, nil, nil) == SQLITE_OK else { return false }
      var ok = true
      for item in acks {
        if execute(db, "UPDATE auto_checkouts SET app_seen_status = ? WHERE session_id = ? AND status = ?;",
                   [item.status, item.sessionId, item.status]) < 0 {
          ok = false
          break
        }
      }
      sqlite3_exec(db, ok ? "COMMIT;" : "ROLLBACK;", nil, nil, nil)
      return ok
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
