import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import moment from 'moment';
import type { TFunction } from 'i18next';
import * as BackgroundLocation from 'background-location';
import type { AutoCheckInAssignment, AutoCheckInSite } from 'background-location';
import { supabase } from './supabase';

/**
 * Automatic check-in is done by the native code (geofences), so it works with the app closed.
 * The app only hands it the worker's upcoming sites and assignments. Call refreshAutoCheckIn()
 * when the app opens or comes to the foreground and after the setting changes.
 */

export const AUTO_CHECKIN_STORAGE_KEY = 'auto_checkin_enabled';

/** Sites from this many days of assignments are watched (iOS allows 20 regions in total). */
const DAYS_AHEAD = 7;
/** Same default the app uses for sites without their own radius. */
const DEFAULT_RADIUS = 150;

export interface AutoCheckInIdentity {
  workerId: string;
  companyId: string;
  deviceToken: string | null;
  deviceSecret: string | null;
}

/**
 * The setting as stored for this worker. The server value wins when we can reach it, so a
 * different worker signing in on the same phone never inherits it.
 */
async function isEnabled(workerId: string): Promise<boolean> {
  try {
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

/**
 * Sends the worker's upcoming sites to the native code, or switches auto check-in off there.
 * Offline, the native code keeps the last list it got.
 */
export async function refreshAutoCheckIn({ workerId, companyId, deviceToken, deviceSecret }: AutoCheckInIdentity): Promise<void> {
  if (Platform.OS === 'web') return;

  if (!(await isEnabled(workerId))) {
    await BackgroundLocation.stopGeofenceMonitoring();
    return;
  }

  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey || !deviceToken || !deviceSecret) {
    console.warn('autoCheckIn: missing Supabase config or device credentials, not refreshing.');
    return;
  }

  try {
    const from = moment().format('YYYY-MM-DD');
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

    await BackgroundLocation.startGeofenceMonitoring({
      workerId,
      companyId,
      supabaseUrl,
      supabaseKey,
      deviceToken,
      deviceSecret,
      sites,
      assignments,
    });
  } catch (err) {
    // Offline or a failed query: the native code keeps the list it already has.
    console.warn('autoCheckIn: could not refresh sites:', err);
  }
}

/** Switches auto check-in off on this phone (setting turned off, or signing out). */
export async function disableAutoCheckIn(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await BackgroundLocation.stopGeofenceMonitoring();
  } catch (err) {
    console.warn('autoCheckIn: could not switch off:', err);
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
    });
  } catch (err) {
    console.warn('autoCheckIn: could not send notification texts:', err);
  }
}
