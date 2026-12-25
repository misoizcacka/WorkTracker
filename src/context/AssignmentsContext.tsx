import React, { useState, useContext, useCallback, useMemo, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { supabase } from '../utils/supabase';
import {
  Project,
  ProcessedAssignmentStep,
  CommonLocation,
  AssignmentRecord,
  WorkSession,
} from '../types';
import {
  fetchAssignmentsForWorkers,
  insertAssignment,
  updateAssignment,
  deleteAssignment,
} from '../services/workerAssignments';
import { fetchCommonLocations } from '../services/commonLocations';
import {
  fetchActiveWorkSession,
  insertWorkSession,
  endWorkSession as endWorkSessionService,
  updateWorkSessionAssignment as updateWorkSessionAssignmentService,
  fetchWorkSessionsByDate,
  upsertWorkSessions,
} from '../services/workSessions';
import {
  fetchLocationEventsForWorkerInRange,
  upsertLocationEvents,
} from '../services/locationEvents';
import { useSession } from '~/context/AuthContext';
import { useProjects } from '~/context/ProjectsContext';

import {
  getDb,
  insertLocalAssignment, getLocalAssignments,
  insertLocalWorkSession, updateLocalWorkSession,
  insertLocalLocationEvent, getUnsyncedLocationEvents, markLocationEventsAsSynced, deleteSentLocationEvents,
  saveLocalSessionBreak, getLocalSessionBreaks, getUnsyncedSessionBreaks, markSessionBreaksSynced, deleteSyncedSessionBreaks,
  type LocalSessionBreak,
  getLocalWorkSessions,
  getLocalActiveWorkSession,
  getUnsyncedWorkSessions,
  markWorkSessionsAsSynced,
  getAutoCheckInMirrorStatus,
  getUnsyncedLocalWorkSessions,
  getLocalWorkSessionById,
  setAutoCheckInMirror,
} from '~/db/database';
import { importAutoCheckIns, importAutoCheckOuts, hasPendingAutoCheckOut, APP_TAKEN_OVER, applyNativeAutoCheckInDisable } from '~/utils/autoCheckIn';
import Toast from 'react-native-toast-message';
import i18n from '~/i18n';
import { AutoCheckInStatus } from 'background-location';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import * as SQLite from 'expo-sqlite'; // Import SQLite for typing (though no longer SQLiteTransaction)
import AsyncStorage from '@react-native-async-storage/async-storage'; // Import AsyncStorage
import moment from 'moment';
import { v4 as randomUUID } from 'uuid';
import {
  AssignmentGeofenceTarget,
  deriveMissingGeofenceEvents,
} from '~/utils/locationEventReconciliation';
import * as BackgroundLocation from 'background-location';

export type AssignmentStatus = 'active' | 'completed' | 'next' | 'pending';

export type ProcessedAssignmentStepWithStatus = ProcessedAssignmentStep & {
  status: AssignmentStatus;
};

interface AssignmentsContextType {
  processedAssignments: Record<string, ProcessedAssignmentStepWithStatus[]>;
  assignments: AssignmentRecord[];
  commonLocations: CommonLocation[];
  isLoading: boolean;
  error: string | null;
  loadAssignmentsForDate: (date: string, workerIds: string[], forceFetchFromSupabase?: boolean) => Promise<void>;
  loadWorkSessionsForDate: (date: string, workerId: string) => Promise<void>;
  loadCommonLocations: () => Promise<void>;
  clearAssignments: () => void;
  insertAssignmentStep: (
    record: Omit<AssignmentRecord, 'id' | 'created_at' | 'created_by' | 'company_id'>
  ) => Promise<void>;
  updateAssignmentSortKey: (id: string, newSortKey: string) => Promise<void>;
  deleteAssignmentStep: (id: string) => Promise<void>;
  moveAssignmentBetweenWorkers: (
    id: string,
    newWorkerId: string,
    newSortKey: string
  ) => Promise<void>;
  updateAssignmentStartTime: (id: string, startTime: string | null) => Promise<void>;
  
  // Work Session Management
  activeWorkSession: WorkSession | null;
  loadedWorkSessions: WorkSession[];
  startWorkSession: (assignmentId: string, location: { latitude: number; longitude: number }) => Promise<void>;
  endWorkSession: (sessionId: string, location: { latitude: number; longitude: number }, breakMinutes: number) => Promise<void>;
  updateWorkSessionAssignment: (sessionId: string, newAssignmentId: string) => Promise<void>;

  // Breaks (break button). Location is not recorded while a break is open.
  activeBreaks: LocalSessionBreak[];
  breaksLoaded: boolean;
  isOnBreak: boolean;
  startBreak: () => Promise<void>;
  endBreak: () => Promise<void>;

  // Offline-First
  syncLocalChanges: () => Promise<void>;
  isOffline: boolean;
  isSyncingToCloud: boolean;
  lastCheckoutAssignmentId: string | null; // New prop
}

export const AssignmentsContext = React.createContext<AssignmentsContextType | null>(null);

export function useAssignments() {
  const context = useContext(AssignmentsContext);
  if (!context) {
    throw new Error('useAssignments must be used within an AssignmentsProvider');
  }
  return context;
}

const PAGE_SIZE = 50;

export function AssignmentsProvider({ children }: { children: React.ReactNode }) {
  const { user, userCompanyId, userRole } = useSession()!;
  const { projects: allProjects } = useProjects()!;

  const [assignments, setAssignments] = useState<AssignmentRecord[]>([]);
  const [commonLocations, setCommonLocations] = useState<CommonLocation[]>([]);
  // Latest values for callbacks registered once (the auto check-in listener looks up site names).
  const siteLookupRef = useRef({ assignments, allProjects, commonLocations });
  siteLookupRef.current = { assignments, allProjects, commonLocations };
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isOffline, setIsOffline] = useState(false);
  const [isOfflineInitialised, setIsOfflineInitialised] = useState(false);

  const [activeWorkSession, setActiveWorkSessionState] = useState<WorkSession | null>(null);
  // Updated together with the state (not in an effect), so async checks such as
  // stopStaleNativeTracking see a check-in the moment it happens. Screen effects (e.g. the one
  // that calls BackgroundLocation.start) run before this provider's effects, so an effect-synced
  // ref could lag behind a native start.
  const activeWorkSessionRef = useRef<WorkSession | null>(null);
  const setActiveWorkSession = useCallback((session: WorkSession | null) => {
    activeWorkSessionRef.current = session;
    setActiveWorkSessionState(session);
  }, []);
  const [loadedWorkSessions, setLoadedWorkSessions] = useState<WorkSession[]>([]);
  const loadingDates = useRef(new Set<string>());
  const isSyncing = useRef(false);
  const [isSyncingToCloud, setIsSyncingToCloud] = useState(false);
  const [lastCompletedSortKey, setLastCompletedSortKey] = useState<string | null>(null);
  const [lastCheckoutAssignmentId, setLastCheckoutAssignmentId] = useState<string | null>(null);
  const [lastCheckoutDate, setLastCheckoutDate] = useState<string | null>(null); // YYYY-MM-DD
  const [currentGeofenceAssignmentId, setCurrentGeofenceAssignmentId] = useState<string | null>(null); // Assignment worker is currently inside
  

  const COMMON_LOCATIONS_CACHE_KEY = 'cached_common_locations';

  const loadCommonLocations = useCallback(async () => {
    setIsLoading(true);
    // Seed from cache immediately so assignments resolve names/coords before fetch
    try {
      const cached = await AsyncStorage.getItem(COMMON_LOCATIONS_CACHE_KEY);
      if (cached) setCommonLocations(JSON.parse(cached));
    } catch {}

    try {
      const data = await fetchCommonLocations();
      if (data) {
        setCommonLocations(data);
        // Save fresh data for next offline use
        try {
          await AsyncStorage.setItem(COMMON_LOCATIONS_CACHE_KEY, JSON.stringify(data));
        } catch (cacheErr) {
          console.warn('AssignmentsContext: failed to cache common locations:', cacheErr);
        }
      }
    } catch (err: any) {
      console.error("Failed to load common locations:", err);
      // Cache already applied above — no need to set error, offline is expected
    } finally {
      setIsLoading(false);
    }
  }, []);

  const buildGeofenceTargets = useCallback((assignmentRecords: AssignmentRecord[]): AssignmentGeofenceTarget[] => {
    return assignmentRecords.flatMap((assignment) => {
      if (assignment.ref_type === 'project') {
        const project = allProjects.find((item) => item.id === assignment.ref_id);
        const latitude = project?.location?.latitude;
        const longitude = project?.location?.longitude;
        if (latitude == null || longitude == null) {
          return [];
        }
        return [{
          assignmentId: assignment.id,
          latitude,
          longitude,
          radius: 150,
        }];
      }

      const commonLocation = commonLocations.find((item) => item.id === assignment.ref_id);
      if (commonLocation?.latitude == null || commonLocation?.longitude == null) {
        return [];
      }

      return [{
        assignmentId: assignment.id,
        latitude: commonLocation.latitude,
        longitude: commonLocation.longitude,
        radius: 150,
      }];
    });
  }, [allProjects, commonLocations]);

  const reconcileSessionGeofenceEvents = useCallback(async (
    session: WorkSession,
    assignmentRecords: AssignmentRecord[],
    checkoutLocation?: { latitude: number; longitude: number }
  ) => {
    if (!session.end_time) {
      return;
    }

    const geofences = buildGeofenceTargets(assignmentRecords);
    if (geofences.length === 0) {
      return;
    }

    const timelineEvents = await fetchLocationEventsForWorkerInRange(
      session.worker_id,
      session.start_time,
      session.end_time
    );

    const derivedEvents = deriveMissingGeofenceEvents({
      workerId: session.worker_id,
      companyId: session.company_id,
      geofences,
      timelineEvents,
      checkoutPoint: checkoutLocation ? {
        latitude: checkoutLocation.latitude,
        longitude: checkoutLocation.longitude,
        timestamp: session.end_time,
      } : undefined,
    });

    if (derivedEvents.length === 0) {
      return;
    }

    await upsertLocationEvents(derivedEvents);
  }, [buildGeofenceTargets]);

  const reconcileCompletedWorkerDay = useCallback(async (workerId: string, assignedDate: string) => {
    if (!userCompanyId) {
      return;
    }

    const [assignmentRecords, sessions] = await Promise.all([
      fetchAssignmentsForWorkers(userCompanyId, assignedDate, [workerId]),
      fetchWorkSessionsByDate(workerId, assignedDate),
    ]);

    const completedSessions = sessions.filter((session) => !!session.end_time);
    if (completedSessions.length === 0 || assignmentRecords.length === 0) {
      return;
    }

    for (const session of completedSessions) {
      await reconcileSessionGeofenceEvents(session, assignmentRecords);
    }
  }, [reconcileSessionGeofenceEvents, userCompanyId]);

  // Initialize SQLite DB and listen for network changes, ONLY for workers.
  // Use NetInfo.fetch() to resolve the real network state *before* the first
  // data load fires, eliminating the race where isOffline is false but we are
  // actually offline and the Supabase call fails.
  useEffect(() => {
    if (userRole !== 'worker') {
      setIsOfflineInitialised(true);
      return;
    }

    getDb(); // Initialize the DB

    let unsubscribe: (() => void) | null = null;

    NetInfo.fetch().then((state) => {
      setIsOffline(state.isConnected === false);
      setIsOfflineInitialised(true);

      // Subscribe to future changes after we have the initial state
      unsubscribe = NetInfo.addEventListener((nextState: NetInfoState) => {
        setIsOffline(nextState.isConnected === false);
      });
    });

    return () => {
      unsubscribe?.();
    };
  }, [userRole]);

  // Load common locations for ALL authenticated users (managers and workers)
  useEffect(() => {
    if (userCompanyId) {
      loadCommonLocations();
    }
  }, [userCompanyId, loadCommonLocations]);

  // Load last checkout data from AsyncStorage on mount
  useEffect(() => {
      const loadLastCheckoutData = async () => {
          const storedAssignmentId = await AsyncStorage.getItem('lastCheckoutAssignmentId');
          const storedDate = await AsyncStorage.getItem('lastCheckoutDate');
          const today = moment().format('YYYY-MM-DD');

          if (storedAssignmentId && storedDate === today) {
              setLastCheckoutAssignmentId(storedAssignmentId);
              setLastCheckoutDate(storedDate);
          } else {
              // Clear if it's a new day or no data
              await AsyncStorage.removeItem('lastCheckoutAssignmentId');
              await AsyncStorage.removeItem('lastCheckoutDate');
              setLastCheckoutAssignmentId(null);
              setLastCheckoutDate(null);
          }
      };
      loadLastCheckoutData();
  }, []);

  // Sync local changes when coming online, ONLY for workers.
  // Guard on isOfflineInitialised so this never fires before we know the real
  // network state — avoids a Supabase call when we are actually offline.
  useEffect(() => {
    if (userRole === 'worker' && isOfflineInitialised && !isOffline && userCompanyId) {
      syncLocalChanges();
    }
  }, [userRole, isOfflineInitialised, isOffline, userCompanyId]);

  // Determine the last completed sort key when loaded sessions change
  useEffect(() => {
    const completedSessions = loadedWorkSessions
      .filter(ws => ws.end_time && ws.worker_assignments?.sort_key)
      .sort((a, b) => (b.worker_assignments?.sort_key || '').localeCompare(a.worker_assignments?.sort_key || ''));

    if (completedSessions.length > 0) {
      setLastCompletedSortKey(completedSessions[0].worker_assignments!.sort_key);
    } else {
      setLastCompletedSortKey(null);
    }
  }, [loadedWorkSessions]);

  // ---------------------------------------------------------------------------
  // Breaks (break button)
  // While a break is open, native tracking is paused: no location is recorded. Breaks are
  // saved on the phone first (works offline) and uploaded once their session is on the server.
  // ---------------------------------------------------------------------------
  const [activeBreaks, setActiveBreaksState] = useState<LocalSessionBreak[]>([]);
  const [breaksLoaded, setBreaksLoaded] = useState(false);
  const activeBreaksRef = useRef<LocalSessionBreak[]>([]);
  const setActiveBreaks = useCallback((rows: LocalSessionBreak[]) => {
    activeBreaksRef.current = rows;
    setActiveBreaksState(rows);
  }, []);
  const isOnBreak = useMemo(() => activeBreaks.some(b => !b.end_time), [activeBreaks]);

  const syncSessionBreaks = useCallback(async () => {
    if (Platform.OS === 'web') return;
    const rows = await getUnsyncedSessionBreaks().catch(() => [] as LocalSessionBreak[]);
    // One by one: a break whose session is not on the server yet must not block the others.
    for (const row of rows) {
      const { synced, ...payload } = row;
      const { error } = await supabase.from('work_session_breaks').upsert(payload, { onConflict: 'id' });
      if (error) {
        console.warn(`syncSessionBreaks: break ${row.id} not uploaded yet:`, error.message);
        continue;
      }
      await markSessionBreaksSynced([row]);
    }
  }, []);

  /** Ends the open break of a session (if any) at `endIso`. */
  const closeOpenBreak = useCallback(async (sessionId: string, endIso: string) => {
    if (Platform.OS === 'web') return;
    const rows = activeWorkSessionRef.current?.id === sessionId
      ? activeBreaksRef.current
      : await getLocalSessionBreaks(sessionId).catch(() => [] as LocalSessionBreak[]);
    const open = rows.find(b => !b.end_time);
    if (!open) return;
    const closed = { ...open, end_time: endIso };
    await saveLocalSessionBreak(closed);
    if (activeWorkSessionRef.current?.id === sessionId) {
      setActiveBreaks(rows.map(b => (b.id === open.id ? closed : b)));
    }
  }, [setActiveBreaks]);

  const startBreak = useCallback(async () => {
    const session = activeWorkSessionRef.current;
    if (Platform.OS === 'web' || !session || !user?.id || !userCompanyId) return;
    if (activeBreaksRef.current.some(b => !b.end_time)) return;
    const row: LocalSessionBreak = {
      id: randomUUID(),
      session_id: session.id,
      worker_id: user.id,
      company_id: userCompanyId,
      start_time: new Date().toISOString(),
      end_time: null,
    };
    await saveLocalSessionBreak(row);
    setActiveBreaks([...activeBreaksRef.current, row]);
    try {
      await BackgroundLocation.pause();
    } catch (err) {
      console.warn('startBreak: pausing tracking failed:', err);
    }
    if (!isOffline) syncSessionBreaks().catch(() => {});
  }, [user?.id, userCompanyId, isOffline, setActiveBreaks, syncSessionBreaks]);

  const endBreak = useCallback(async () => {
    const session = activeWorkSessionRef.current;
    if (Platform.OS === 'web' || !session) return;
    await closeOpenBreak(session.id, new Date().toISOString());
    try {
      await BackgroundLocation.resume();
    } catch (err) {
      console.warn('endBreak: resuming tracking failed:', err);
    }
    if (!isOffline) syncSessionBreaks().catch(() => {});
  }, [isOffline, closeOpenBreak, syncSessionBreaks]);

  // Load the active session's breaks: from the phone, or from the server if the phone has
  // none (e.g. the app was reinstalled during a session).
  useEffect(() => {
    let cancelled = false;
    const sessionId = activeWorkSession?.id;
    if (!sessionId || Platform.OS === 'web') {
      setActiveBreaks([]);
      setBreaksLoaded(!sessionId);
      return;
    }
    setBreaksLoaded(false);
    (async () => {
      let rows = await getLocalSessionBreaks(sessionId).catch(() => [] as LocalSessionBreak[]);
      if (rows.length === 0 && !isOffline) {
        const { data } = await supabase
          .from('work_session_breaks')
          .select('id, session_id, worker_id, company_id, start_time, end_time')
          .eq('session_id', sessionId)
          .order('start_time', { ascending: true });
        if (data && data.length > 0) {
          for (const r of data) await saveLocalSessionBreak(r as LocalSessionBreak, true);
          rows = data as LocalSessionBreak[];
        }
      }
      if (!cancelled) {
        setActiveBreaks(rows);
        setBreaksLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWorkSession?.id]);

  // Keep native tracking in line with the break state (e.g. after the app was killed or reinstalled).
  useEffect(() => {
    if (Platform.OS === 'web' || !activeWorkSession?.id || !breaksLoaded) return;
    BackgroundLocation.isPaused().then(paused => {
      if (isOnBreak && !paused) BackgroundLocation.pause().catch(() => {});
      if (!isOnBreak && paused) BackgroundLocation.resume().catch(() => {});
    }).catch(() => {});
  }, [activeWorkSession?.id, breaksLoaded, isOnBreak]);

  const syncLocalChanges = useCallback(async () => {
    if (!userCompanyId) return;
    if (isSyncing.current) return;
    isSyncing.current = true;
    setIsSyncingToCloud(true);
    console.log("Attempting to sync local changes...");

    // Flush any events the native background service wrote to its own SQLite while offline.
    // Pass the Supabase URL/key directly — after checkout, SharedPrefs are cleared so the
    // native module can't read them from prefs. JS env vars are always available.
    try {
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      const flushed = await BackgroundLocation.flushPendingEvents(supabaseUrl, supabaseKey);
      if (flushed > 0) {
        console.log(`Flushed ${flushed} pending native location events to Supabase.`);
      }
    } catch (flushErr) {
      console.warn('syncLocalChanges: native flush failed (non-fatal):', flushErr);
    }

    // Copy native auto check-ins and check-outs (and their upload results) into the local DB before
    // syncing it.
    if (user?.id) {
      await importAutoCheckIns(user.id);
      await importAutoCheckOuts(user.id);
    }

    // Sync Location Events — isolated so a failure doesn't block work session sync
    try {
      const unsyncedEvents = await getUnsyncedLocationEvents();
      if (unsyncedEvents.length > 0) {
        // Filter out events that happened after a session was remotely ended
        // (we'll check this after syncing sessions)
        const eventsToSync = unsyncedEvents
          .filter(event => event.id && event.timestamp && event.company_id && event.worker_id && event.assignment_id)
          .map(({ id, timestamp, company_id, worker_id, assignment_id, type, latitude, longitude, notes }) => ({
            id, created_at: timestamp, company_id, worker_id, assignment_id, type, latitude, longitude, notes,
          }));
        
        // Check if any events belong to a session that was remotely ended
        if (eventsToSync.length > 0 && activeWorkSession) {
          // Fetch the current session from server to see if it was ended
          const { data: serverSession } = await supabase
            .from('work_sessions')
            .select('id, end_time')
            .eq('id', activeWorkSession.id)
            .single();
          
          if (serverSession?.end_time) {
            // Manager ended the session - filter out events after that time
            const managerCheckoutTime = new Date(serverSession.end_time).getTime();
            const validEvents = eventsToSync.filter(event => 
              new Date(event.created_at).getTime() <= managerCheckoutTime
            );
            const droppedCount = eventsToSync.length - validEvents.length;
            if (droppedCount > 0) {
              console.log(`Dropped ${droppedCount} location events after remote checkout`);
              // Mark dropped events as synced so we don't try again
              const droppedIds = eventsToSync
                .filter(e => new Date(e.created_at).getTime() > managerCheckoutTime)
                .map(e => e.id);
              await markLocationEventsAsSynced(droppedIds);
            }
            if (validEvents.length > 0) {
              await upsertLocationEvents(validEvents);
              await markLocationEventsAsSynced(validEvents.map(e => e.id));
              console.log(`Synced ${validEvents.length} valid location events.`);
            }
          } else {
            // Session not remotely ended, sync all events
            await upsertLocationEvents(eventsToSync);
            await markLocationEventsAsSynced(eventsToSync.map(e => e.id));
            console.log(`Synced ${eventsToSync.length} local location events.`);
          }
        } else if (eventsToSync.length > 0) {
          // No active session, just sync
          await upsertLocationEvents(eventsToSync);
          await markLocationEventsAsSynced(eventsToSync.map(e => e.id));
          console.log(`Synced ${eventsToSync.length} local location events.`);
        }
      }
    } catch (err) {
      console.error("Error syncing location events (work session sync will still proceed):", err);
    }

    // The server has the sent points; the phone keeps them 7 days at most.
    try {
      await deleteSentLocationEvents(7);
      await BackgroundLocation.purgeLocalData(7);
    } catch (purgeErr) {
      console.warn('syncLocalChanges: local location cleanup failed (non-fatal):', purgeErr);
    }

    // Sync Work Sessions — isolated separately
    try {
      const unsyncedWorkSessions = await getUnsyncedWorkSessions();
      if (unsyncedWorkSessions.length > 0) {
        // Before upserting, check if the server already ended any of these sessions
        // (manager may have hit "END" while the worker was offline).
        // In that case: keep whichever end_time is earlier, but always preserve the
        // worker's total_break_minutes since the manager's remote checkout doesn't set it.
        const sessionIds = unsyncedWorkSessions.map(ws => ws.id);
        const { data: serverSessions } = await supabase
          .from('work_sessions')
          .select('id, end_time, total_break_minutes')
          .in('id', sessionIds);

        const serverMap: Record<string, { end_time: string | null; total_break_minutes: number }> = {};
        for (const s of serverSessions ?? []) {
          serverMap[s.id] = s;
        }

        const sessionsToUpsert = unsyncedWorkSessions.map(ws => {
          const server = serverMap[ws.id];
          if (!server) return ws; // not on server yet, upsert as-is

          let resolvedEndTime = ws.end_time;
          if (server.end_time && ws.end_time) {
            // Both ended — use whichever is earlier (manager may have ended it mid-shift)
            resolvedEndTime = new Date(server.end_time) < new Date(ws.end_time)
              ? server.end_time
              : ws.end_time;
          } else if (server.end_time && !ws.end_time) {
            // Manager ended it, worker is still "active" locally — respect server
            resolvedEndTime = server.end_time;
          }

          // Always use the worker's break minutes if they recorded any.
          // Manager's remote checkout doesn't set break minutes so server value
          // is likely 0 — the worker's recorded value is more accurate.
          const resolvedBreakMinutes = ws.total_break_minutes > 0
            ? ws.total_break_minutes
            : (server.total_break_minutes ?? 0);

          return { ...ws, end_time: resolvedEndTime, total_break_minutes: resolvedBreakMinutes };
        });

        await upsertWorkSessions(sessionsToUpsert);
        await markWorkSessionsAsSynced(sessionsToUpsert.map(ws => ws.id));
        console.log(`Synced ${sessionsToUpsert.length} local work sessions.`);

        // Check if the currently active session was remotely ended by manager
        if (activeWorkSession) {
          const syncedActiveSession = sessionsToUpsert.find(ws => ws.id === activeWorkSession.id);
          if (syncedActiveSession?.end_time) {
            console.log('Active session was remotely ended during sync. Stopping tracking.');
            // Stop background tracking
            try {
              const BL = await import('background-location');
              await BL.stop();
            } catch (e) {
              console.warn('Failed to stop background tracking:', e);
            }
            // Reload active session (will be null now)
            await loadActiveWorkSession();
            // Notify worker
            try {
              const { default: Toast } = await import('react-native-toast-message');
              Toast.show({
                type: 'info',
                text1: 'Session Ended',
                text2: 'Your manager ended your work session remotely.',
              });
            } catch {}
          }
        }

        // Reconcile completed sessions that were ended while offline
        const completedOfflineSessions = sessionsToUpsert.filter(ws => !!ws.end_time);
        for (const session of completedOfflineSessions) {
          try {
            const assignedDate = (session as any).worker_assignments?.assigned_date
              ?? (session as any).assigned_date
              ?? moment(session.start_time).format('YYYY-MM-DD');
            const liveAssignments = await fetchAssignmentsForWorkers(userCompanyId, assignedDate, [session.worker_id]);
            await reconcileSessionGeofenceEvents(session, liveAssignments);
            console.log(`Reconciled offline session ${session.id}`);
          } catch (reconcileErr) {
            console.warn(`syncLocalChanges: reconciliation failed for session ${session.id}:`, reconcileErr);
          }
        }
      }
    } catch (err) {
      console.error("Error syncing work sessions:", err);
    } finally {
      // Breaks go up after their sessions (they reference them).
      try {
        await syncSessionBreaks();
        await deleteSyncedSessionBreaks(7);
      } catch (breakErr) {
        console.warn('syncLocalChanges: break sync failed (non-fatal):', breakErr);
      }
      isSyncing.current = false;
      setIsSyncingToCloud(false);
    }
  }, [userCompanyId, user?.id, reconcileSessionGeofenceEvents, syncSessionBreaks]);


  /**
   * Loads the active session and reports how certain the answer is:
   * - 'active': a session is in progress.
   * - 'none-confirmed': the server answered and there is no active session (and none unsynced locally).
   * - 'none-unconfirmed': no session found, but we couldn't ask the server (offline / no user).
   */
  const loadActiveWorkSession = useCallback(async (): Promise<'active' | 'none-confirmed' | 'none-unconfirmed'> => {
    if (!user?.id) {
      setActiveWorkSession(null);
      return 'none-unconfirmed';
    }
    // Only replace the state when the session really changed; a new object re-runs every effect
    // that depends on it (data reloads on the home screen).
    const applyActive = (next: WorkSession | null) => {
      const current = activeWorkSessionRef.current;
      const same = current && next
        ? current.id === next.id && current.end_time === next.end_time &&
          current.start_time === next.start_time && current.assignment_id === next.assignment_id
        : current === next;
      if (!same) setActiveWorkSession(next);
    };
    setError(null);
    // Check-ins and check-outs the native code made while the app was closed go into the local DB
    // first (check-ins first: a check-out may end a session that only exists there).
    if (Platform.OS !== 'web') {
      await importAutoCheckIns(user.id);
      await importAutoCheckOuts(user.id);
    }
    try {
      const session = await fetchActiveWorkSession(user.id);
      if (session) {
        // Checked out on this phone (offline, or automatically by native code) and the end time
        // isn't on the server yet: the local copy is newer.
        if (Platform.OS !== 'web') {
          const localCopy = await getLocalWorkSessionById(session.id).catch(() => null);
          if (localCopy?.end_time && (!localCopy.synced || await hasPendingAutoCheckOut(session.id))) {
            applyActive(null);
            return 'none-unconfirmed';
          }
        }
        applyActive(session);
        // Mirror to local SQLite so offline restarts can find it (mobile only)
        if (Platform.OS !== 'web') {
          try {
            await insertLocalWorkSession({ ...session, synced: true });
          } catch {}
        }
        return 'active';
      }
      // Supabase returned nothing — check local SQLite for an unsynced active session (mobile only).
      // Synced open copies don't count: the server just said they're not active (ended remotely).
      if (Platform.OS !== 'web') {
        const localActive = await getLocalActiveWorkSession(user.id, { unsyncedOnly: true });
        applyActive(localActive);
        return localActive ? 'active' : 'none-confirmed';
      } else {
        applyActive(null);
        return 'none-confirmed';
      }
    } catch (err: any) {
      // Supabase unreachable (offline) — fall back to local SQLite (mobile only)
      if (Platform.OS !== 'web') {
        try {
          const localActive = await getLocalActiveWorkSession(user.id);
          applyActive(localActive);
          return localActive ? 'active' : 'none-unconfirmed';
        } catch (localErr) {
          console.error('Error fetching active work session from local SQLite:', localErr);
          applyActive(null);
          return 'none-unconfirmed';
        }
      } else {
        applyActive(null);
        return 'none-unconfirmed';
      }
    }
  }, [user?.id]);

  /**
   * If the shift was ended while the app was closed or offline (e.g. the manager ended it),
   * nothing called BackgroundLocation.stop(), so native tracking kept running for a finished
   * shift and the next check-in could inherit its saved state. Stop it.
   */
  const stopStaleNativeTracking = useCallback(async () => {
    try {
      const diagnostics = await BackgroundLocation.getDiagnostics();
      if (!diagnostics.serviceRunning && !diagnostics.hasActiveSession) return;
      // The native code is confirming an arrival (automatic check-in): not stale.
      if (diagnostics.autoCheckInInProgress) return;
      // It may just have checked the worker in automatically: copy that over and look again.
      if (user?.id && await importAutoCheckIns(user.id)) {
        await loadActiveWorkSession();
      }
      // A check-in may have started while we were checking; never stop a real session. The ref is
      // set synchronously with the state, and stop() is called right after this check with no
      // await in between, so a check-in can't slip in.
      if (activeWorkSessionRef.current) return;
      console.log('AssignmentsContext: no active session on the server, but native tracking is still running. Stopping it.');
      await BackgroundLocation.stop();
    } catch (e) {
      console.warn('AssignmentsContext: stale tracking check failed (non-fatal):', e);
    }
  }, [user?.id, loadActiveWorkSession]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const status = await loadActiveWorkSession();
      // Only when the server confirmed there is no active session. Offline, we can't know.
      if (cancelled || status !== 'none-confirmed' || Platform.OS === 'web') return;
      await stopStaleNativeTracking();
    })();
    return () => { cancelled = true; };
  }, [loadActiveWorkSession, stopStaleNativeTracking]);

  // Automatic check-in runs in native code, outside React. When it reports a change, and when the
  // app comes back to the foreground (it may have checked the worker in meanwhile): copy its
  // check-ins over, reload the active session and, online, sync (e.g. an end time that can go up
  // now that the native code uploaded the start).
  useEffect(() => {
    if (Platform.OS === 'web' || userRole !== 'worker') return;
    let running = false;
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        await loadActiveWorkSession();
        if (!isOffline) await syncLocalChanges();
      } finally {
        running = false;
      }
    };
    const autoCheckInSub = BackgroundLocation.addAutoCheckInListener((event) => {
      // The screen showed this auto check-in as checked in: say why it's gone.
      const active = activeWorkSessionRef.current;
      const wasShownAsCheckedIn = active?.id === event.sessionId && !active.end_time;
      if (event.status === 'rejected' && wasShownAsCheckedIn) {
        const { assignments: list, allProjects: projects, commonLocations: locations } = siteLookupRef.current;
        const assignment = list.find(a => a.id === active!.assignment_id);
        const siteName = assignment?.ref_type === 'project'
          ? projects.find(p => p.id === assignment.ref_id)?.name
          : locations.find(l => l.id === assignment?.ref_id)?.name;
        Toast.show({
          type: 'error',
          text1: i18n.t('nativeNotifications.autoCheckInFailedTitle'),
          text2: i18n.t('nativeNotifications.autoCheckInFailedBody', { name: siteName ?? '' }),
          visibilityTime: 6000,
        });
      } else if (event.status === 'checkout_rejected') {
        // The server kept the session open; the import below reopens it here too.
        Toast.show({
          type: 'error',
          text1: i18n.t('nativeNotifications.autoCheckOutFailedTitle'),
          text2: i18n.t('nativeNotifications.autoCheckOutFailedBody'),
          visibilityTime: 6000,
        });
      } else if (event.status === 'open_session_earlier') {
        Toast.show({
          type: 'info',
          text1: i18n.t('nativeNotifications.autoCheckInOpenSessionTitle'),
          text2: i18n.t('nativeNotifications.autoCheckInOpenSessionBody'),
          visibilityTime: 6000,
        });
      } else if (event.status === 'disabled_permissions' && user?.id) {
        // Native code switched auto check-in off (a permission was taken away): make it stick and
        // tell the worker.
        applyNativeAutoCheckInDisable(user.id);
      }
      refresh();
    });
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      autoCheckInSub.remove();
      appStateSub.remove();
    };
  }, [userRole, user?.id, isOffline, loadActiveWorkSession, syncLocalChanges]);

  // Realtime subscription — workers only.
  // If the manager remotely ends the active session via Corrections, detect it here
  // so the worker's app transitions out of the "checked in" state immediately.
  useEffect(() => {
    if (userRole !== 'worker' || !user?.id || isOffline) return;

    const channel = supabase
      .channel(`worker-session-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'work_sessions',
          filter: `worker_id=eq.${user.id}`,
        },
        async (payload) => {
          const updated = payload.new as any;
          // Manager set end_time on a session we think is still active
          if (updated.end_time && activeWorkSession?.id === updated.id) {
            console.log('AssignmentsContext: active session was remotely ended by manager.');
            // Reload from server — this will find no active session and clear state
            await loadActiveWorkSession();
            // Mirror the ended session to local SQLite so it's not re-synced as unsynced
            try {
              await import('~/db/database').then(db =>
                db.updateLocalWorkSession({ ...updated, synced: true })
              );
            } catch {}
            // Stop background tracking since the session is over
            try {
              const BL = await import('background-location');
              await BL.stop();
            } catch {}
            // Notify the worker
            const { default: Toast } = await import('react-native-toast-message');
            Toast.show({
              type: 'info',
              text1: 'Session Ended',
              text2: 'Your manager ended your work session.',
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userRole, user?.id, isOffline, activeWorkSession?.id, loadActiveWorkSession]);

  const loadWorkSessionsForDate = useCallback(
    async (date: string, workerId: string) => {
      if (!userCompanyId) return;
      try {
        let sessions: WorkSession[] = [];
        if (isOffline) {
          console.log("Loading work sessions from local DB (offline)");
          sessions = await getLocalWorkSessions(workerId, date);
        } else {
          console.log("Loading work sessions from Supabase for date:", date);
          sessions = await fetchWorkSessionsByDate(workerId, date);
          // Sessions this phone hasn't uploaded yet (e.g. an auto check-in still queued) aren't on
          // the server; keep them in the list so they can be shown and ended.
          if (Platform.OS !== 'web') {
            try {
              const unsynced = await getUnsyncedLocalWorkSessions(workerId, date);
              sessions = [...sessions, ...unsynced.filter(u => !sessions.some(s => s.id === u.id))];
            } catch {}
          }
        }
        
        setLoadedWorkSessions(prev => {
          const newSessions = prev.filter(s => !sessions.some(ns => ns.id === s.id));
          newSessions.push(...sessions);
          return newSessions;
        });

      } catch (err: any) {
        setError(err.message);
        console.error('Failed to fetch work sessions:', err);
      }
    }, [userCompanyId, isOffline]
  );

  const loadAssignmentsForDate = useCallback(
    async (date: string, workerIds: string[], forceFetchFromSupabase = false) => {
      if (!userCompanyId || workerIds.length === 0) return;
      
      const loadingKey = `${date}_${workerIds.join(',')}`;
      if (loadingDates.current.has(loadingKey)) {
        console.log(`Assignments for ${loadingKey} already loading, skipping duplicate call.`);
        return;
      }
      
      loadingDates.current.add(loadingKey);
      setIsLoading(true);
      setError(null);
      try {
        let fetchedAssignments: AssignmentRecord[] = [];

        if (isOffline && !forceFetchFromSupabase) {
          console.log("Loading assignments from local DB (offline)");
          fetchedAssignments = await getLocalAssignments(workerIds[0], date) as AssignmentRecord[];
        } else {
          console.log("Loading assignments from Supabase for date:", date);
          const supabaseAssignments = await fetchAssignmentsForWorkers(userCompanyId, date, workerIds);
          fetchedAssignments = supabaseAssignments as AssignmentRecord[];

          if (userRole === 'worker') {
            try {
              const db = await getDb();
              await db.runAsync(`DELETE FROM local_assignments WHERE worker_id = ? AND assigned_date = ?;`, workerIds[0], date);
              for (const assign of fetchedAssignments) {
                await db.runAsync(
                  `INSERT INTO local_assignments (id, company_id, worker_id, assigned_date, sort_key, ref_id, ref_type, start_time, created_at, created_by, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
                  [
                    assign.id,
                    assign.company_id,
                    assign.worker_id,
                    assign.assigned_date,
                    assign.sort_key,
                    assign.ref_id,
                    assign.ref_type,
                    assign.start_time || null,
                    assign.created_at,
                    assign.created_by,
                    1
                  ]
                );
              }
            } catch (dbErr) {
              console.warn('loadAssignmentsForDate: failed to mirror assignments to SQLite:', dbErr);
            }
          }
        }
        
        if (forceFetchFromSupabase) {
          await loadCommonLocations();
        }

        setAssignments((prev: AssignmentRecord[]) => {
          // Remove ALL existing assignments for this date and these workers to avoid stale/deleted data
          const filtered = prev.filter(a => 
            !(a.assigned_date === date && workerIds.includes(a.worker_id))
          );
          // Add the newly fetched ones
          return [...filtered, ...fetchedAssignments];
        });

      } catch (err: any) {
        console.error("CRITICAL: Error in loadAssignmentsForDate:", err);
        setError(err.message);
      } finally {
        loadingDates.current.delete(loadingKey);
        setIsLoading(false);
      }
    },
    [userCompanyId, isOffline, userRole, loadCommonLocations]
  );
  
  // If there's an active session from a previous day, load its data
  useEffect(() => {
    if (activeWorkSession?.worker_assignments && user) {
      const sessionDate = activeWorkSession.worker_assignments.assigned_date;
      
      // Load assignments for the stale session's date if not already loaded
      const assignmentsLoaded = assignments.some(a => a.assigned_date === sessionDate && a.worker_id === user.id);
      if (!assignmentsLoaded) {
        loadAssignmentsForDate(sessionDate, [user.id], true);
      }
      
      // Load work sessions for the stale session's date if not already loaded
      const sessionsLoaded = loadedWorkSessions.some(ws => moment(ws.start_time).isSame(sessionDate, 'day'));
      if (!sessionsLoaded) {
        loadWorkSessionsForDate(sessionDate, user.id);
      }
    }
  }, [activeWorkSession, user, assignments, loadedWorkSessions, loadAssignmentsForDate, loadWorkSessionsForDate]);


  const clearAssignments = useCallback(() => {
    setAssignments([]);
  }, []);

  const insertAssignmentStep = useCallback(async (
    record: Omit<AssignmentRecord, 'id' | 'created_at' | 'created_by' | 'company_id'>
  ) => {
    if (!userCompanyId || !user?.id) return;
    const newRecord = {
      id: randomUUID(), // Generate a UUID for the new assignment
      ...record,
      company_id: userCompanyId,
      created_by: user.id,
    };
    const inserted = await insertAssignment(newRecord);
    if (inserted) {
      setAssignments(prev => [...prev, inserted]);
      if (userRole !== 'worker') {
        try {
          await reconcileCompletedWorkerDay(inserted.worker_id, inserted.assigned_date);
        } catch (reconcileError) {
          console.error('Assignment inserted, but reconciliation failed:', reconcileError);
        }
      }
    }
  }, [reconcileCompletedWorkerDay, user, userCompanyId, userRole]);

  const updateAssignmentSortKey = useCallback(async (id: string, newSortKey: string) => {
    const updated = await updateAssignment(id, { sort_key: newSortKey });
    if (updated) {
      setAssignments(prev => prev.map(a => a.id === id ? updated : a));
    }
  }, []);

  const deleteAssignmentStep = useCallback(async (id: string) => {
    await deleteAssignment(id);
    setAssignments(prev => prev.filter(a => a.id !== id));
  }, []);

  const moveAssignmentBetweenWorkers = useCallback(async (
    id: string,
    newWorkerId: string,
    newSortKey: string
  ) => {
    const previousAssignment = assignments.find(a => a.id === id) || null;
    const updated = await updateAssignment(id, { worker_id: newWorkerId, sort_key: newSortKey });
    if (updated) {
      setAssignments(prev => prev.map(a => a.id === id ? updated : a));
      if (userRole !== 'worker') {
        const datesToReconcile = new Set<string>([updated.assigned_date]);
        for (const assignedDate of datesToReconcile) {
          try {
            if (previousAssignment?.worker_id) {
              await reconcileCompletedWorkerDay(previousAssignment.worker_id, assignedDate);
            }
            await reconcileCompletedWorkerDay(updated.worker_id, assignedDate);
          } catch (reconcileError) {
            console.error('Assignment moved, but reconciliation failed:', reconcileError);
          }
        }
      }
    }
  }, [assignments, reconcileCompletedWorkerDay, userRole]);

  const updateAssignmentStartTime = useCallback(async (id: string, startTime: string | null) => {
    const updated = await updateAssignment(id, { start_time: startTime });
    if (updated) {
      setAssignments(prev => prev.map(a => a.id === id ? updated : a));
    }
  }, []);

  const startWorkSession = useCallback(async (assignmentId: string, location: { latitude: number; longitude: number }) => {
    if (!user?.id || !userCompanyId) return;

    let session: WorkSession;

    if (isOffline) {
      console.log("Offline: Creating local work session.");
      const now = new Date().toISOString();
      const localSession: WorkSession = {
        id: randomUUID(),
        created_at: now,
        company_id: userCompanyId,
        worker_id: user.id,
        assignment_id: assignmentId,
        start_time: now,
        end_time: null,
        total_break_minutes: 0,
        correction_minutes: 0,
        synced: false,
      };

      try {
        await insertLocalWorkSession(localSession);
        setActiveWorkSession(localSession);
        setLoadedWorkSessions(prev => [...prev, localSession]);
        session = localSession;
        console.log("Successfully created local work session.");
      } catch (err) {
        console.error("Failed to create local work session:", err);
        throw new Error("Failed to save check-in locally.");
      }
    } else {
      console.log("Online: Creating Supabase work session.");
      try {
        const remoteSession = await insertWorkSession(user.id, assignmentId, userCompanyId);
        if (remoteSession) {
          // Enrich with worker_assignments data from the local assignments state
          // so the SQLite mirror has the full shape needed when going offline.
          const matchingAssignment = assignments.find(a => a.id === assignmentId);
          const enrichedSession: WorkSession = {
            ...remoteSession,
            synced: true,
            worker_assignments: matchingAssignment ?? undefined,
          };
          setActiveWorkSession(enrichedSession);
          setLoadedWorkSessions(prev => [...prev, enrichedSession]);
          session = enrichedSession;

          // Also persist to local SQLite so the session survives an offline restart
          try {
            await insertLocalWorkSession(enrichedSession);
          } catch (localErr) {
            console.warn('startWorkSession: failed to mirror session to local SQLite:', localErr);
          }
        } else {
            throw new Error("Failed to create Supabase work session.");
        }
      } catch (err) {
        console.error("Failed to create Supabase work session:", err);
        throw err;
      }
    }
        // --- Removed explicit location event insertion ---
        // The native background module now handles geofence entry/exit events.
      }, [user, userCompanyId, isOffline]);

  const endWorkSession = useCallback(async (sessionId: string, location: { latitude: number; longitude: number }, breakMinutes: number) => {
    if (!user?.id || !userCompanyId) return;

    // A break still running ends with the session.
    await closeOpenBreak(sessionId, new Date().toISOString());
    if (!isOffline) syncSessionBreaks().catch(() => {});

    const sessionToEnd = loadedWorkSessions.find(s => s.id === sessionId)
      ?? (activeWorkSessionRef.current?.id === sessionId ? activeWorkSessionRef.current : undefined);
    if (!sessionToEnd) {
        console.error("Session to end not found in loaded sessions.");
        throw new Error("Session to end not found.");
    }

    // An auto check-in the native code hasn't uploaded yet doesn't exist on the server. Take it
    // over: cancel the native upload and let the app upload the whole ended session itself, so the
    // end time can't get stuck if the native code uploads the start while the app is closed.
    let endLocally = isOffline;
    let tookOverAutoCheckIn = false;
    if (Platform.OS !== 'web' &&
        (await getAutoCheckInMirrorStatus(sessionId).catch(() => null)) === AutoCheckInStatus.QUEUED) {
      if (await BackgroundLocation.cancelAutoCheckIn(sessionId)) {
        await setAutoCheckInMirror(
          sessionId, sessionToEnd.assignment_id, moment(sessionToEnd.start_time).format('YYYY-MM-DD'), APP_TAKEN_OVER
        );
        tookOverAutoCheckIn = true;
        endLocally = true;
      } else {
        // It reached the server meanwhile: end it there as usual.
        await importAutoCheckIns(user.id);
      }
    }

    // Optimistically update UI first for immediate feedback
    setActiveWorkSession(null);
    const updatedSessionOptimistic = { ...sessionToEnd, end_time: new Date().toISOString(), total_break_minutes: breakMinutes, synced: endLocally ? false : true };
    setLoadedWorkSessions(prev => {
      const known = prev.some(s => s.id === sessionId);
      return known ? prev.map(s => (s.id === sessionId ? updatedSessionOptimistic : s)) : [...prev, updatedSessionOptimistic];
    });

    if (endLocally) {
        try {
          await insertLocalLocationEvent({
            id: randomUUID(),
            timestamp: new Date().toISOString(),
            companyId: userCompanyId,
            type: 'passive_tracking',
            assignmentId: sessionToEnd.assignment_id,
            workerId: user.id,
            latitude: location.latitude,
            longitude: location.longitude,
            notes: 'Checkout location anchor',
            synced: 0,
          });
        } catch (anchorError) {
          console.error('Failed to save local checkout anchor event:', anchorError);
        }

        const updatedSession = { ...sessionToEnd, end_time: new Date().toISOString(), total_break_minutes: breakMinutes, synced: false };
        await updateLocalWorkSession(updatedSession);
        
        setLoadedWorkSessions(prev => prev.map(s => (s.id === sessionId ? updatedSession : s)));
        
        const assignmentId = updatedSession.assignment_id;
        if (assignmentId) {
            setLastCheckoutAssignmentId(assignmentId);
            const today = moment().format('YYYY-MM-DD');
            setLastCheckoutDate(today);
            await AsyncStorage.setItem('lastCheckoutAssignmentId', assignmentId);
            await AsyncStorage.setItem('lastCheckoutDate', today);
        }
        // Online, a taken-over auto check-in can go up right away.
        if (tookOverAutoCheckIn && !isOffline) {
          syncLocalChanges();
        }

    } else { // Online path
        try {
            const endedSession = await endWorkSessionService(sessionId, breakMinutes);

            // If everything successful, update AsyncStorage and ensure final UI state reflects synced data
            if (endedSession) {
                try {
                  await upsertLocationEvents([{
                    id: randomUUID(),
                    created_at: endedSession.end_time!,
                    company_id: sessionToEnd.company_id,
                    worker_id: sessionToEnd.worker_id,
                    assignment_id: sessionToEnd.assignment_id,
                    type: 'passive_tracking',
                    latitude: location.latitude,
                    longitude: location.longitude,
                    notes: 'Checkout location anchor',
                  }]);
                  const assignedDate = sessionToEnd.worker_assignments?.assigned_date || moment(sessionToEnd.start_time).format('YYYY-MM-DD');
                  const liveAssignments = await fetchAssignmentsForWorkers(userCompanyId, assignedDate, [sessionToEnd.worker_id]);
                  await reconcileSessionGeofenceEvents(
                    {
                      ...sessionToEnd,
                      end_time: endedSession.end_time,
                    },
                    liveAssignments,
                    location
                  );
                } catch (reconcileError) {
                  console.error('Work session ended, but reconciliation failed:', reconcileError);
                }
                setLoadedWorkSessions(prev => prev.map(s => (s.id === sessionId ? endedSession : s))); // Update with actual ended session from service
                // Also update local SQLite so the ended state persists if the app restarts offline
                try {
                  await updateLocalWorkSession({ ...endedSession, synced: true });
                } catch (localErr) {
                  console.warn('endWorkSession: failed to mirror ended session to local SQLite:', localErr);
                }
                const assignmentId = endedSession.assignment_id;
                if (assignmentId) {
                    setLastCheckoutAssignmentId(assignmentId);
                    const today = moment().format('YYYY-MM-DD');
                    setLastCheckoutDate(today);
                    await AsyncStorage.setItem('lastCheckoutAssignmentId', assignmentId);
                    await AsyncStorage.setItem('lastCheckoutDate', today);
                }
            } else {
                // Handle case where endedSession from service is null/undefined
                console.error("endWorkSessionService did not return an ended session.");
                throw new Error("Failed to end work session online.");
            }
        } catch (err) {
            console.error("Error during online checkout:", err);
            // Revert optimistic UI updates if needed, or simply re-throw for parent to handle
            // For now, re-throw to propagate error to handleCheckOut
            setActiveWorkSession(sessionToEnd); // Revert active state
            setLoadedWorkSessions(prev => prev.map(s => (s.id === sessionId ? sessionToEnd : s))); // Revert list
            throw err; 
        }
    }
  }, [user, userCompanyId, isOffline, loadedWorkSessions, reconcileSessionGeofenceEvents, syncLocalChanges, closeOpenBreak, syncSessionBreaks]);

  // Determine which assignment the worker is currently inside based on geofence events
  useEffect(() => {
    const checkCurrentGeofenceLocation = async () => {
      if (!user?.id || !userCompanyId || !activeWorkSession) {
        setCurrentGeofenceAssignmentId(null);
        return;
      }

      const today = moment().format('YYYY-MM-DD');
      
      try {
        // Fetch today's geofence events (enter/exit)
        const { data, error } = await supabase
          .from('location_events')
          .select('*')
          .eq('worker_id', user.id)
          .eq('company_id', userCompanyId)
          .gte('created_at', moment(today).startOf('day').toISOString())
          .lte('created_at', moment(today).endOf('day').toISOString())
          .in('type', ['enter_geofence', 'exit_geofence'])
          .order('created_at', { ascending: false });

        if (error || !data || data.length === 0) {
          setCurrentGeofenceAssignmentId(null);
          return;
        }

        // Find the most recent enter_geofence event without a matching exit
        // Group events by assignment_id
        const assignmentEnterExitMap = new Map<string, { lastEnter: string | null, lastExit: string | null }>();
        
        for (const event of data) {
          const assignmentId = event.assignment_id;
          if (!assignmentEnterExitMap.has(assignmentId)) {
            assignmentEnterExitMap.set(assignmentId, { lastEnter: null, lastExit: null });
          }
          
          const record = assignmentEnterExitMap.get(assignmentId)!;
          if (event.type === 'enter_geofence' && !record.lastEnter) {
            record.lastEnter = event.created_at;
          } else if (event.type === 'exit_geofence' && !record.lastExit) {
            record.lastExit = event.created_at;
          }
        }

        // Find the assignment where last enter is more recent than last exit (worker is inside)
        let activeAssignmentId: string | null = null;
        let mostRecentEnterTime: string | null = null;

        for (const [assignmentId, { lastEnter, lastExit }] of assignmentEnterExitMap.entries()) {
          if (lastEnter && (!lastExit || moment(lastEnter).isAfter(moment(lastExit)))) {
            // Worker is inside this assignment
            if (!mostRecentEnterTime || moment(lastEnter).isAfter(moment(mostRecentEnterTime))) {
              activeAssignmentId = assignmentId;
              mostRecentEnterTime = lastEnter;
            }
          }
        }

        setCurrentGeofenceAssignmentId(activeAssignmentId);
      } catch (err) {
        console.error('Error checking current geofence location:', err);
        setCurrentGeofenceAssignmentId(null);
      }
    };

    // Check on mount and when work session changes
    checkCurrentGeofenceLocation();

    // Recheck every 10 seconds if checked in
    const interval = activeWorkSession ? setInterval(checkCurrentGeofenceLocation, 10000) : null;
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [user?.id, userCompanyId, activeWorkSession]);

  const updateWorkSessionAssignment = useCallback(async (sessionId: string, newAssignmentId: string) => {
    const updatedSession = await updateWorkSessionAssignmentService(sessionId, newAssignmentId);
    if (updatedSession) {
      setActiveWorkSession(updatedSession);
      setLoadedWorkSessions(prev => prev.map(s => s.id === sessionId ? updatedSession : s));
    }
  }, []);

  const processedAssignments = useMemo(() => {
    const workerAssignments: Record<string, AssignmentRecord[]> = {};
    assignments.forEach(a => {
      if (!workerAssignments[a.worker_id]) {
        workerAssignments[a.worker_id] = [];
      }
      workerAssignments[a.worker_id].push(a);
    });

    const result: Record<string, ProcessedAssignmentStepWithStatus[]> = {};

    for (const workerId in workerAssignments) {
      const sortedAssignments = [...workerAssignments[workerId]].sort((a, b) => a.sort_key.localeCompare(b.sort_key));

      result[workerId] = sortedAssignments.map(assignment => {
        let status: AssignmentStatus = 'pending';
        
        // Check if worker is currently inside this assignment's geofence (most accurate)
        const isCurrentlyInsideGeofence = currentGeofenceAssignmentId === assignment.id;
        
        // Check if this assignment is part of the active work session
        const isPartOfActiveSession = activeWorkSession?.assignment_id === assignment.id;
        
        const isCompleted = lastCompletedSortKey && assignment.sort_key <= lastCompletedSortKey;

        // Priority: geofence location > work session assignment > completion status
        if (isCurrentlyInsideGeofence && activeWorkSession) {
          // Worker is physically inside this assignment right now
          status = 'active';
        } else if (isCompleted) {
          status = 'completed';
        } else if (lastCompletedSortKey && assignment.sort_key > lastCompletedSortKey) {
          const previousIndex = sortedAssignments.findIndex(a => a.sort_key === lastCompletedSortKey);
          const currentIndex = sortedAssignments.findIndex(a => a.id === assignment.id);
          if (currentIndex === previousIndex + 1) {
            status = 'next';
          }
        } else if (!lastCompletedSortKey && sortedAssignments.indexOf(assignment) === 0) {
          status = 'next';
        }

        const project = allProjects.find(p => p.id === assignment.ref_id && assignment.ref_type === 'project');
        const location = commonLocations.find(l => l.id === assignment.ref_id && assignment.ref_type === 'common_location');

        return {
          ...assignment,
          id: assignment.id,
          title: project?.name || location?.name || 'Unknown',
          type: assignment.ref_type,
          project: project,
          location: location,
          status: status,
        };
      });
    }
    return result;
  }, [assignments, allProjects, commonLocations, activeWorkSession, lastCompletedSortKey, currentGeofenceAssignmentId]);

  const value = {
    assignments,
    commonLocations,
    isLoading,
    error,
    loadAssignmentsForDate,
    loadWorkSessionsForDate,
    loadCommonLocations,
    clearAssignments,
    insertAssignmentStep,
    updateAssignmentSortKey,
    deleteAssignmentStep,
    moveAssignmentBetweenWorkers,
    updateAssignmentStartTime,
    activeWorkSession,
    loadedWorkSessions,
    startWorkSession,
    endWorkSession,
    updateWorkSessionAssignment,
    activeBreaks,
    breaksLoaded,
    isOnBreak,
    startBreak,
    endBreak,
    processedAssignments,
    syncLocalChanges,
    isOffline,
    isSyncingToCloud,
    lastCheckoutAssignmentId,
  };

  return (
    <AssignmentsContext.Provider value={value}>
      {children}
    </AssignmentsContext.Provider>
  );
}
