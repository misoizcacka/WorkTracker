import * as SQLite from 'expo-sqlite';
import { WorkSession } from '~/types';

const DB_NAME = 'workhourstracker.db';

const CREATE_LOCAL_ASSIGNMENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS local_assignments (
    id TEXT PRIMARY KEY NOT NULL,
    company_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    assigned_date TEXT NOT NULL,
    sort_key TEXT NOT NULL,
    ref_id TEXT NOT NULL,
    ref_type TEXT NOT NULL,
    start_time TEXT,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    synced INTEGER DEFAULT 0 NOT NULL
);
`;

const CREATE_LOCAL_WORK_SESSIONS_TABLE_SQL = `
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
`;

const CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS local_location_events (
    id TEXT PRIMARY KEY NOT NULL,
    timestamp TEXT NOT NULL,
    company_id TEXT NOT NULL,
    type TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL,
    notes TEXT,
    synced INTEGER DEFAULT 0 NOT NULL
);
`;

// Mirror of the native auto check-in queue (the native code keeps the real queue in its own file,
// see modules/background-location/AUTO_CHECKIN.md). Only id and status are used; status follows the
// native codes (0 queued, 1 on the server, 2 refused, 3 already checked in, 4 open session from an
// earlier day, 5 cancelled).
const CREATE_PENDING_AUTO_CHECKINS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS pending_auto_checkins (
    id TEXT PRIMARY KEY NOT NULL,
    payload TEXT NOT NULL,
    assignment_id TEXT NOT NULL,
    local_date TEXT NOT NULL,
    status INTEGER DEFAULT 0 NOT NULL,
    created_at TEXT NOT NULL
);
`;

// Mirror of the native automatic check-outs: session id, the end time native code recorded, and
// the native status (0 queued, 1 ended on the server, 2 refused, 3 already ended).
const CREATE_PENDING_AUTO_CHECKOUTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS pending_auto_checkouts (
    id TEXT PRIMARY KEY NOT NULL,
    end_time TEXT NOT NULL,
    status INTEGER DEFAULT 0 NOT NULL,
    created_at TEXT NOT NULL
);
`;

let _db: SQLite.SQLiteDatabase | null = null;
let _dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

// Breaks recorded with the break button. Mirrors public.work_session_breaks; synced = 0 until
// the row reached the server (it needs its work session on the server first).
const CREATE_LOCAL_SESSION_BREAKS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS local_session_breaks (
    id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT,
    synced INTEGER DEFAULT 0 NOT NULL
);
CREATE INDEX IF NOT EXISTS local_session_breaks_session_idx ON local_session_breaks (session_id);
`;

async function initializeDb(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync(
    CREATE_LOCAL_ASSIGNMENTS_TABLE_SQL + '\n' +
    CREATE_LOCAL_WORK_SESSIONS_TABLE_SQL + '\n' +
    CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL + '\n' +
    CREATE_PENDING_AUTO_CHECKINS_TABLE_SQL + '\n' +
    CREATE_PENDING_AUTO_CHECKOUTS_TABLE_SQL + '\n' +
    CREATE_LOCAL_SESSION_BREAKS_TABLE_SQL
  );

  // Migrate local_work_sessions — add new columns if missing (existing installs)
  const workSessionColumns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(local_work_sessions);`);
  const wsColNames = workSessionColumns.map(c => c.name);
  if (!wsColNames.includes('correction_minutes')) {
    await db.execAsync(`ALTER TABLE local_work_sessions ADD COLUMN correction_minutes INTEGER DEFAULT 0 NOT NULL;`);
  }
  if (!wsColNames.includes('assigned_date')) {
    await db.execAsync(`ALTER TABLE local_work_sessions ADD COLUMN assigned_date TEXT;`);
  }
  if (!wsColNames.includes('sort_key')) {
    await db.execAsync(`ALTER TABLE local_work_sessions ADD COLUMN sort_key TEXT;`);
  }
  if (!wsColNames.includes('ref_id')) {
    await db.execAsync(`ALTER TABLE local_work_sessions ADD COLUMN ref_id TEXT;`);
  }
  if (!wsColNames.includes('ref_type')) {
    await db.execAsync(`ALTER TABLE local_work_sessions ADD COLUMN ref_type TEXT;`);
  }
  const locationEventColumns = await db.getAllAsync<{ name: string; notnull: number }>(`PRAGMA table_info(local_location_events);`);
  const hasCompanyIdColumn = locationEventColumns.some(column => column.name === 'company_id');
  const companyIdIsRequired = locationEventColumns.some(column => column.name === 'company_id' && column.notnull === 1);
  if (!hasCompanyIdColumn) {
    await db.execAsync(`
      BEGIN TRANSACTION;
      ALTER TABLE local_location_events RENAME TO local_location_events_legacy;
      ${CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL}
      DROP TABLE local_location_events_legacy;
      COMMIT;
    `);
  } else if (!companyIdIsRequired) {
    await db.execAsync(`
      BEGIN TRANSACTION;
      ALTER TABLE local_location_events RENAME TO local_location_events_legacy;
      ${CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL}
      INSERT INTO local_location_events (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced)
      SELECT id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced
      FROM local_location_events_legacy
      WHERE company_id IS NOT NULL;
      DROP TABLE local_location_events_legacy;
      COMMIT;
    `);
  }
  return db;
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (_db) return Promise.resolve(_db);
  if (!_dbPromise) {
    _dbPromise = initializeDb().then(db => {
      _db = db;
      return db;
    });
  }
  return _dbPromise;
}

/**
 * Reconstructs the nested worker_assignments object from the flat SQLite columns
 * so local sessions have the same shape as Supabase-fetched sessions.
 */
function hydrateWorkSession(row: any): any {
  const { assigned_date, sort_key, ref_id, ref_type, ...rest } = row;
  return {
    ...rest,
    worker_assignments: (assigned_date || sort_key || ref_id || ref_type)
      ? { assigned_date, sort_key, ref_id, ref_type }
      : undefined,
  };
}

export async function insertLocalAssignment(assignment: any) {
  const db = await getDb();
  return db.runAsync(
    `INSERT INTO local_assignments (id, company_id, worker_id, assigned_date, sort_key, ref_id, ref_type, start_time, created_at, created_by, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    assignment.id, assignment.company_id, assignment.worker_id, assignment.assigned_date, assignment.sort_key, assignment.ref_id, assignment.ref_type, assignment.start_time, assignment.created_at, assignment.created_by, assignment.synced ? 1 : 0
  );
}

export async function getLocalAssignments(workerId: string, assignedDate: string): Promise<any[]> {
  const db = await getDb();
  return await db.getAllAsync(
    `SELECT * FROM local_assignments WHERE worker_id = ? AND assigned_date = ? ORDER BY sort_key`,
    workerId, assignedDate
  );
}

export async function insertLocalWorkSession(session: any) {
  const db = await getDb();
  // Flatten worker_assignments join data into dedicated columns so it's
  // available offline without needing a separate join query.
  const assignedDate = session.worker_assignments?.assigned_date ?? session.assigned_date ?? null;
  const sortKey = session.worker_assignments?.sort_key ?? session.sort_key ?? null;
  const refId = session.worker_assignments?.ref_id ?? session.ref_id ?? null;
  const refType = session.worker_assignments?.ref_type ?? session.ref_type ?? null;

  // INSERT OR REPLACE so calling this with an already-synced session (e.g. mirroring
  // an online check-in) doesn't crash on the PRIMARY KEY constraint.
  return db.runAsync(
    `INSERT OR REPLACE INTO local_work_sessions
      (id, created_at, company_id, worker_id, assignment_id, start_time, end_time,
       total_break_minutes, correction_minutes, assigned_date, sort_key, ref_id, ref_type, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    session.id, session.created_at, session.company_id, session.worker_id,
    session.assignment_id, session.start_time, session.end_time ?? null,
    session.total_break_minutes ?? 0, session.correction_minutes ?? 0,
    assignedDate, sortKey, refId, refType,
    session.synced ? 1 : 0
  );
}

/**
 * Returns any open (no end_time) work session for this worker, regardless of date.
 * With `unsyncedOnly`, only sessions that haven't reached the server yet count. Use that when the
 * server has just said there is no active session: a synced open copy then means the shift was
 * ended remotely (e.g. by a manager while the app was closed), not that it is still running.
 */
export async function getLocalActiveWorkSession(
  workerId: string,
  options: { unsyncedOnly?: boolean } = {}
): Promise<any | null> {
  const db = await getDb();
  const result = await db.getAllAsync(
    `SELECT * FROM local_work_sessions WHERE worker_id = ? AND (end_time IS NULL OR end_time = '')${options.unsyncedOnly ? ' AND synced = 0' : ''} ORDER BY start_time DESC LIMIT 1`,
    workerId
  );
  const row = result[0] as any;
  if (!row) return null;
  return hydrateWorkSession(row);
}

export async function updateLocalWorkSession(session: any) {
  const db = await getDb();
  // Flatten worker_assignments if present so we don't lose the data on update
  const assignedDate = session.worker_assignments?.assigned_date ?? session.assigned_date ?? null;
  const sortKey = session.worker_assignments?.sort_key ?? session.sort_key ?? null;
  const refId = session.worker_assignments?.ref_id ?? session.ref_id ?? null;
  const refType = session.worker_assignments?.ref_type ?? session.ref_type ?? null;
  return db.runAsync(
    `UPDATE local_work_sessions
     SET end_time = ?, total_break_minutes = ?, correction_minutes = ?,
         assigned_date = COALESCE(?, assigned_date),
         sort_key = COALESCE(?, sort_key),
         ref_id = COALESCE(?, ref_id),
         ref_type = COALESCE(?, ref_type),
         synced = ?
     WHERE id = ?`,
    session.end_time ?? null,
    session.total_break_minutes ?? 0,
    session.correction_minutes ?? 0,
    assignedDate, sortKey, refId, refType,
    session.synced ? 1 : 0,
    session.id
  );
}

export async function getLocalWorkSessions(workerId: string, assignedDate: string): Promise<any[]> {
  const db = await getDb();
  // Match sessions whose start_time falls on the given date OR whose stored assigned_date matches.
  const result = await db.getAllAsync(
    `SELECT * FROM local_work_sessions
     WHERE worker_id = ?
       AND (SUBSTR(start_time, 1, 10) = ? OR assigned_date = ?)
     ORDER BY start_time ASC`,
    workerId, assignedDate, assignedDate
  ) as any[];

  return result.map(hydrateWorkSession);
}

export async function insertLocalLocationEvent(event: any) {
  const db = await getDb();
  if (!event.companyId) {
    throw new Error('insertLocalLocationEvent requires companyId');
  }
  return db.runAsync(
    `INSERT OR IGNORE INTO local_location_events (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    event.id, event.timestamp, event.companyId, event.type, event.assignmentId, event.workerId, event.latitude, event.longitude, event.notes, event.synced ? 1 : 0
  );
}

export async function getUnsyncedLocationEvents(): Promise<any[]> {
  const db = await getDb();
  return await db.getAllAsync(`SELECT * FROM local_location_events WHERE synced = 0`);
}

export interface LocalSessionBreak {
  id: string;
  session_id: string;
  worker_id: string;
  company_id: string;
  start_time: string;
  end_time: string | null;
  synced?: number;
}

/** Inserts or replaces a break. Every change is saved as unsynced until it reached the server. */
export async function saveLocalSessionBreak(b: LocalSessionBreak, synced = false) {
  const db = await getDb();
  return db.runAsync(
    `INSERT OR REPLACE INTO local_session_breaks (id, session_id, worker_id, company_id, start_time, end_time, synced) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    b.id, b.session_id, b.worker_id, b.company_id, b.start_time, b.end_time ?? null, synced ? 1 : 0
  );
}

export async function getLocalSessionBreaks(sessionId: string): Promise<LocalSessionBreak[]> {
  const db = await getDb();
  return await db.getAllAsync<LocalSessionBreak>(
    `SELECT * FROM local_session_breaks WHERE session_id = ? ORDER BY start_time ASC`, sessionId
  );
}

export async function getUnsyncedSessionBreaks(): Promise<LocalSessionBreak[]> {
  const db = await getDb();
  return await db.getAllAsync<LocalSessionBreak>(`SELECT * FROM local_session_breaks WHERE synced = 0`);
}

/** Marks rows synced, but only if they did not change again while they were uploading. */
export async function markSessionBreaksSynced(rows: LocalSessionBreak[]) {
  if (rows.length === 0) return;
  const db = await getDb();
  for (const r of rows) {
    await db.runAsync(
      `UPDATE local_session_breaks SET synced = 1 WHERE id = ? AND start_time = ? AND IFNULL(end_time, '') = ?`,
      r.id, r.start_time, r.end_time ?? ''
    );
  }
}

/**
 * Removes breaks that are on the server and started more than `olderThanDays` ago. Also drops
 * breaks left open on the phone after the server ended their session (the server closes them).
 */
export async function deleteSyncedSessionBreaks(olderThanDays: number) {
  const db = await getDb();
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000).toISOString();
  return db.runAsync(
    `DELETE FROM local_session_breaks WHERE synced = 1 AND start_time < ?`, cutoff
  );
}

/**
 * Deletes location events that were already sent to the server. `olderThanDays` 0 deletes
 * every sent event (used at sign-out). Unsent events are kept so they still upload.
 */
export async function deleteSentLocationEvents(olderThanDays: number) {
  const db = await getDb();
  const cutoff = olderThanDays <= 0
    ? new Date(Date.now() + 24 * 60 * 60 * 1000)
    : new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  return db.runAsync(`DELETE FROM local_location_events WHERE synced <> 0 AND timestamp < ?`, cutoff.toISOString());
}

/**
 * Counts local rows that have not reached the server yet: work sessions, breaks and location
 * events. Sign-out refuses while this is above 0, so no working time is lost. Queued automatic
 * check-ins are counted by the native module (getUnsentCount), so they are left out here.
 */
export async function countUnsentLocalRows(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT
       (SELECT COUNT(*) FROM local_work_sessions
          WHERE synced = 0 AND id NOT IN (SELECT id FROM pending_auto_checkins WHERE status = 0)) +
       (SELECT COUNT(*) FROM local_session_breaks WHERE synced = 0) +
       (SELECT COUNT(*) FROM local_location_events WHERE synced = 0) AS n`
  );
  return row?.n ?? 0;
}

/**
 * Removes everything this app stored locally for the signed-in worker (sign-out). Only call it
 * after nothing is left to send (countUnsentLocalRows() and the native getUnsentCount() are 0).
 */
export async function clearLocalDatabase() {
  const db = await getDb();
  await db.execAsync(`
    DELETE FROM local_assignments;
    DELETE FROM local_work_sessions;
    DELETE FROM local_location_events;
    DELETE FROM pending_auto_checkins;
    DELETE FROM pending_auto_checkouts;
    DELETE FROM local_session_breaks;
  `);
}

export async function markLocationEventsAsSynced(eventIds: string[]) {
  if (eventIds.length === 0) return;
  const db = await getDb();
  const placeholders = eventIds.map(() => '?').join(',');
  return db.runAsync(`UPDATE local_location_events SET synced = 1 WHERE id IN (${placeholders})`, ...eventIds);
}

export async function getUnsyncedWorkSessions(): Promise<WorkSession[]> {
  const db = await getDb();
  // Automatic check-ins that are still queued (status 0) are uploaded by the native code through
  // start_work_session_from_device, so the server checks always run. Leave them alone here.
  const result = await db.getAllAsync(
    `SELECT * FROM local_work_sessions
     WHERE synced = 0
       AND id NOT IN (SELECT id FROM pending_auto_checkins WHERE status = 0)`
  );
  return result as WorkSession[];
}

// ─── Automatic check-in mirror ───────────────────────────────────────────────
// Native code keeps its own queue (separate SQLite file, see modules/background-location/
// AUTO_CHECKIN.md). The app copies each auto check-in into local_work_sessions and remembers its
// native status here.

export async function getLocalWorkSessionById(id: string): Promise<any | null> {
  const db = await getDb();
  const row = await db.getFirstAsync(`SELECT * FROM local_work_sessions WHERE id = ?`, id);
  return row ? hydrateWorkSession(row) : null;
}

export async function deleteLocalWorkSession(id: string) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM local_work_sessions WHERE id = ?`, id);
}

/**
 * Another open session of this worker that the server doesn't have yet (checked in by hand while
 * offline). Synced open rows don't count: they may have been ended remotely, and the server
 * itself answers "already checked in" for a real one.
 */
export async function getOtherOpenLocalSession(workerId: string, exceptId: string): Promise<any | null> {
  const db = await getDb();
  const row = await db.getFirstAsync(
    `SELECT * FROM local_work_sessions
     WHERE worker_id = ? AND id != ? AND (end_time IS NULL OR end_time = '') AND synced = 0
       AND id NOT IN (SELECT id FROM pending_auto_checkins)
     ORDER BY start_time ASC LIMIT 1`,
    workerId, exceptId
  );
  return row ? hydrateWorkSession(row) : null;
}

export async function setAutoCheckInMirror(id: string, assignmentId: string, localDate: string, status: number) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO pending_auto_checkins (id, payload, assignment_id, local_date, status, created_at)
     VALUES (?, '', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status`,
    id, assignmentId, localDate, status, new Date().toISOString()
  );
}

export async function getAutoCheckInMirrorStatus(id: string): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ status: number }>(`SELECT status FROM pending_auto_checkins WHERE id = ?`, id);
  return row ? row.status : null;
}

/** Unsynced sessions of a worker for one assigned date (e.g. an auto check-in not uploaded yet). */
export async function getUnsyncedLocalWorkSessions(workerId: string, assignedDate: string): Promise<any[]> {
  const db = await getDb();
  const rows = await db.getAllAsync(
    `SELECT * FROM local_work_sessions WHERE worker_id = ? AND synced = 0 AND assigned_date = ?`,
    workerId, assignedDate
  );
  return rows.map(hydrateWorkSession);
}

export async function markWorkSessionsAsSynced(sessionIds: string[]) {
  if (sessionIds.length === 0) return;
  const db = await getDb();
  const placeholders = sessionIds.map(() => '?').join(',');
  return db.runAsync(`UPDATE local_work_sessions SET synced = 1 WHERE id IN (${placeholders})`, ...sessionIds);
}

// ─── Automatic check-out mirror ──────────────────────────────────────────────

export async function setAutoCheckOutMirror(id: string, endTime: string, status: number) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO pending_auto_checkouts (id, end_time, status, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, end_time = excluded.end_time`,
    id, endTime, status, new Date().toISOString()
  );
}

export async function getAutoCheckOutMirrorStatus(id: string): Promise<number | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ status: number }>(`SELECT status FROM pending_auto_checkouts WHERE id = ?`, id);
  return row ? row.status : null;
}
