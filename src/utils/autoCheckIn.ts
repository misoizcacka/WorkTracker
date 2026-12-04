import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';
import type { TFunction } from 'i18next';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import Toast from 'react-native-toast-message';
import * as BackgroundLocation from 'background-location';
import { AutoCheckInStatus } from 'background-location';
import type { AutoCheckInAssignment, AutoCheckInSite, NativeAutoCheckIn } from 'background-location';
import { supabase } from './supabase';
import i18n from '../i18n';
import {
  deleteLocalWorkSession,
  getAutoCheckInMirrorStatus,
  getLocalWorkSessionById,
  getLocalWorkSessions,
  getOtherOpenLocalSession,
  insertLocalWorkSession,
  markWorkSessionsAsSynced,
  setAutoCheckInMirror,
} from '../db/database';

/**
 * Automatic check-in is done by the native code (geofences), so it works with the app closed.
 * The app hands it the worker's upcoming sites (refreshAutoCheckIn) and copies the check-ins it
 * made into the app's own database (importAutoCheckIns). Contract: modules/background-location/
 * AUTO_CHECKIN.md.
 */

export const AUTO_CHECKIN_STORAGE_KEY = 'auto_checkin_enabled';
const SITES_CACHE_KEY = 'auto_checkin_sites_cache';
// Set when auto check-in had to be switched off but the server couldn't be told yet (offline).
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

// Bumped by disableAutoCheckIn(). A refresh that started before must not switch it back on.
let generation = 0;
let lastRefresh: { workerId: string; at: number } | null = null;

const today = () => moment().format('YYYY-MM-DD');
const startOfTodayIso = () => moment().startOf('day').toISOString();

/**
 * The setting as stored for this worker. The server value wins when we can reach it, so a
 * different worker signing in on the same phone never inherits it.
 */
async function isEnabled(workerId: string): Promise<boolean> {
  try {
    // A switch-off that couldn't reach the server earlier goes up first.
    const pendingOff = await AsyncStorage.getItem(PENDING_OFF_KEY);
    if (pendingOff === workerId) {
      const { error: offError } = await supabase.from('employees').update({ auto_checkin_enabled: false }).eq('id', workerId);
      if (offError) throw offError;
      await AsyncStorage.removeItem(PENDING_OFF_KEY);
      await AsyncStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, JSON.stringify(false));
      return false;
    }
    const { data, error } = await supabase
      .from('employees')
      .select('auto_checkin_enabled')
      .eq('id', workerId)
      .maybeSingle();
    if (error) throw error;
    const enabled = !!data?.auto_checkin_enabled;
    await AsyncStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, JSON.stringify(enabled));
    return enabled;
  } catch {
    // Offline: use the last known value.
    return (await AsyncStorage.getItem(AUTO_CHECKIN_STORAGE_KEY)) === 'true';
  }
}

export interface AutoCheckInPermissions {
  location: boolean;      // location all the time ("Always" / "Allow all the time")
  notifications: boolean;
}

/**
 * Checks the permissions automatic check-in needs. With request, asks for the missing ones
 * (Android 11+ sends the worker to the settings page for "Allow all the time").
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

/**
 * Switches automatic check-in off for this worker because a permission is missing: on the server
 * (later, if offline), in local storage and in native code, with a message for the worker. They
 * switch it on again in the account screen, which asks for consent and the permissions again.
 */
async function turnOffForMissingPermissions(workerId: string) {
  generation++;
  lastRefresh = null;
  await AsyncStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, JSON.stringify(false));
  try {
    const { error } = await supabase.from('employees').update({ auto_checkin_enabled: false }).eq('id', workerId);
    if (error) throw error;
    await AsyncStorage.removeItem(PENDING_OFF_KEY);
  } catch {
    await AsyncStorage.setItem(PENDING_OFF_KEY, workerId);
  }
  try {
    await BackgroundLocation.stopGeofenceMonitoring();
  } catch {}
  Toast.show({
    type: 'info',
    text1: i18n.t('nativeNotifications.autoCheckInDisabledTitle'),
    text2: i18n.t('nativeNotifications.autoCheckInDisabledBody'),
    visibilityTime: 7000,
  });
}

/**
 * If native code switched auto check-in off because a permission was missing, make it stick:
 * switch it off on the server too and tell the worker. Returns true if that happened.
 */
export async function applyNativeAutoCheckInDisable(workerId: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  let reason: string | null = null;
  try {
    reason = await BackgroundLocation.getAutoCheckInDisabledReason();
  } catch {}
  if (!reason) return false;
  await turnOffForMissingPermissions(workerId);
  try {
    await BackgroundLocation.clearAutoCheckInDisabledReason();
  } catch {}
  return true;
}

/**
 * Before switching auto check-in on: the worker agreed again, so a reason left by native code
 * from an earlier switch-off no longer applies.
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

  const siteKeys = new Set(sites.map(s => s.key));
  const assignments: AutoCheckInAssignment[] = assignmentRows
    .map(r => ({
      id: r.id,
      siteKey: `${r.ref_type}:${r.ref_id}`,
      assignedDate: r.assigned_date,
      sortKey: r.sort_key,
      refId: r.ref_id,
      refType: r.ref_type,
    }))
    .filter(a => siteKeys.has(a.siteKey));

  return { workerId, sites, assignments };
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
 * Sends the worker's upcoming sites to the native code, or switches auto check-in off there.
 * Offline it reuses the last list it fetched. Pass force after the setting changed.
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

    if (!(await isEnabled(workerId))) {
      await BackgroundLocation.stopGeofenceMonitoring();
      lastRefresh = { workerId, at: Date.now() };
      return;
    }

    // Permissions can be taken away in the settings at any time. Without them it can't work.
    const permissions = await getAutoCheckInPermissions(false);
    if (!permissions.location || !permissions.notifications) {
      await turnOffForMissingPermissions(workerId);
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

    let usedSites: string[];
    try {
      usedSites = await sitesWithSessionToday(workerId, snapshot.assignments, online);
    } catch {
      usedSites = await sitesWithSessionToday(workerId, snapshot.assignments, false);
    }

    // Signed out, switched off or another worker signed in meanwhile: don't switch it back on.
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id !== workerId || generation !== startedGeneration) return;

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
    if (online) lastRefresh = { workerId, at: Date.now() };
  } catch (err) {
    console.warn('autoCheckIn: could not refresh sites:', err);
  }
}

/** Switches auto check-in off on this phone (setting turned off, or signing out). */
export async function disableAutoCheckIn(): Promise<void> {
  generation++;
  lastRefresh = null;
  if (Platform.OS === 'web') return;
  try {
    await BackgroundLocation.stopGeofenceMonitoring();
    await AsyncStorage.removeItem(SITES_CACHE_KEY);
  } catch (err) {
    console.warn('autoCheckIn: could not switch off:', err);
  }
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
      } else if (!local.end_time) {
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
    });
  } catch (err) {
    console.warn('autoCheckIn: could not send notification texts:', err);
  }
}
