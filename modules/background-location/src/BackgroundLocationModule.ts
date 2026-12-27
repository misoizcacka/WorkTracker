import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

interface BackgroundLocationModule {
  start: (
    workerId: string,
    assignmentId: string,
    companyId: string,
    supabaseConfig: string,
    deviceToken: string,
    deviceSecret: string,
    geofenceAssignments: string
  ) => Promise<void>;
  stop: () => Promise<void>;
  flushPendingEvents: (supabaseUrl?: string, supabaseKey?: string) => Promise<number>;
  // Rows not yet accepted or permanently rejected by the server (all native queues)
  getUnsentCount?: () => Promise<number>;
  // Sign-out: stop everything and delete all native local data (only after getUnsentCount() === 0)
  signOutCleanup?: () => Promise<void>;
  requestWhenInUseAuthorization: () => Promise<void>;
  requestAlwaysAuthorization: () => Promise<void>;
  getAuthorizationStatus: () => Promise<string>;
  getDiagnostics: () => Promise<LocationDiagnostics>;
  exportLogs?: () => Promise<string>;
  getRecentLogs?: (lines: number) => Promise<string>;
  clearLogs?: () => Promise<void>;
  pause?: () => Promise<boolean>;
  resume?: () => Promise<boolean>;
  isPaused?: () => Promise<boolean>;
  purgeLocalData?: (olderThanDays: number) => Promise<number>;
  getLogStats?: () => Promise<any>;
  isBatteryOptimizationDisabled?: () => boolean;
  getDeviceManufacturer?: () => string;
  openBatteryOptimizationSettings?: () => Promise<boolean>;
  // Automatic check-in (native geofences, works with the app closed)
  startGeofenceMonitoring?: (configJson: string) => Promise<void>;
  stopGeofenceMonitoring?: () => Promise<void>;
  isGeofenceMonitoringActive?: () => Promise<boolean>;
  // Notification texts in the app's language
  setLocalizedStrings?: (stringsJson: string) => Promise<void>;
  // Handoff of native auto check-ins to the app (see AUTO_CHECKIN.md)
  getAutoCheckIns?: () => Promise<NativeAutoCheckIn[]>;
  ackAutoCheckIns?: (json: string) => Promise<void>;
  cancelAutoCheckIn?: (id: string) => Promise<boolean>;
  getAutoCheckInDisabledReason?: () => Promise<string | null>;
  clearAutoCheckInDisabledReason?: () => Promise<void>;
  // Automatic check-out (see AUTO_CHECKIN.md, "Automatic check-out")
  setAutoCheckOutConfig?: (configJson: string) => Promise<void>;
  getAutoCheckOuts?: () => Promise<NativeAutoCheckOut[]>;
  ackAutoCheckOuts?: (json: string) => Promise<void>;
  // Expo native modules are event emitters ("onAutoCheckIn")
  addListener?: (eventName: 'onAutoCheckIn', listener: (event: AutoCheckInEvent) => void) => { remove: () => void };
}

export interface AutoCheckInEvent {
  sessionId: string;
  status: 'checked_in' | 'synced' | 'already_checked_in' | 'open_session_earlier' | 'rejected'
    | 'disabled_permissions' | 'session_ended'
    // Automatic check-out
    | 'checked_out' | 'checkout_synced' | 'checkout_already_ended' | 'checkout_rejected';
}

/** One automatic check-out as kept by the native code (returned by getAutoCheckOuts). */
export interface NativeAutoCheckOut {
  sessionId: string;
  status: number; // AutoCheckOutStatus
  workerId: string;
  assignmentId: string;
  endTime: string; // ISO-8601 UTC
}

/** Native auto check-in status. See AUTO_CHECKIN.md. */
export { AutoCheckInStatus, AutoCheckOutStatus } from './AutoCheckInStatus';

/** One auto check-in as kept by the native code (returned by getAutoCheckIns). */
export interface NativeAutoCheckIn {
  id: string;
  status: number;
  workerId: string;
  companyId: string;
  assignmentId: string;
  siteKey: string;
  localDate: string;
  startTime: string;
  assignedDate: string;
  sortKey: string;
  refId: string;
  refType: string;
  ended: number;
}

export interface LocationDiagnostics {
  serviceRunning: boolean;
  workManagerState: string;           // Android: RUNNING|ENQUEUED|SUCCEEDED|NOT_SCHEDULED  iOS: SCHEDULED|NOT_SCHEDULED
  trackingMode: string;               // ACTIVE | PASSIVE
  geofenceCount: number;
  lastLatitude: number;
  lastLongitude: number;
  lastLocationAgeSeconds: number;     // -1 if never
  lastLocationAccuracyMeters: number; // -1 if unknown (always -1 on iOS)
  hasActiveSession: boolean;
  workerId: string;
  assignmentId: string;
  unsyncedNativeEventCount: number;
  // iOS-only (present on iOS, absent on Android — treat as optional)
  monitoredRegionCount?: number;      // Number of CLRegions currently monitored
  authorizationStatus?: string;       // CLAuthorizationStatus as string
  trackingGapSeconds?: number;        // Seconds since last live location tick; > 600 = gap detected
  autoCheckInInProgress?: boolean;    // Native code is confirming an arrival (automatic check-in)
  autoCheckOutPending?: boolean;      // The worker left the day's last site; waiting out the 5 minutes
}

let BackgroundLocationModule: BackgroundLocationModule;

try {
  BackgroundLocationModule = requireNativeModule<BackgroundLocationModule>('BackgroundLocation');
} catch (error) {
  console.warn('Native BackgroundLocation module not found, using mock implementation. This is expected in Expo Go or web.');
  
  // Mock implementation for development/iOS without native code
  BackgroundLocationModule = {
    start: async (...args) => {
      console.log('[MOCK] BackgroundLocation.start called with:', args);
      return Promise.resolve();
    },
    stop: async () => {
      console.log('[MOCK] BackgroundLocation.stop called');
      return Promise.resolve();
    },
    flushPendingEvents: async (supabaseUrl?: string, supabaseKey?: string) => {
      console.log('[MOCK] BackgroundLocation.flushPendingEvents called');
      return Promise.resolve(0);
    },
    requestWhenInUseAuthorization: async () => {
      console.log('[MOCK] BackgroundLocation.requestWhenInUseAuthorization called');
      return Promise.resolve();
    },
    requestAlwaysAuthorization: async () => {
      console.log('[MOCK] BackgroundLocation.requestAlwaysAuthorization called');
      return Promise.resolve();
    },
    getAuthorizationStatus: async () => {
      console.log('[MOCK] BackgroundLocation.getAuthorizationStatus called');
      return 'unknown';
    },
    getDiagnostics: async () => {
      console.log('[MOCK] BackgroundLocation.getDiagnostics called');
      return {
        serviceRunning: false,
        workManagerState: 'NOT_SCHEDULED',
        trackingMode: 'ACTIVE',
        geofenceCount: 0,
        lastLatitude: 0,
        lastLongitude: 0,
        lastLocationAgeSeconds: -1,
        lastLocationAccuracyMeters: -1,
        hasActiveSession: false,
        workerId: '',
        assignmentId: '',
        unsyncedNativeEventCount: 0,
        monitoredRegionCount: 0,
        authorizationStatus: 'unknown',
      };
    },
  };
}

export default BackgroundLocationModule;
