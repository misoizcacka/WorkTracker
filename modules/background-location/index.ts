import BackgroundLocationModule from './src/BackgroundLocationModule';
import { AutoCheckInStatus, AutoCheckOutStatus } from './src/AutoCheckInStatus';
import type { LocationDiagnostics, AutoCheckInEvent, NativeAutoCheckIn, NativeAutoCheckOut } from './src/BackgroundLocationModule';
export type { LocationDiagnostics, AutoCheckInEvent, NativeAutoCheckIn, NativeAutoCheckOut };
export { AutoCheckInStatus, AutoCheckOutStatus };

export interface GeofenceAssignment {
  id: string;
  latitude: number;
  longitude: number;
  radius: number;
  type: 'project' | 'common_location';
  status: 'active' | 'next' | 'pending' | 'completed'; // Include all possible statuses from frontend
}

export function start(
  workerId: string,
  assignmentId: string,
  companyId: string,
  supabaseConfig: string,
  deviceToken: string,
  deviceSecret: string,
  geofenceAssignments: string,
  /** Work session ID. Native code uses it to tell a new check-in from the same shift resuming. */
  sessionId: string = '',
  locationName: string = '',
  accessToken: string = ''
): Promise<void> {
    // sessionId travels inside the config JSON: Expo's Kotlin AsyncFunction can't take another argument.
    const config = { ...JSON.parse(supabaseConfig), locationName, accessToken, sessionId };

    try {
        return BackgroundLocationModule.start(
          workerId,
          assignmentId,
          companyId,
          JSON.stringify(config),
          deviceToken,
          deviceSecret,
          geofenceAssignments
        );
    } catch (e) {
        console.error("JS BackgroundLocation.start: Error calling native module:", e);
        throw e;
    }
}

export function stop(): Promise<void> {
    return BackgroundLocationModule.stop();
}

/**
 * Break: stop recording location but keep the session open. Resolves false if no session is
 * tracked (and on web, where nothing is tracked).
 */
export function pause(): Promise<boolean> {
    return BackgroundLocationModule.pause?.() ?? Promise.resolve(false);
}

/** End of a break: record location again for the same session. */
export function resume(): Promise<boolean> {
    return BackgroundLocationModule.resume?.() ?? Promise.resolve(false);
}

/** True while the tracked session is on a break. */
export function isPaused(): Promise<boolean> {
    return BackgroundLocationModule.isPaused?.() ?? Promise.resolve(false);
}

export function flushPendingEvents(supabaseUrl?: string, supabaseKey?: string): Promise<number> {
    return BackgroundLocationModule.flushPendingEvents?.(supabaseUrl, supabaseKey) ?? Promise.resolve(0);
}

/**
 * Number of native rows the server has not accepted or permanently rejected yet, across all
 * queues (location events, auto check-ins, auto check-outs). 0 on web.
 */
export function getUnsentCount(): Promise<number> {
    return BackgroundLocationModule.getUnsentCount?.() ?? Promise.resolve(0);
}

/**
 * Sign-out: stops tracking and auto check-in, cancels native background work, and deletes all
 * local native data (queues, configs, device credentials, log files). Call only after
 * getUnsentCount() resolved to 0. Never rejects because something is already empty.
 */
export function signOutCleanup(): Promise<void> {
    return BackgroundLocationModule.signOutCleanup?.() ?? Promise.resolve();
}

export function requestWhenInUseAuthorization(): Promise<void> {
    return BackgroundLocationModule.requestWhenInUseAuthorization();
}

export function requestAlwaysAuthorization(): Promise<void> {
    return BackgroundLocationModule.requestAlwaysAuthorization();
}

export function getAuthorizationStatus(): Promise<string> {
    return BackgroundLocationModule.getAuthorizationStatus();
}

export function getDiagnostics(): Promise<LocationDiagnostics> {
    return BackgroundLocationModule.getDiagnostics();
}

// === File Logging Functions ===

export interface LogStats {
  current_size_bytes: number;
  old_size_bytes: number;
  total_size_bytes: number;
  current_size_mb: string;
  total_size_mb: string;
  line_count: number;
  max_size_mb: string;
}

/**
 * Export all logs as a string (current + old rotated logs)
 */
export function exportLogs(): Promise<string> {
    return BackgroundLocationModule.exportLogs?.() ?? Promise.resolve('');
}

/**
 * Get recent logs (last N lines, default 100)
 */
export function getRecentLogs(lines: number = 100): Promise<string> {
    return BackgroundLocationModule.getRecentLogs?.(lines) ?? Promise.resolve('');
}

/**
 * Clear all logs
 */
export function clearLogs(): Promise<void> {
    return BackgroundLocationModule.clearLogs?.() ?? Promise.resolve();
}

/**
 * Delete local location data that already reached the server (sent or rejected events,
 * finished auto check-ins/outs). Unsent data is always kept.
 * olderThanDays = 0 removes all sent data and the stored auto check-in sites (sign-out).
 * Resolves to the number of deleted rows (0 on web).
 */
export function purgeLocalData(olderThanDays: number): Promise<number> {
    return BackgroundLocationModule.purgeLocalData?.(olderThanDays) ?? Promise.resolve(0);
}

/**
 * Get log file statistics
 */
export function getLogStats(): Promise<LogStats> {
    return BackgroundLocationModule.getLogStats?.() ?? Promise.resolve({
        current_size_bytes: 0,
        old_size_bytes: 0,
        total_size_bytes: 0,
        current_size_mb: '0',
        total_size_mb: '0',
        line_count: 0,
        max_size_mb: '0'
    });
}

// === Battery Optimization Functions ===

/**
 * Check if battery optimization is disabled for this app
 * Returns true if disabled (good for tracking) or if device doesn't support battery optimization
 */
export function isBatteryOptimizationDisabled(): boolean {
    return BackgroundLocationModule.isBatteryOptimizationDisabled?.() ?? true;
}

/**
 * Get device manufacturer (e.g., 'samsung', 'xiaomi', 'Google')
 */
export function getDeviceManufacturer(): string {
    return BackgroundLocationModule.getDeviceManufacturer?.() ?? 'unknown';
}

/**
 * Open battery optimization settings for this app
 * Returns true if settings were opened, false if not supported
 */
export function openBatteryOptimizationSettings(): Promise<boolean> {
    return BackgroundLocationModule.openBatteryOptimizationSettings?.() ?? Promise.resolve(false);
}

// === Automatic check-in ===
// Runs in native code (geofences), so it works with the app closed or swiped away.
// See AutoCheckInManager.kt / AutoCheckInManager.swift.

/** A work site from the worker's upcoming assignments. One geofence per site. */
export interface AutoCheckInSite {
  key: string; // 'project:<uuid>' or 'common_location:<uuid>'
  latitude: number;
  longitude: number;
  radius: number;
  name: string | null;
}

/** One assignment. Native code picks today's assignment for the site the worker is at. */
export interface AutoCheckInAssignment {
  id: string;
  siteKey: string;
  assignedDate: string; // YYYY-MM-DD, the worker's local day
  sortKey: string;
  refId: string;
  refType: 'project' | 'common_location';
}

export interface AutoCheckInConfig {
  workerId: string;
  companyId: string;
  supabaseUrl: string;
  supabaseKey: string;
  // Stored by native code in secure storage only (Keychain / encrypted prefs), never in settings.
  deviceToken: string;
  deviceSecret: string;
  sites: AutoCheckInSite[];
  assignments: AutoCheckInAssignment[];
  /** The app's local date when this config was built (YYYY-MM-DD). */
  today: string;
  /** Sites that already had a session today (manual or auto). No auto check-in there today. */
  sitesWithSessionToday: string[];
}

/** Turns automatic check-in on (or refreshes its sites). Safe to call repeatedly. */
export function startGeofenceMonitoring(config: AutoCheckInConfig): Promise<void> {
    return BackgroundLocationModule.startGeofenceMonitoring?.(JSON.stringify(config)) ?? Promise.resolve();
}

/** Turns automatic check-in off. Check-ins already queued offline still upload. */
export function stopGeofenceMonitoring(): Promise<void> {
    return BackgroundLocationModule.stopGeofenceMonitoring?.() ?? Promise.resolve();
}

export function isGeofenceMonitoringActive(): Promise<boolean> {
    return BackgroundLocationModule.isGeofenceMonitoringActive?.() ?? Promise.resolve(false);
}

/**
 * Native notification texts in the app's language. Templates may contain {{name}} and {{time}},
 * which native code fills in.
 */
export interface NativeStrings {
  workingAt: string;
  sessionActive: string;
  trackingActive: string;
  autoCheckedInTitle: string;
  autoCheckedInBody: string;
  autoCheckInFailedTitle: string;
  autoCheckInFailedBody: string;
  autoCheckInChannel: string;
  autoCheckInVerifying: string;
  autoCheckInOpenSessionTitle: string;
  autoCheckInOpenSessionBody: string;
  autoCheckInDisabledTitle: string;
  autoCheckInDisabledBody: string;
  autoCheckedOutTitle: string;
  autoCheckedOutBody: string;
  autoCheckOutFailedTitle: string;
  autoCheckOutFailedBody: string;
}

export function setLocalizedStrings(strings: NativeStrings): Promise<void> {
    return BackgroundLocationModule.setLocalizedStrings?.(JSON.stringify(strings)) ?? Promise.resolve();
}

/**
 * Called when native code checks in automatically ("checked_in") and when the server answers the
 * upload ("synced", "already_checked_in", "rejected"). Only fires while the app is running.
 */
export function addAutoCheckInListener(listener: (event: AutoCheckInEvent) => void): { remove: () => void } {
    return BackgroundLocationModule.addListener?.('onAutoCheckIn', listener) ?? { remove: () => {} };
}

/** Auto check-ins whose status the app hasn't acknowledged yet. */
export function getAutoCheckIns(): Promise<NativeAutoCheckIn[]> {
    return BackgroundLocationModule.getAutoCheckIns?.() ?? Promise.resolve([]);
}

/** Marks statuses as seen by the app, so getAutoCheckIns() stops returning them. */
export function ackAutoCheckIns(items: { id: string; status: number }[]): Promise<void> {
    if (items.length === 0) return Promise.resolve();
    return BackgroundLocationModule.ackAutoCheckIns?.(JSON.stringify(items)) ?? Promise.resolve();
}

/** Cancels a queued auto check-in. False if it already reached the server (or doesn't exist). */
export function cancelAutoCheckIn(id: string): Promise<boolean> {
    return BackgroundLocationModule.cancelAutoCheckIn?.(id) ?? Promise.resolve(false);
}

/**
 * Why native code switched auto check-in off by itself ("location" | "notifications"), or null.
 * While set, startGeofenceMonitoring() doesn't switch it back on.
 */
export function getAutoCheckInDisabledReason(): Promise<string | null> {
    return BackgroundLocationModule.getAutoCheckInDisabledReason?.() ?? Promise.resolve(null);
}

/** Clears that reason; call only when the worker switches auto check-in on again. */
export function clearAutoCheckInDisabledReason(): Promise<void> {
    return BackgroundLocationModule.clearAutoCheckInDisabledReason?.() ?? Promise.resolve();
}

// === Automatic check-out ===
// Native session tracking checks the worker out after they left the last site of the day for
// 5 minutes. See AUTO_CHECKIN.md, "Automatic check-out".

/** The last site of one day's assignment list. */
export interface AutoCheckOutSite {
  assignedDate: string; // YYYY-MM-DD
  assignmentId: string;
  siteKey: string;
  latitude: number;
  longitude: number;
  radius: number;
  name: string | null;
}

export type AutoCheckOutConfig =
  | {
      enabled: true;
      workerId: string;
      supabaseUrl: string;
      supabaseKey: string;
      // Stored by native code in secure storage only (Keychain / encrypted prefs), never in settings.
      deviceToken: string;
      deviceSecret: string;
      /** One entry per day: the last assignment of that day, if its site has a location. */
      lastSites: AutoCheckOutSite[];
    }
  | { enabled: false };

/** Turns automatic check-out on (or refreshes its sites) or off. Queued check-outs still upload. */
export function setAutoCheckOutConfig(config: AutoCheckOutConfig): Promise<void> {
    return BackgroundLocationModule.setAutoCheckOutConfig?.(JSON.stringify(config)) ?? Promise.resolve();
}

/** Automatic check-outs whose status the app hasn't acknowledged yet. */
export function getAutoCheckOuts(): Promise<NativeAutoCheckOut[]> {
    return BackgroundLocationModule.getAutoCheckOuts?.() ?? Promise.resolve([]);
}

/** Marks statuses as seen by the app, so getAutoCheckOuts() stops returning them. */
export function ackAutoCheckOuts(items: { sessionId: string; status: number }[]): Promise<void> {
    if (items.length === 0) return Promise.resolve();
    return BackgroundLocationModule.ackAutoCheckOuts?.(JSON.stringify(items)) ?? Promise.resolve();
}
