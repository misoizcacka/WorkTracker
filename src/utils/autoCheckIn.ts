import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';
import type { TFunction } from 'i18next';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import Toast from 'react-native-toast-message';
import * as BackgroundLocation from 'background-location';
import { AutoCheckInStatus, AutoCheckOutStatus } from 'background-location';
import type {
  AutoCheckInAssignment,
  AutoCheckInSite,
  AutoCheckOutSite,
  NativeAutoCheckIn,
  NativeAutoCheckOut,
} from 'background-location';
import { supabase } from './supabase';
import i18n from '../i18n';
import {
  deleteLocalWorkSession,
  getAutoCheckInMirrorStatus,
  getAutoCheckOutMirrorStatus,
  getLocalWorkSessionById,
  getLocalWorkSessions,
  getOtherOpenLocalSession,
  insertLocalWorkSession,
  markWorkSessionsAsSynced,
  setAutoCheckInMirror,
  setAutoCheckOutMirror,
  updateLocalWorkSession,
} from '../db/database';

/**
 * Automatic check-in and check-out are done by the native code, so they work with the app closed.
 * The app hands it the worker's upcoming sites (refreshAutoCheckIn) and copies the check-ins and
 * check-outs it made into the app's own database (importAutoCheckIns, importAutoCheckOuts).
 * Contract: modules/background-location/AUTO_CHECKIN.md.
 */

export const AUTO_CHECKIN_STORAGE_KEY = 'auto_checkin_enabled';
export const AUTO_CHECKOUT_STORAGE_KEY = 'auto_checkout_enabled';
const SITES_CACHE_KEY = 'auto_checkin_sites_cache';
// Set when automatic check-in/out had to be switched off but the server couldn't be told yet (offline).
const PENDING_OFF_KEY = 'auto_checkin_pending_off';
/**
 * App-only mirror status: the worker checked out of an auto check-in before it was uploaded, so the
 * app cancelled the native upload and uploads the ended session itself (as a normal session).
 */
export const APP_TAKEN_OVER = 6;

/** Sites from this many days of assignments are watched (iOS allows 20 regions in total). */
const DAYS_AHEAD = 7;
/** Same default the app uses for sites without their own radius. */
const DEFAULT_RADIUS = 150;
/** Foreground and screen changes call refresh often; one network refresh per minute is plenty. */
const REFRESH_INTERVAL_MS = 60_000;

export interface AutoCheckInIdentity {
  workerId: string;
  companyId: string;
  deviceToken: string | null;
  deviceSecret: string | null;
}

/** The worker's two settings. */
export interface AutomationSettings {
  checkIn: boolean;
  checkOut: boolean;
}

// Bumped by the disable functions. A refresh that started before must not switch things back on.
let generation = 0;
let lastRefresh: { workerId: string; at: number } | null = null;

const today = () => moment().format('YYYY-MM-DD');
const startOfTodayIso = () => moment().startOf('day').toISOString();

async function storeSettings(settings: AutomationSettings) {
  await AsyncStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, JSON.stringify(settings.checkIn));
  await AsyncStorage.setItem(AUTO_CHECKOUT_STORAGE_KEY, JSON.stringify(settings.checkOut));
}

/**
 * The settings as stored for this worker. The server values win when we can reach it, so a
 * different worker signing in on the same phone never inherits them.
 */
async function loadSettings(workerId: string): Promise<AutomationSettings> {
  try {
    // A switch-off that couldn't reach the server earlier goes up first.
    const pendingOff = await AsyncStorage.getItem(PENDING_OFF_KEY);
    if (pendingOff === workerId) {
      const { error: offError } = await supabase
        .from('employees')
        .update({ auto_checkin_enabled: false, auto_checkout_enabled: false })
        .eq('id', workerId);
      if (offError) throw offError;
      await AsyncStorage.removeItem(PENDING_OFF_KEY);
      const off = { checkIn: false, checkOut: false };
      await storeSettings(off);
      return off;
    }
    const { data, error } = await supabase
      .from('employees')
      .select('auto_checkin_enabled, auto_checkout_enabled')
      .eq('id', workerId)
      .maybeSingle();
    if (error) throw error;
    const settings = { checkIn: !!data?.auto_checkin_enabled, checkOut: !!data?.auto_checkout_enabled };
    await storeSettings(settings);
    return settings;
  } catch {
    // Offline: use the last known values.
    return {
      checkIn: (await AsyncStorage.getItem(AUTO_CHECKIN_STORAGE_KEY)) === 'true',
      checkOut: (await AsyncStorage.getItem(AUTO_CHECKOUT_STORAGE_KEY)) === 'true',
    };
  }
}

export interface AutoCheckInPermissions {
  location: boolean;      // location all the time ("Always" / "Allow all the time")
  notifications: boolean;
}

/**
 * Checks the permissions automatic check-in and check-out need. With request, asks for the missing
 * ones (Android 11+ sends the worker to the settings page for "Allow all the time").
 */
export async function getAutoCheckInPermissions(request = false): Promise<AutoCheckInPermissions> {
  if (Platform.OS === 'web') return { location: false, notifications: false };
  let location = false;
  let notifications = false;
  try {
    let fg = await Location.getForegroundPermissionsAsync();
    if (!fg.granted && request) fg = await Location.requestForegroundPermissionsAsync();
    if (fg.granted) {
      let bg = await Location.getBackgroundPermissionsAsync();
      if (!bg.granted && request) bg = await Location.requestBackgroundPermissionsAsync();
      location = bg.granted;
    }
  } catch (err) {
    console.warn('autoCheckIn: location permission check failed:', err);
  }
  try {
    let n = await Notifications.getPermissionsAsync();
    if (!n.granted && request && n.canAskAgain) n = await Notifications.requestPermissionsAsync();
    const iosStatus = n.ios?.status;
    notifications = n.granted ||
      iosStatus === Notifications.IosAuthorizationStatus.PROVISIONAL ||
      iosStatus === Notifications.IosAuthorizationStatus.EPHEMERAL;
  } catch (err) {
    console.warn('autoCheckIn: notification permission check failed:', err);
  }
  return { location, notifications };
}

/** The message for a switch-off, naming what was on. */
function disabledTitle(was: AutomationSettings): string {
  if (was.checkIn && was.checkOut) return i18n.t('nativeNotifications.autoCheckInOutDisabledTitle');
  if (was.checkOut) return i18n.t('nativeNotifications.autoCheckOutDisabledTitle');
  return i18n.t('nativeNotifications.autoCheckInDisabledTitle');
}

/**
 * Switches automatic check-in and check-out off for this worker because a permission is missing:
 * on the server (later, if offline), in local storage and in native code, with a message for the
 * worker. They switch them on again in the account screen, which asks for consent and the
 * permissions again.
 */
async function turnOffForMissingPermissions(workerId: string, was: AutomationSettings) {
  generation++;
  lastRefresh = null;
  await storeSettings({ checkIn: false, checkOut: false });
  try {
    const { error } = await supabase
      .from('employees')
      .update({ auto_checkin_enabled: false, auto_checkout_enabled: false })
      .eq('id', workerId);
    if (error) throw error;
    await AsyncStorage.removeItem(PENDING_OFF_KEY);
  } catch {
    await AsyncStorage.setItem(PENDING_OFF_KEY, workerId);
  }
  // Record that the feature ended because the worker withdrew a permission.
  try {
    const rows = [
      ...(was.checkIn ? [{ user_id: workerId, consent_type: 'auto_checkin_withdrawn', document_version: 'v1.0 (permission removed)' }] : []),
      ...(was.checkOut ? [{ user_id: workerId, consent_type: 'auto_checkout_withdrawn', document_version: 'v1.0 (permission removed)' }] : []),
    ];
    if (rows.length > 0) await supabase.from('consent_logs').insert(rows);
  } catch {}
  try {
    await BackgroundLocation.stopGeofenceMonitoring();
  } catch {}
  try {
    await BackgroundLocation.setAutoCheckOutConfig({ enabled: false });
  } catch {}
  Toast.show({
    type: 'info',
    text1: disabledTitle(was),
    text2: i18n.t('nativeNotifications.autoCheckInDisabledBody'),
    visibilityTime: 7000,
  });
}

/**
 * If native code switched auto check-in off because a permission was missing, make it stick:
 * switch it (and automatic check-out, which needs the same permissions) off on the server too and
 * tell the worker. Returns true if that happened.
 */
export async function applyNativeAutoCheckInDisable(workerId: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  let reason: string | null = null;
  try {
    reason = await BackgroundLocation.getAutoCheckInDisabledReason();
  } catch {}
  if (!reason) return false;
  const was = {
    checkIn: true,
    checkOut: (await AsyncStorage.getItem(AUTO_CHECKOUT_STORAGE_KEY)) === 'true',
  };
  await turnOffForMissingPermissions(workerId, was);
  try {
    await BackgroundLocation.clearAutoCheckInDisabledReason();
  } catch {}
  return true;
}

/**
 * Before switching automatic check-in or check-out on: the worker agreed again, so a switch-off
 * left from earlier (missing permissions) no longer applies.
 */
export async function prepareAutoCheckInEnable(): Promise<void> {
  if (Platform.OS === 'web') return;
  await AsyncStorage.removeItem(PENDING_OFF_KEY);
  try {
    await BackgroundLocation.clearAutoCheckInDisabledReason();
  } catch {}
}

interface SitesSnapshot {
  workerId: string;
  sites: AutoCheckInSite[];
  assignments: AutoCheckInAssignment[];
  /** Missing in snapshots cached by older app versions. */
  lastSites?: AutoCheckOutSite[];
}

/** Upcoming assignments and their sites from the server. */
async function fetchSites(workerId: string, companyId: string): Promise<SitesSnapshot> {
  const from = today();
  const to = moment().add(DAYS_AHEAD - 1, 'days').format('YYYY-MM-DD');
  const { data: rows, error } = await supabase
    .from('worker_assignments')
    .select('id, assigned_date, sort_key, ref_id, ref_type')
    .eq('worker_id', workerId)
    .eq('company_id', companyId)
    .gte('assigned_date', from)
    .lte('assigned_date', to)
    .order('assigned_date', { ascending: true })
    .order('sort_key', { ascending: true });
  if (error) throw error;

  const assignmentRows = rows ?? [];
  const projectIds = [...new Set(assignmentRows.filter(r => r.ref_type === 'project').map(r => r.ref_id))];
  const locationIds = [...new Set(assignmentRows.filter(r => r.ref_type === 'common_location').map(r => r.ref_id))];

  const [projectsResult, locationsResult] = await Promise.all([
    projectIds.length
      ? supabase.from('projects').select('id, name, latitude, longitude, check_in_radius').in('id', projectIds)
      : Promise.resolve({ data: [], error: null }),
    locationIds.length
      ? supabase.from('common_locations').select('id, name, latitude, longitude').in('id', locationIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (projectsResult.error) throw projectsResult.error;
  if (locationsResult.error) throw locationsResult.error;

  const sites: AutoCheckInSite[] = [];
  for (const p of (projectsResult.data ?? []) as any[]) {
    if (p.latitude == null || p.longitude == null) continue;
    sites.push({
      key: `project:${p.id}`,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      radius: Number(p.check_in_radius ?? DEFAULT_RADIUS),
      name: p.name ?? null,
    });
  }
  for (const l of (locationsResult.data ?? []) as any[]) {
    if (l.latitude == null || l.longitude == null) continue;
    sites.push({
      key: `common_location:${l.id}`,
      latitude: Number(l.latitude),
      longitude: Number(l.longitude),
      radius: DEFAULT_RADIUS,
      name: l.name ?? null,
    });
  }

  const siteByKey = new Map(sites.map(s => [s.key, s]));
  const assignments: AutoCheckInAssignment[] = assignmentRows
    .map(r => ({
      id: r.id,
      siteKey: `${r.ref_type}:${r.ref_id}`,
      assignedDate: r.assigned_date,
      sortKey: r.sort_key,
      refId: r.ref_id,
      refType: r.ref_type,
    }))
    .filter(a => siteByKey.has(a.siteKey));

  return { workerId, sites, assignments, lastSites: lastSitesOf(assignmentRows, siteByKey) };
}

/**
 * The last assignment of each day, in the order the worker sees the list (by sort key, like the
 * assignments screen). A day whose last assignment has no location has no entry: automatic
 * check-out must not pick an earlier site instead.
 */
function lastSitesOf(
  rows: { id: string; assigned_date: string; sort_key: string; ref_id: string; ref_type: string }[],
  siteByKey: Map<string, AutoCheckInSite>
): AutoCheckOutSite[] {
  const lastByDate = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const current = lastByDate.get(r.assigned_date);
    if (!current || r.sort_key.localeCompare(current.sort_key) > 0) lastByDate.set(r.assigned_date, r);
  }
  const result: AutoCheckOutSite[] = [];
  for (const [date, r] of [...lastByDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const site = siteByKey.get(`${r.ref_type}:${r.ref_id}`);
    if (!site) continue;
    result.push({
      assignedDate: date,
      assignmentId: r.id,
      siteKey: site.key,
      latitude: site.latitude,
      longitude: site.longitude,
      radius: site.radius,
      name: site.name,
    });
  }
  return result;
}

/**
 * Sites where the worker already had a session today (manual or auto, from the server and from
 * this phone). No automatic check-in there today, e.g. right after checking out on site.
 */
async function sitesWithSessionToday(workerId: string, assignments: AutoCheckInAssignment[], online: boolean): Promise<string[]> {
  const siteByAssignment = new Map(assignments.map(a => [a.id, a.siteKey]));
  const used = new Set<string>();

  try {
    for (const s of await getLocalWorkSessions(workerId, today())) {
      const key = siteByAssignment.get(s.assignment_id);
      if (key) used.add(key);
    }
  } catch {}

  if (online) {
    const { data, error } = await supabase
      .from('work_sessions')
      .select('assignment_id')
      .eq('worker_id', workerId)
      .gte('start_time', startOfTodayIso());
    if (error) throw error;
    for (const s of data ?? []) {
      const key = siteByAssignment.get(s.assignment_id);
      if (key) used.add(key);
    }
  }
  return [...used];
}

/**
 * Sends the worker's upcoming sites to the native code for automatic check-in and check-out, or
 * switches them off there. Offline it reuses the last list it fetched. Pass force after a setting
 * changed.
 */
export async function refreshAutoCheckIn(
  { workerId, companyId, deviceToken, deviceSecret }: AutoCheckInIdentity,
  { force = false }: { force?: boolean } = {}
): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!force && lastRefresh?.workerId === workerId && Date.now() - lastRefresh.at < REFRESH_INTERVAL_MS) return;

  const startedGeneration = generation;
  try {
    // Native code switched it off for a missing permission: make that stick (server, message).
    if (await applyNativeAutoCheckInDisable(workerId)) return;

    const settings = await loadSettings(workerId);
    // Switching off never needs the network or the sites.
    if (!settings.checkIn) await BackgroundLocation.stopGeofenceMonitoring();
    if (!settings.checkOut) await BackgroundLocation.setAutoCheckOutConfig({ enabled: false });
    if (!settings.checkIn && !settings.checkOut) {
      lastRefresh = { workerId, at: Date.now() };
      return;
    }

    // Permissions can be taken away in the settings at any time. Without them neither can work.
    const permissions = await getAutoCheckInPermissions(false);
    if (!permissions.location || !permissions.notifications) {
      await turnOffForMissingPermissions(workerId, settings);
      return;
    }

    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !supabaseKey || !deviceToken || !deviceSecret) {
      console.warn('autoCheckIn: missing Supabase config or device credentials, not refreshing.');
      return;
    }

    let snapshot: SitesSnapshot | null = null;
    let online = true;
    try {
      snapshot = await fetchSites(workerId, companyId);
      await AsyncStorage.setItem(SITES_CACHE_KEY, JSON.stringify(snapshot));
    } catch {
      online = false;
      const cached = await AsyncStorage.getItem(SITES_CACHE_KEY);
      const parsed = cached ? (JSON.parse(cached) as SitesSnapshot) : null;
      snapshot = parsed?.workerId === workerId ? parsed : null;
    }
    if (!snapshot) return; // offline and nothing cached: the native code keeps what it has

    let usedSites: string[] = [];
    if (settings.checkIn) {
      try {
        usedSites = await sitesWithSessionToday(workerId, snapshot.assignments, online);
      } catch {
        usedSites = await sitesWithSessionToday(workerId, snapshot.assignments, false);
      }
    }

    // Signed out, switched off or another worker signed in meanwhile: don't switch it back on.
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id !== workerId || generation !== startedGeneration) return;

    if (settings.checkIn) {
      await BackgroundLocation.startGeofenceMonitoring({
        workerId,
        companyId,
        supabaseUrl,
        supabaseKey,
        deviceToken,
        deviceSecret,
        sites: snapshot.sites,
        assignments: snapshot.assignments,
        today: today(),
        sitesWithSessionToday: usedSites,
      });
    }
    if (settings.checkOut) {
      await BackgroundLocation.setAutoCheckOutConfig({
        enabled: true,
        workerId,
        supabaseUrl,
        supabaseKey,
        deviceToken,
        deviceSecret,
        lastSites: snapshot.lastSites ?? [],
      });
    }
    if (online) lastRefresh = { workerId, at: Date.now() };
  } catch (err) {
    console.warn('autoCheckIn: could not refresh sites:', err);
  }
}

/** Switches automatic check-in off on this phone (setting turned off). */
export async function disableAutoCheckIn(): Promise<void> {
  generation++;
  lastRefresh = null;
  if (Platform.OS === 'web') return;
  try {
    await BackgroundLocation.stopGeofenceMonitoring();
  } catch (err) {
    console.warn('autoCheckIn: could not switch off:', err);
  }
}

/** Switches automatic check-out off on this phone (setting turned off). */
export async function disableAutoCheckOut(): Promise<void> {
  generation++;
  lastRefresh = null;
  if (Platform.OS === 'web') return;
  try {
    await BackgroundLocation.setAutoCheckOutConfig({ enabled: false });
  } catch (err) {
    console.warn('autoCheckIn: could not switch automatic check-out off:', err);
  }
}

/** Signing out: both off on this phone, and nothing of this worker's left for the next one. */
export async function disableAutomationOnSignOut(): Promise<void> {
  await disableAutoCheckIn();
  await disableAutoCheckOut();
  try {
    await AsyncStorage.removeItem(SITES_CACHE_KEY);
    await AsyncStorage.removeItem(AUTO_CHECKIN_STORAGE_KEY);
    await AsyncStorage.removeItem(AUTO_CHECKOUT_STORAGE_KEY);
  } catch {}
}

let importInFlight: Promise<boolean> | null = null;

/**
 * Copies the native code's auto check-ins into the app's database and acknowledges them.
 * Returns true if anything changed. Safe to call often; calls are serialized.
 */
export function importAutoCheckIns(workerId: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(false);
  const run = async (): Promise<boolean> => {
    let records: NativeAutoCheckIn[];
    try {
      records = await BackgroundLocation.getAutoCheckIns();
    } catch (err) {
      console.warn('autoCheckIn: could not read native check-ins:', err);
      return false;
    }
    if (records.length === 0) return false;

    const acks: { id: string; status: number }[] = [];
    for (const r of records) {
      try {
        if (r.workerId === workerId) {
          const handled = await importOne(r, workerId);
          if (!handled) continue; // its status changes on the native side; read it again next time
        }
        // Rows of a worker who isn't signed in are just acknowledged.
        acks.push({ id: r.id, status: r.status });
      } catch (err) {
        console.warn(`autoCheckIn: could not import ${r.id}:`, err);
      }
    }
    try {
      await BackgroundLocation.ackAutoCheckIns(acks);
    } catch (err) {
      console.warn('autoCheckIn: could not acknowledge check-ins:', err);
    }
    return true;
  };
  const next = (importInFlight ?? Promise.resolve(false)).catch(() => false).then(run);
  importInFlight = next;
  return next;
}

/** Applies one native record to the app's database. False means "try again later". */
async function importOne(r: NativeAutoCheckIn, workerId: string): Promise<boolean> {
  const local = await getLocalWorkSessionById(r.id);
  const asLocalSession = (synced: boolean) => ({
    id: r.id,
    created_at: r.startTime,
    company_id: r.companyId,
    worker_id: r.workerId,
    assignment_id: r.assignmentId,
    start_time: r.startTime,
    end_time: null,
    total_break_minutes: 0,
    correction_minutes: 0,
    assigned_date: r.assignedDate,
    sort_key: r.sortKey,
    ref_id: r.refId,
    ref_type: r.refType,
    synced,
  });

  switch (r.status) {
    case AutoCheckInStatus.QUEUED: {
      // Checked in by hand (offline) while the auto check-in was still waiting to upload: keep the
      // earlier one. A check-in by hand while online is caught by the server ("already checked in").
      const other = await getOtherOpenLocalSession(workerId, r.id);
      if (other && other.start_time < r.startTime) {
        if (await BackgroundLocation.cancelAutoCheckIn(r.id)) {
          if (local) await deleteLocalWorkSession(r.id);
          await setAutoCheckInMirror(r.id, r.assignmentId, r.localDate, AutoCheckInStatus.CANCELLED);
          return false; // native now says 5; acknowledge that on the next import
        }
        return false; // it reached the server meanwhile; handle status 1 next time
      }
      if (!local) await insertLocalWorkSession(asLocalSession(false));
      await setAutoCheckInMirror(r.id, r.assignmentId, r.localDate, AutoCheckInStatus.QUEUED);
      return true;
    }

    case AutoCheckInStatus.ON_SERVER: {
      if (!local) {
        // The app never saw it queued; the server has it, and only the app can end it.
        await insertLocalWorkSession(asLocalSession(true));
      } else if (!local.end_time || (await isEndedByNativeCheckOut(r.id))) {
        // Still open, or ended by automatic check-out, which native code uploads itself.
        await markWorkSessionsAsSynced([r.id]);
      }
      // Ended locally: keep synced = 0 so the app's sync uploads the end time.
      await setAutoCheckInMirror(r.id, r.assignmentId, r.localDate, AutoCheckInStatus.ON_SERVER);
      return true;
    }

    case AutoCheckInStatus.REFUSED:
    case AutoCheckInStatus.OPEN_SESSION_EARLIER: {
      // Still open: it never existed on the server, remove it. Already ended: keep it, the app's
      // sync uploads it as a normal session so the worked hours aren't lost.
      if (local && !local.end_time) await deleteLocalWorkSession(r.id);
      await setAutoCheckInMirror(r.id, r.assignmentId, r.localDate, r.status);
      return true;
    }

    case AutoCheckInStatus.ALREADY_CHECKED_IN:
    case AutoCheckInStatus.CANCELLED: {
      // Cancelled because the worker checked out before the upload: the app owns it now, keep it.
      if (r.status === AutoCheckInStatus.CANCELLED && (await getAutoCheckInMirrorStatus(r.id)) === APP_TAKEN_OVER) {
        return true;
      }
      // The worker is checked in another way that covers this time.
      if (local) await deleteLocalWorkSession(r.id);
      await setAutoCheckInMirror(r.id, r.assignmentId, r.localDate, r.status);
      return true;
    }

    default:
      return true;
  }
}

/** Native code checked this session out and uploads (or uploaded) the end time itself. */
async function isEndedByNativeCheckOut(sessionId: string): Promise<boolean> {
  const status = await getAutoCheckOutMirrorStatus(sessionId);
  return status === AutoCheckOutStatus.QUEUED || status === AutoCheckOutStatus.ENDED;
}

/**
 * The native code checked this session out and hasn't uploaded it yet: treat it as ended even if
 * the server still says it's open.
 */
export async function hasPendingAutoCheckOut(sessionId: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await getAutoCheckOutMirrorStatus(sessionId)) === AutoCheckOutStatus.QUEUED;
  } catch {
    return false;
  }
}

let checkOutImportInFlight: Promise<boolean> | null = null;

/**
 * Copies the native code's automatic check-outs into the app's database and acknowledges them.
 * Call it right after importAutoCheckIns (which may add the session first). Returns true if
 * anything changed. Calls are serialized.
 */
export function importAutoCheckOuts(workerId: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(false);
  const run = async (): Promise<boolean> => {
    let records: NativeAutoCheckOut[];
    try {
      records = await BackgroundLocation.getAutoCheckOuts();
    } catch (err) {
      console.warn('autoCheckIn: could not read native check-outs:', err);
      return false;
    }
    if (records.length === 0) return false;

    const acks: { sessionId: string; status: number }[] = [];
    for (const r of records) {
      try {
        // Rows of a worker who isn't signed in are just acknowledged.
        if (r.workerId === workerId) await applyAutoCheckOut(r);
        acks.push({ sessionId: r.sessionId, status: r.status });
      } catch (err) {
        console.warn(`autoCheckIn: could not import check-out ${r.sessionId}:`, err);
      }
    }
    try {
      await BackgroundLocation.ackAutoCheckOuts(acks);
    } catch (err) {
      console.warn('autoCheckIn: could not acknowledge check-outs:', err);
    }
    return true;
  };
  const next = (checkOutImportInFlight ?? Promise.resolve(false)).catch(() => false).then(run);
  checkOutImportInFlight = next;
  return next;
}

async function applyAutoCheckOut(r: NativeAutoCheckOut) {
  const local = await getLocalWorkSessionById(r.sessionId);
  switch (r.status) {
    case AutoCheckOutStatus.QUEUED:
    case AutoCheckOutStatus.ENDED:
      // The synced flag stays as it is: a synced session is ended on the server by the native
      // code, an unsynced one (checked in offline) is uploaded ended by the app's sync.
      if (local && !local.end_time) await updateLocalWorkSession({ ...local, end_time: r.endTime });
      break;
    case AutoCheckOutStatus.REFUSED:
      // The server kept it open: reopen it here too, so the worker can check out by hand.
      if (local && local.end_time === r.endTime) await updateLocalWorkSession({ ...local, end_time: null });
      break;
    default:
      // Already ended another way: the next reload brings the server's state.
      break;
  }
  await setAutoCheckOutMirror(r.sessionId, r.endTime, r.status);
}

/** Gives the native code the notification texts in the current app language. */
export async function syncNativeStrings(t: TFunction): Promise<void> {
  if (Platform.OS === 'web') return;
  // Keep the placeholders for the native code to fill in.
  const keep = { name: '{{name}}', time: '{{time}}', interpolation: { escapeValue: false } };
  try {
    await BackgroundLocation.setLocalizedStrings({
      workingAt: t('nativeNotifications.workingAt', keep),
      sessionActive: t('nativeNotifications.sessionActive'),
      trackingActive: t('nativeNotifications.trackingActive'),
      autoCheckedInTitle: t('nativeNotifications.autoCheckedInTitle'),
      autoCheckedInBody: t('nativeNotifications.autoCheckedInBody', keep),
      autoCheckInFailedTitle: t('nativeNotifications.autoCheckInFailedTitle'),
      autoCheckInFailedBody: t('nativeNotifications.autoCheckInFailedBody', keep),
      autoCheckInChannel: t('nativeNotifications.autoCheckInChannel'),
      autoCheckInVerifying: t('nativeNotifications.autoCheckInVerifying', keep),
      autoCheckInOpenSessionTitle: t('nativeNotifications.autoCheckInOpenSessionTitle'),
      autoCheckInOpenSessionBody: t('nativeNotifications.autoCheckInOpenSessionBody', keep),
      autoCheckInDisabledTitle: t('nativeNotifications.autoCheckInDisabledTitle'),
      autoCheckInDisabledBody: t('nativeNotifications.autoCheckInDisabledBody'),
      autoCheckedOutTitle: t('nativeNotifications.autoCheckedOutTitle'),
      autoCheckedOutBody: t('nativeNotifications.autoCheckedOutBody', keep),
      autoCheckOutFailedTitle: t('nativeNotifications.autoCheckOutFailedTitle'),
      autoCheckOutFailedBody: t('nativeNotifications.autoCheckOutFailedBody', keep),
    });
  } catch (err) {
    console.warn('autoCheckIn: could not send notification texts:', err);
  }
}
