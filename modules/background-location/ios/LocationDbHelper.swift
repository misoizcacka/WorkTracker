import Foundation
import SQLite3

/// SQLite's SQLITE_TRANSIENT (copy the bound text). Not imported from C; shared by the module's DB code.
let SQLITE_TRANSIENT = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

final class LocationDbHelper {
  static let shared = LocationDbHelper()

  private let tableName = "local_location_events"
  private let transitionEventTypes = Set(["enter_geofence", "exit_geofence"])

  /// After this many failed uploads that the server answered with 401/403/404, a row is marked
  /// rejected so it can't stall the queue forever.
  static let maxAuthFailureAttempts = 20

  /// ISO8601DateFormatter is thread-safe; one shared instance instead of one per call.
  private static let isoFormatter: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    return formatter
  }()

  /// Path of the native-only database file, see databaseURL().
  private let databasePath: String

  private init() {
    databasePath = LocationDbHelper.databaseURL().path
  }

  // Database path
  // Native code has its own file: Library/Application Support/BackgroundLocation/native.db.
  // expo-sqlite bundles its own SQLite library, and two SQLite libraries must never open the same
  // file in one process (one closing its connection drops the other's locks, which can corrupt
  // the file). So never the App Group container and never Documents/SQLite (expo-sqlite's file).
  // Rows left in the old shared file are uploaded by the app's own sync.
  private static func databaseURL() -> URL {
    let fileManager = FileManager.default
    let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    var directory = base.appendingPathComponent("BackgroundLocation", isDirectory: true)
    do {
      try fileManager.createDirectory(at: directory, withIntermediateDirectories: true, attributes: nil)
    } catch {
      NSLog("LocationDbHelper: could not create \(directory.path): \(error.localizedDescription)")
    }
    // A queue of uploads and device-local state: keep it out of iCloud backups.
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? directory.setResourceValues(values)
    return directory.appendingPathComponent("native.db")
  }

  // Public API

  @discardableResult
  func insertLocationEvent(_ event: LocationEventRecord) -> Bool {
    guard let db = openDatabase() else { return false }
    defer { sqlite3_close(db) }

    guard prepareDatabase(db) else { return false }

    // The duplicate check and the insert run in one write transaction.
    guard sqlite3_exec(db, "BEGIN IMMEDIATE;", nil, nil, nil) == SQLITE_OK else { return false }
    let inserted = insert(event, into: db)
    sqlite3_exec(db, inserted ? "COMMIT;" : "ROLLBACK;", nil, nil, nil)
    return inserted
  }

  private func insert(_ event: LocationEventRecord, into db: OpaquePointer) -> Bool {
    let sessionId = (event.sessionId?.isEmpty == false) ? event.sessionId : nil
    if shouldSkipTransitionInsert(db: db, assignmentId: event.assignmentId, type: event.type, sessionId: sessionId) {
      NSLog("LocationDbHelper: skipping duplicate transition \(event.type) for assignment \(event.assignmentId)")
      return false
    }

    let sql = """
      INSERT OR IGNORE INTO \(tableName)
      (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced, session_id, attempts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0);
    """

    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(statement) }

    bind(text: event.id, to: 1, in: statement)
    bind(text: isoString(from: event.createdAt), to: 2, in: statement)
    bind(text: event.companyId, to: 3, in: statement)
    bind(text: event.type, to: 4, in: statement)
    bind(text: event.assignmentId, to: 5, in: statement)
    bind(text: event.workerId, to: 6, in: statement)
    sqlite3_bind_double(statement, 7, event.latitude)
    sqlite3_bind_double(statement, 8, event.longitude)
    bind(text: event.notes, to: 9, in: statement)
    bind(text: sessionId, to: 10, in: statement)

    return sqlite3_step(statement) == SQLITE_DONE && sqlite3_changes(db) > 0
  }

  /// Row is stored on the server.
  static let syncStatusSynced: Int32 = 1
  /// The server permanently rejected the row (bad payload, HMAC mismatch, too old).
  /// Kept on the device for diagnosis and recovery, but never retried so it can't block the queue.
  static let syncStatusRejected: Int32 = 2

  /// Returns false if the row could not be updated.
  @discardableResult
  func markSynced(id: String) -> Bool {
    setSyncStatus(id: id, status: LocationDbHelper.syncStatusSynced)
  }

  /// Returns false if the row could not be updated.
  @discardableResult
  func markRejected(id: String) -> Bool {
    setSyncStatus(id: id, status: LocationDbHelper.syncStatusRejected)
  }

  /// Counts one more failed upload of a queued row. Returns the new number of attempts, or nil on error.
  @discardableResult
  func incrementAttempts(id: String) -> Int? {
    guard let db = openDatabase() else { return nil }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return nil }

    var statement: OpaquePointer?
    let update = "UPDATE \(tableName) SET attempts = attempts + 1 WHERE id = ?;"
    guard sqlite3_prepare_v2(db, update, -1, &statement, nil) == SQLITE_OK else { return nil }
    bind(text: id, to: 1, in: statement)
    let updated = sqlite3_step(statement) == SQLITE_DONE && sqlite3_changes(db) > 0
    sqlite3_finalize(statement)
    guard updated else { return nil }

    var select: OpaquePointer?
    guard sqlite3_prepare_v2(db, "SELECT attempts FROM \(tableName) WHERE id = ?;", -1, &select, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(select) }
    bind(text: id, to: 1, in: select)
    guard sqlite3_step(select) == SQLITE_ROW else { return nil }
    return Int(sqlite3_column_int(select, 0))
  }

  /// Deletes events that already reached the server (synced or rejected) and are older than
  /// `before`. Unsent events are always kept. Returns the number of deleted rows, or -1 on error.
  @discardableResult
  func deleteSentEvents(before: Date) -> Int {
    guard let db = openDatabase() else { return -1 }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return -1 }

    let sql = "DELETE FROM \(tableName) WHERE synced <> 0 AND timestamp < ?;"
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return -1 }
    defer { sqlite3_finalize(statement) }
    bind(text: isoString(from: before), to: 1, in: statement)
    guard sqlite3_step(statement) == SQLITE_DONE else { return -1 }
    return Int(sqlite3_changes(db))
  }

  /// Sign-out: deletes every location event, sent or not. Returns false on error.
  @discardableResult
  func deleteAllEvents() -> Bool {
    guard let db = openDatabase() else { return false }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return false }
    let deleted = sqlite3_exec(db, "DELETE FROM \(tableName);", nil, nil, nil) == SQLITE_OK
    // Also drop the deleted pages from the write-ahead log.
    sqlite3_exec(db, "PRAGMA wal_checkpoint(TRUNCATE);", nil, nil, nil)
    return deleted
  }

  private func setSyncStatus(id: String, status: Int32) -> Bool {
    guard let db = openDatabase() else { return false }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return false }
    return setSyncStatus(db: db, id: id, status: status)
  }

  private func setSyncStatus(db: OpaquePointer?, id: String, status: Int32) -> Bool {
    let sql = "UPDATE \(tableName) SET synced = ? WHERE id = ?;"
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(statement) }
    sqlite3_bind_int(statement, 1, status)
    bind(text: id, to: 2, in: statement)
    return sqlite3_step(statement) == SQLITE_DONE && sqlite3_changes(db) > 0
  }

  func unsyncedEvents(limit: Int = 25) -> [LocationEventRecord] {
    guard let db = openDatabase() else { return [] }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return [] }

    let sql = """
      SELECT id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, session_id
      FROM \(tableName)
      WHERE synced = 0
      ORDER BY timestamp ASC
      LIMIT ?;
    """
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return [] }
    defer { sqlite3_finalize(statement) }
    sqlite3_bind_int(statement, 1, Int32(limit))

    var events: [LocationEventRecord] = []
    // Rows that can never be uploaded (missing values, unreadable timestamp). Marked rejected below,
    // otherwise they would be read again on every flush.
    var unusableIds: [String] = []
    while sqlite3_step(statement) == SQLITE_ROW {
      guard let idC = sqlite3_column_text(statement, 0) else { continue }
      let id = String(cString: idC)
      guard let timestampC = sqlite3_column_text(statement, 1),
            let companyIdC = sqlite3_column_text(statement, 2),
            let typeC = sqlite3_column_text(statement, 3),
            let assignmentIdC = sqlite3_column_text(statement, 4),
            let workerIdC = sqlite3_column_text(statement, 5),
            let createdAt = date(from: String(cString: timestampC)) else {
        unusableIds.append(id)
        continue
      }

      let notes: String?
      if let notesC = sqlite3_column_text(statement, 8) {
        notes = String(cString: notesC)
      } else {
        notes = nil
      }
      let sessionId = sqlite3_column_text(statement, 9).map { String(cString: $0) }

      events.append(LocationEventRecord(
        id: id,
        createdAt: createdAt,
        companyId: String(cString: companyIdC),
        workerId: String(cString: workerIdC),
        assignmentId: String(cString: assignmentIdC),
        type: String(cString: typeC),
        latitude: sqlite3_column_double(statement, 6),
        longitude: sqlite3_column_double(statement, 7),
        notes: notes,
        sessionId: sessionId
      ))
    }
    sqlite3_reset(statement)

    for id in unusableIds {
      NSLog("LocationDbHelper: event \(id) has unusable values - marking rejected")
      _ = setSyncStatus(db: db, id: id, status: LocationDbHelper.syncStatusRejected)
    }

    return events
  }

  /// Sync status of one event (0 = queued, syncStatusSynced, syncStatusRejected), nil if the row
  /// doesn't exist (e.g. deleted at sign-out) or the DB can't be read.
  func syncStatus(id: String) -> Int32? {
    guard let db = openDatabase() else { return nil }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return nil }

    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, "SELECT synced FROM \(tableName) WHERE id = ?;", -1, &statement, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(statement) }
    bind(text: id, to: 1, in: statement)
    guard sqlite3_step(statement) == SQLITE_ROW else { return nil }
    return sqlite3_column_int(statement, 0)
  }

  /// Returns the total count of unsynced events. Used by getDiagnostics().
  func unsyncedEventCount() -> Int {
    unsyncedEventCountOrNil() ?? 0
  }

  /// Number of events not yet accepted or rejected by the server, nil if the DB can't be read.
  func unsyncedEventCountOrNil() -> Int? {
    guard let db = openDatabase() else { return nil }
    defer { sqlite3_close(db) }
    guard prepareDatabase(db) else { return nil }

    let sql = "SELECT COUNT(*) FROM \(tableName) WHERE synced = 0;"
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(statement) }
    guard sqlite3_step(statement) == SQLITE_ROW else { return nil }
    return Int(sqlite3_column_int(statement, 0))
  }

  // Private helpers

  /// Opens the native-only SQLite file. Also used by AutoCheckInDb for its tables.
  /// The caller closes it with sqlite3_close.
  func openDatabase() -> OpaquePointer? {
    var db: OpaquePointer?
    guard sqlite3_open(databasePath, &db) == SQLITE_OK, let opened = db else {
      if db != nil { sqlite3_close(db) }
      NSLog("LocationDbHelper: failed to open database at \(databasePath)")
      return nil
    }
    // Several connections (location Tasks, auto check-in, module calls) can write at once:
    // wait for a lock instead of failing with SQLITE_BUSY.
    sqlite3_busy_timeout(opened, 5000)
    sqlite3_exec(opened, "PRAGMA journal_mode=WAL;", nil, nil, nil)
    return opened
  }

  private func prepareDatabase(_ db: OpaquePointer?) -> Bool {
    let createSQL = createTableSQL()
    guard sqlite3_exec(db, createSQL, nil, nil, nil) == SQLITE_OK else { return false }
    guard ensureCompanyIdIsRequired(db) else { return false }
    return ensureColumns(db)
  }

  /// Names of the table's columns, nil on error.
  private func columnNames(_ db: OpaquePointer?) -> [String: Bool]? {
    let pragmaSQL = "PRAGMA table_info(\(tableName));"
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, pragmaSQL, -1, &statement, nil) == SQLITE_OK else { return nil }
    defer { sqlite3_finalize(statement) }
    // Column name -> NOT NULL flag.
    var columns: [String: Bool] = [:]
    while sqlite3_step(statement) == SQLITE_ROW {
      if let nameC = sqlite3_column_text(statement, 1) {
        columns[String(cString: nameC)] = sqlite3_column_int(statement, 3) == 1
      }
    }
    return columns
  }

  /// Old tables have no company_id column, or a nullable one. Migrate them without losing queued
  /// rows: rows without a company get "" (the server rejects them, which ends their retries).
  private func ensureCompanyIdIsRequired(_ db: OpaquePointer?) -> Bool {
    guard let columns = columnNames(db) else { return false }

    if columns["company_id"] == nil {
      // ADD COLUMN may be NOT NULL only with a non-null default.
      let sql = "ALTER TABLE \(tableName) ADD COLUMN company_id TEXT NOT NULL DEFAULT '';"
      return sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK
    }
    if columns["company_id"] == true { return true }

    // Nullable company_id: rebuild with NOT NULL, keeping every row.
    let rebuildSQL = """
      BEGIN IMMEDIATE;
      ALTER TABLE \(tableName) RENAME TO \(tableName)_legacy;
      \(createTableSQL())
      INSERT INTO \(tableName) (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced)
      SELECT id, timestamp, COALESCE(company_id, ''), type, assignment_id, worker_id, latitude, longitude, notes, synced
      FROM \(tableName)_legacy;
      DROP TABLE \(tableName)_legacy;
      COMMIT;
    """
    let ok = sqlite3_exec(db, rebuildSQL, nil, nil, nil) == SQLITE_OK
    if !ok { sqlite3_exec(db, "ROLLBACK;", nil, nil, nil) }
    return ok
  }

  /// Columns added after the first release: session_id (duplicate transition check per session)
  /// and attempts (failed uploads).
  private func ensureColumns(_ db: OpaquePointer?) -> Bool {
    guard let columns = columnNames(db) else { return false }
    if columns["session_id"] == nil {
      sqlite3_exec(db, "ALTER TABLE \(tableName) ADD COLUMN session_id TEXT;", nil, nil, nil)
    }
    if columns["attempts"] == nil {
      sqlite3_exec(db, "ALTER TABLE \(tableName) ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;", nil, nil, nil)
    }
    if columns["session_id"] != nil && columns["attempts"] != nil { return true }
    // Another connection may have added a column at the same time (the ALTER then fails): check again.
    guard let updated = columnNames(db) else { return false }
    return updated["session_id"] != nil && updated["attempts"] != nil
  }

  private func createTableSQL() -> String {
    """
    CREATE TABLE IF NOT EXISTS \(tableName) (
      id TEXT PRIMARY KEY NOT NULL,
      timestamp TEXT NOT NULL,
      company_id TEXT NOT NULL,
      type TEXT NOT NULL,
      assignment_id TEXT NOT NULL,
      worker_id TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      notes TEXT,
      synced INTEGER DEFAULT 0 NOT NULL,
      session_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0
    );
    """
  }

  /// True if the last enter/exit of this assignment in the same work session has the same type.
  /// Transitions of other sessions don't count (a new session starts with a fresh enter).
  private func shouldSkipTransitionInsert(db: OpaquePointer?, assignmentId: String, type: String, sessionId: String?) -> Bool {
    guard transitionEventTypes.contains(type) else { return false }

    // `IS ?` also matches NULL = NULL (rows of older builds without a session id).
    let sql = """
      SELECT type
      FROM \(tableName)
      WHERE assignment_id = ?
        AND session_id IS ?
        AND type IN ('enter_geofence', 'exit_geofence')
      ORDER BY timestamp DESC
      LIMIT 1;
    """
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return false }
    defer { sqlite3_finalize(statement) }
    bind(text: assignmentId, to: 1, in: statement)
    bind(text: sessionId, to: 2, in: statement)

    guard sqlite3_step(statement) == SQLITE_ROW,
          let typeC = sqlite3_column_text(statement, 0) else {
      return false
    }
    let lastType = String(cString: typeC)
    return lastType == type
  }

  private func bind(text: String?, to index: Int32, in statement: OpaquePointer?) {
    guard let text else {
      sqlite3_bind_null(statement, index)
      return
    }
    sqlite3_bind_text(statement, index, text, -1, SQLITE_TRANSIENT)
  }

  private func isoString(from date: Date) -> String {
    LocationDbHelper.isoFormatter.string(from: date)
  }

  private func date(from isoString: String) -> Date? {
    LocationDbHelper.isoFormatter.date(from: isoString)
  }
}
