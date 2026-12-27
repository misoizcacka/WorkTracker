import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { StyleSheet, Alert, ScrollView, ActivityIndicator, Linking, TouchableOpacity, RefreshControl, Platform, Image, AppState } from "react-native";
import { Ionicons } from '@expo/vector-icons';
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as BackgroundLocation from '../../../modules/background-location';
import { getDistance } from "geolib";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import AnimatedScreen from "../../components/AnimatedScreen";
import { theme } from "../../theme";
import { MapView, Marker, Circle } from '../../components/MapView';
import { useSession } from '~/context/AuthContext';
import { useAssignments } from '~/context/AssignmentsContext';
import { saveLocalTransitionEvent } from '~/utils/localTransitionEvents';
import { refreshAutoCheckIn } from '~/utils/autoCheckIn';
import { useProjects } from '~/context/ProjectsContext';
import { ProcessedAssignmentStepWithStatus, AssignmentStatus } from '~/types';
import moment from 'moment';
import Toast from 'react-native-toast-message';
import AssignmentSelectionModal from '../../components/AssignmentSelectionModal';
import BreakDurationModal from '../../components/BreakDurationModal';
import { View, Text } from '../../components/Themed';
import { Logo } from '~/components/Logo';
import { CircularTimer } from '~/components/CircularTimer';
import { GeofenceAssignment } from 'background-location';
import { fetchAssignmentsForWorkers } from '~/services/workerAssignments';
import { useTranslation } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEmployeeProfile } from '~/hooks/useEmployeeProfile';
import BatteryOptimizationPrompt from '../../components/BatteryOptimizationPrompt';
import CheckInRequirementsModal from '../../components/CheckInRequirementsModal';

const BATTERY_OPT_SHOWN_KEY = 'battery_opt_shown';

export default function Home() {
  const { user, userCompanyId, isCompanyIdLoading, deviceToken, deviceSecret, userCompanyName, refreshUser } = useSession();
  const { profile } = useEmployeeProfile();
  const { loadInitialProjects, isLoading: projectsLoading, projects } = useProjects();
  const { t } = useTranslation();
  
  const isDisabled = profile?.status === 'disabled';
  const [currentDate, setCurrentDate] = useState(moment().format('YYYY-MM-DD'));
  const [locationPermission, setLocationPermission] = useState<Location.PermissionStatus | null>(null);
  const [workerMapLocation, setWorkerMapLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [mapRegion, setMapRegion] = useState({
    latitude: 37.78825,
    longitude: -122.4324,
    latitudeDelta: 0.0922,
    longitudeDelta: 0.0421,
  });
  const mapRef = useRef<any>(null);
  const [distance, setDistance] = useState<number | null>(null);
  const [locationReady, setLocationReady] = useState(false);
  const [elapsedTime, setElapsedTime] = useState(0);
  const notificationSentRef = useRef(false);
  const [isAssignmentSelectionModalVisible, setIsAssignmentSelectionModalVisible] = useState(false);
  const [selectedNextAssignmentId, setSelectedNextAssignmentId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isProcessingCheckInOut, setIsProcessingCheckInOut] = useState(false);
  const [pendingAction, setPendingAction] = useState<'checking_in' | 'checking_out' | null>(null);
  const [lastOnSiteAssignmentId, setLastOnSiteAssignmentId] = useState<string | null>(null);
  const [isBreakModalVisible, setIsBreakModalVisible] = useState(false);
  const [isLoadingCheckoutLocation, setIsLoadingCheckoutLocation] = useState(false);
  const [showRequirementsModal, setShowRequirementsModal] = useState(false);
  // Stores the GPS location captured when user taps "Check Out", used after break modal confirms
  const pendingCheckoutLocationRef = React.useRef<{ latitude: number; longitude: number } | null>(null);
  // The GPS read started by "Check Out" while the break dialog is open (so Confirm can wait for it)
  const checkoutLocationPromiseRef = React.useRef<Promise<{ latitude: number; longitude: number } | null> | null>(null);
  // iOS only: seconds since last native location tick â€” >600 means process was force-swiped
  const [trackingGapSeconds, setTrackingGapSeconds] = useState<number | null>(null);

  const { processedAssignments, loadAssignmentsForDate, loadWorkSessionsForDate, isLoading: assignmentsLoading, activeWorkSession, loadedWorkSessions, startWorkSession, endWorkSession, lastCheckoutAssignmentId, isOffline, isSyncingToCloud, activeBreaks, breaksLoaded, isOnBreak, startBreak, endBreak } = useAssignments();

  const isDataLoading = assignmentsLoading || projectsLoading;
  const DEFAULT_RADIUS = 150; // meters â€” fallback when no per-project radius is set

  const checkedIn = !!activeWorkSession;
  const sessionStartTime = activeWorkSession ? new Date(activeWorkSession.start_time).getTime() : null;
  const stableCheckedIn = pendingAction === 'checking_in' ? true : (pendingAction === 'checking_out' ? false : checkedIn);

  const fetchHomeData = useCallback(async (forceFetchFromSupabase = false, targetDate?: string) => {
    const dateToUse = targetDate ?? currentDate;
    if (user?.id) {
      if (activeWorkSession && !activeWorkSession.end_time && activeWorkSession.worker_assignments) {
        const dateToLoad = activeWorkSession.worker_assignments.assigned_date;
        await loadAssignmentsForDate(dateToLoad, [user.id], forceFetchFromSupabase);
        await loadWorkSessionsForDate(dateToLoad, user.id);
      } else {
        await loadAssignmentsForDate(dateToUse, [user.id], forceFetchFromSupabase);
        await loadWorkSessionsForDate(dateToUse, user.id);
      }
    }
  }, [user?.id, activeWorkSession, loadAssignmentsForDate, loadWorkSessionsForDate, currentDate]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await Promise.all([
      loadInitialProjects(),
      fetchHomeData(true)
    ]);
    setIsRefreshing(false);
  }, [fetchHomeData, loadInitialProjects]);

  const requestPermissionAgain = async () => {
    const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
    setLocationPermission(foregroundStatus);
    if (foregroundStatus === 'granted') {
      const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
      if (backgroundStatus !== 'granted') Linking.openSettings();
    } else {
      Linking.openSettings();
    }
  };

  useEffect(() => {
    const interval = setInterval(() => {
      const today = moment().format('YYYY-MM-DD');
      if (today !== currentDate) setCurrentDate(today);
    }, 60000);
    return () => clearInterval(interval);
  }, [currentDate]);

  useEffect(() => {
    (async () => {
      const { status: foregroundStatus } = await Location.requestForegroundPermissionsAsync();
      setLocationPermission(foregroundStatus);
      if (foregroundStatus === 'granted') {
        const { status: backgroundStatus } = await Location.requestBackgroundPermissionsAsync();
        // On iOS "Always" is optional (only automatic check-in needs it), so no warning there.
        if (backgroundStatus !== 'granted' && Platform.OS !== 'ios') {
          Alert.alert(t('worker.home.backgroundLocationRequired'), t('worker.home.backgroundLocationMsg'), [{ text: t('worker.batteryOptimization.openSettings'), onPress: () => Linking.openSettings() }]);
        }
        await Notifications.requestPermissionsAsync();
        
        // Show battery optimization prompt once on Android
        if (Platform.OS === 'android') {
          try {
            const alreadyShown = await AsyncStorage.getItem(BATTERY_OPT_SHOWN_KEY);
            if (!alreadyShown) {
              await AsyncStorage.setItem(BATTERY_OPT_SHOWN_KEY, 'true');
              Alert.alert(
                t('worker.batteryOptimization.title'),
                t('worker.batteryOptimization.message'),
                [
                  { text: t('worker.batteryOptimization.openSettings'), onPress: () => Linking.openSettings() },
                  { text: t('worker.batteryOptimization.later'), style: 'cancel' },
                ]
              );
            }
          } catch (_) {}
        }
      }
    })();
  }, []);

  const visibleAssignmentDate = useMemo(() => {
    if (activeWorkSession && !activeWorkSession.end_time && activeWorkSession.worker_assignments?.assigned_date) {
      return activeWorkSession.worker_assignments.assigned_date;
    }
    return currentDate;
  }, [activeWorkSession, currentDate]);

  const currentWorkersAssignments = useMemo(() => {
    const workerAssignments = user?.id ? processedAssignments[user.id] || [] : [];
    return workerAssignments.filter((assignment) => (assignment as any).assigned_date === visibleAssignmentDate);
  }, [user?.id, processedAssignments, visibleAssignmentDate]);

  const assignmentAtCurrentLocation = useMemo(() => {
    if (!workerMapLocation || currentWorkersAssignments.length === 0) return null;
    const inside = currentWorkersAssignments.flatMap(assign => {
      const ass = assign as any;
      const loc = ass.project?.location || ass.location;
      if (!loc) return [];
      const distance = getDistance(
        { latitude: workerMapLocation.latitude, longitude: workerMapLocation.longitude },
        { latitude: loc.latitude, longitude: loc.longitude }
      );
      const radius = ass.type === 'project'
        ? (ass.project?.check_in_radius ?? DEFAULT_RADIUS)
        : DEFAULT_RADIUS;
      return distance < radius ? [{ assignment: assign, distance }] : [];
    });
    if (inside.length === 0) return null;
    // Several match (overlapping sites, or two assignments at one site): skip finished ones, prefer
    // the next one in the day's order, then the closest site. The list is in day order, so equal
    // distances (same site) keep the earlier assignment.
    const open = inside.filter(c => c.assignment.status !== 'completed');
    const pool = open.length > 0 ? open : inside;
    const next = pool.find(c => c.assignment.status === 'next');
    if (next) return next.assignment;
    return pool.reduce((best, c) => (c.distance < best.distance ? c : best)).assignment;
  }, [workerMapLocation, currentWorkersAssignments, DEFAULT_RADIUS]);

  // Arriving at a site replaces a manual pick for a different site, so the screen shows where the
  // worker actually is. Only on arrival: a pick made while standing at a site stays.
  const lastSiteAtLocationRef = useRef<string | null>(null);
  useEffect(() => {
    const siteKeyOf = (a: any) => (a ? `${a.type}:${a.ref_id}` : null);
    const siteKey = siteKeyOf(assignmentAtCurrentLocation);
    const previous = lastSiteAtLocationRef.current;
    lastSiteAtLocationRef.current = siteKey;
    if (!siteKey || siteKey === previous || checkedIn || !selectedNextAssignmentId) return;
    const picked = currentWorkersAssignments.find(a => a.id === selectedNextAssignmentId);
    if (siteKeyOf(picked) !== siteKey) {
      setSelectedNextAssignmentId(null);
    }
  }, [assignmentAtCurrentLocation, checkedIn, selectedNextAssignmentId, currentWorkersAssignments]);

  const { currentActiveAssignment, nextAssignableAssignment } = useMemo(() => {
    if (!user?.id || currentWorkersAssignments.length === 0) {
      return { currentActiveAssignment: null, nextAssignableAssignment: null };
    }

    const sortedAssignments = [...currentWorkersAssignments].sort((a, b) => a.sort_key.localeCompare(b.sort_key));
    const currentActive = activeWorkSession
      ? sortedAssignments.find((assignment) => assignment.id === activeWorkSession.assignment_id) || null
      : null;

    const completedAssignmentsForVisibleDate = loadedWorkSessions
      .filter((session) => !!session.end_time && moment(session.start_time).format('YYYY-MM-DD') === visibleAssignmentDate)
      .map((session) => session.assignment_id);

    const lastCompletedSortKeyForVisibleDate = sortedAssignments
      .filter((assignment) => completedAssignmentsForVisibleDate.includes(assignment.id))
      .sort((a, b) => b.sort_key.localeCompare(a.sort_key))[0]?.sort_key ?? null;

    const nextAssignable = lastCompletedSortKeyForVisibleDate
      ? sortedAssignments.find((assignment) => assignment.sort_key > lastCompletedSortKeyForVisibleDate) || null
      : sortedAssignments[0] || null;

    return { currentActiveAssignment: currentActive, nextAssignableAssignment: nextAssignable };
  }, [activeWorkSession, currentWorkersAssignments, loadedWorkSessions, user?.id, visibleAssignmentDate]);

  const lastWorkedAssignment = useMemo(() => {
    if (currentWorkersAssignments.length === 0) {
      return null;
    }

    const sessionsForVisibleDate = loadedWorkSessions
      .filter((session) => moment(session.start_time).format('YYYY-MM-DD') === visibleAssignmentDate)
      .sort((a, b) => {
        const aTime = new Date(a.end_time ?? a.start_time).getTime();
        const bTime = new Date(b.end_time ?? b.start_time).getTime();
        return bTime - aTime;
      });

    const latestWorkedSession = sessionsForVisibleDate[0];
    if (!latestWorkedSession?.assignment_id) {
      return currentActiveAssignment;
    }

    return currentWorkersAssignments.find((assignment) => assignment.id === latestWorkedSession.assignment_id) || currentActiveAssignment;
  }, [currentWorkersAssignments, currentActiveAssignment, loadedWorkSessions, visibleAssignmentDate]);

  const lastOnSiteAssignment = useMemo(() => {
    if (!lastOnSiteAssignmentId) {
      return null;
    }
    return currentWorkersAssignments.find((assignment) => assignment.id === lastOnSiteAssignmentId) || null;
  }, [currentWorkersAssignments, lastOnSiteAssignmentId]);

  useEffect(() => {
    if (assignmentAtCurrentLocation?.id) {
      setLastOnSiteAssignmentId(assignmentAtCurrentLocation.id);
      return;
    }

    if (!checkedIn) {
      setLastOnSiteAssignmentId(null);
    }
  }, [assignmentAtCurrentLocation, checkedIn]);

  const { relevantAssignment, isSelectionLocked } = useMemo(() => {
    if (checkedIn) {
      return { 
        relevantAssignment: assignmentAtCurrentLocation || lastOnSiteAssignment || lastWorkedAssignment || currentActiveAssignment, 
        isSelectionLocked: true 
      };
    }

    // Manual selection always wins â€” don't let location polling override it
    if (selectedNextAssignmentId) {
      const manuallySelected = currentWorkersAssignments.find(a => a.id === selectedNextAssignmentId) || null;
      return { relevantAssignment: manuallySelected, isSelectionLocked: false };
    }
    
    // Auto-select based on proximity only if user hasn't manually chosen
    if (assignmentAtCurrentLocation) {
      return { relevantAssignment: assignmentAtCurrentLocation, isSelectionLocked: false };
    }

    const lastCheckoutAss = currentWorkersAssignments.find((assign: ProcessedAssignmentStepWithStatus) => assign.id === lastCheckoutAssignmentId);
    return { relevantAssignment: lastCheckoutAss || nextAssignableAssignment || null, isSelectionLocked: false };
  }, [checkedIn, currentActiveAssignment, assignmentAtCurrentLocation, currentWorkersAssignments, lastCheckoutAssignmentId, lastOnSiteAssignment, lastWorkedAssignment, selectedNextAssignmentId, nextAssignableAssignment]);

  const targetProjectLocation = useMemo(() => {
    const ass = relevantAssignment as any;
    if (ass?.type === 'project' && ass.project) {
      return { lat: ass.project.location.latitude, lon: ass.project.location.longitude };
    }
    if (ass?.type === 'common_location' && ass.location) {
      return { lat: ass.location.latitude ?? 0, lon: ass.location.longitude ?? 0 };
    }
    return null;
  }, [relevantAssignment]);

  const projectLocationName = useMemo(() => {
    const ass = relevantAssignment as any;
    if (ass?.type === 'project' && ass.project) return ass.project.name;
    if (ass?.type === 'common_location' && ass.location) return ass.location.name;
    return "Project Site";
  }, [relevantAssignment]);

  const backgroundGeofenceAssignments = useMemo<GeofenceAssignment[]>(() => {
    const geofences = currentWorkersAssignments.flatMap((assignment) => {
      const ass = assignment as any;
      const latitude = ass.type === 'project'
        ? ass.project?.location?.latitude
        : ass.location?.latitude;
      const longitude = ass.type === 'project'
        ? ass.project?.location?.longitude
        : ass.location?.longitude;

      if (latitude == null || longitude == null) {
        return [];
      }

      const radius = ass.type === 'project'
        ? (ass.project?.check_in_radius ?? DEFAULT_RADIUS)
        : DEFAULT_RADIUS;

      return [{
        id: assignment.id,
        latitude,
        longitude,
        radius,
        type: ass.type,
        status: assignment.id === activeWorkSession?.assignment_id ? 'active' : assignment.status,
      }];
    });

    if (relevantAssignment && !geofences.some((assignment) => assignment.id === relevantAssignment.id) && targetProjectLocation) {
      const ass = relevantAssignment as any;
      const radius = ass.type === 'project'
        ? (ass.project?.check_in_radius ?? DEFAULT_RADIUS)
        : DEFAULT_RADIUS;
      geofences.unshift({
        id: relevantAssignment.id,
        latitude: targetProjectLocation.lat,
        longitude: targetProjectLocation.lon,
        radius,
        type: ass.type,
        status: relevantAssignment.id === activeWorkSession?.assignment_id ? 'active' : relevantAssignment.status,
      });
    }

    return geofences;
  }, [activeWorkSession?.assignment_id, currentWorkersAssignments, relevantAssignment, targetProjectLocation]);

  const relevantRadius = useMemo(() => {
    const ass = relevantAssignment as any;
    if (!ass) return DEFAULT_RADIUS;
    return ass.type === 'project'
      ? (ass.project?.check_in_radius ?? DEFAULT_RADIUS)
      : DEFAULT_RADIUS;
  }, [relevantAssignment, DEFAULT_RADIUS]);

  const isNearby = distance !== null && distance < relevantRadius;

  const statusBadgeInfo = useMemo(() => {
    if (stableCheckedIn) {
      if (isNearby) return { label: t('worker.home.statusWorking'), type: 'active' };
      return { label: t('worker.home.statusOffSite'), type: 'warning' };
    }
    if (relevantAssignment) {
      if (isNearby) return { label: t('worker.home.statusReady'), type: 'success' };
      return { label: t('worker.home.statusAway'), type: 'warning' };
    }
    return null;
  }, [stableCheckedIn, isNearby, relevantAssignment, t]);

  const locationStatusText = useMemo(() => {
    if (!relevantAssignment) return t('worker.home.noAssignmentsToday');
    if (!locationReady) return t('worker.home.locating');
    if (!targetProjectLocation) return t('worker.home.noLocationCoords');
    if (isNearby) return t('worker.home.atSite', { name: projectLocationName });
    const displayDistance = distance ?? 0;
    const formattedDistance = displayDistance > 1000 ? `${(displayDistance / 1000).toFixed(1)}km` : `${Math.round(displayDistance)}m`;
    return t('worker.home.distanceFrom', { distance: formattedDistance, name: projectLocationName });
  }, [relevantAssignment, locationReady, targetProjectLocation, isNearby, distance, projectLocationName, t]);

  useEffect(() => { 
    // Load both projects and assignments on mount to avoid race condition
    Promise.all([
      loadInitialProjects(),
      fetchHomeData()
    ]);
  }, [fetchHomeData, loadInitialProjects]);

  // Ensure the session token is always fresh when the screen loads â€” skip when offline
  useEffect(() => {
    if (!isOffline) refreshUser();
  }, [isOffline]);

  // iOS only: detect tracking gaps caused by force-swipe.
  // When the app comes to the foreground and a work session is active, ask the
  // native module how long ago it last received a live location update.
  // A gap > 10 minutes means the process was killed (force-swipe or OS kill) and
  // geofencing was paused until iOS relaunched us. Show a warning so the worker knows.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;

    const checkGap = async () => {
      if (!checkedIn) { setTrackingGapSeconds(null); return; }
      try {
        const diag = await BackgroundLocation.getDiagnostics();
        const gap = (diag as any).trackingGapSeconds as number | undefined;
        setTrackingGapSeconds(typeof gap === 'number' ? gap : null);
      } catch {
        setTrackingGapSeconds(null);
      }
    };

    checkGap();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkGap();
    });
    return () => sub.remove();
  }, [checkedIn]);

  useEffect(() => {
    let timer: any;
    if (checkedIn && sessionStartTime) {
      timer = setInterval(() => {
        setElapsedTime(Math.floor((Date.now() - sessionStartTime) / 1000));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [checkedIn, sessionStartTime]);

  // Fetch worker location once and update every 10 seconds (independent of project selection)
  useEffect(() => {
    let intervalId: any;
    let isMounted = true;
    let inFlight = false;

    const currentPosition = async (accuracy: Location.Accuracy, timeoutMs: number) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          Location.getCurrentPositionAsync({ accuracy }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Location timeout')), timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const fetchAndSetLocation = async () => {
      // Two slow requests take longer than the 10 s interval; don't start a second one meanwhile.
      if (!isMounted || inFlight) return;
      inFlight = true;
      try {
        let location: Location.LocationObject;
        try {
          // Balanced (Wi-Fi / cell) is enough for the map and saves battery on real phones.
          location = await currentPosition(Location.Accuracy.Balanced, 5000);
        } catch {
          // No network position: the Android emulator only simulates GPS, and some phones have no
          // Wi-Fi / cell fix (outdoors, no networks around). Ask GPS once.
          location = await currentPosition(Location.Accuracy.High, 10000);
        }
        const { latitude, longitude } = location.coords;
        if (isMounted) {
          setWorkerMapLocation({ latitude, longitude });
          if (!locationReady) setLocationReady(true);
        }
      } catch (error) {
        console.log('[Home] Location fetch failed, trying last known:', error);
        // Try to get last known location as fallback
        try {
          const lastLocation = await Location.getLastKnownPositionAsync({ maxAge: 60000, requiredAccuracy: 100 });
          if (lastLocation && isMounted) {
            setWorkerMapLocation({ latitude: lastLocation.coords.latitude, longitude: lastLocation.coords.longitude });
            if (!locationReady) setLocationReady(true);
          }
        } catch {
          if (isMounted) {
            setLocationReady(false);
          }
        }
      } finally {
        inFlight = false;
      }
    };

    if (locationPermission === 'granted') {
      fetchAndSetLocation();
      intervalId = setInterval(fetchAndSetLocation, 10000);
    }
    return () => { isMounted = false; if (intervalId) clearInterval(intervalId); };
  }, [locationPermission]); // Removed targetProjectLocation dependency

  // Calculate distance whenever worker location OR target project changes
  useEffect(() => {
    if (workerMapLocation && targetProjectLocation) {
      const dist = getDistance(
        { latitude: workerMapLocation.latitude, longitude: workerMapLocation.longitude },
        { latitude: targetProjectLocation.lat, longitude: targetProjectLocation.lon }
      );
      console.log('[Home] Distance calculated:', dist, 'm | Worker:', workerMapLocation, '| Target:', targetProjectLocation);
      setDistance(dist);
    } else {
      setDistance(null);
    }
  }, [workerMapLocation, targetProjectLocation]);

  // Automatic check-in runs in native code (geofences). Send it the upcoming sites when the screen
  // opens, when the app comes back to the foreground and after every check-in or check-out.
  useEffect(() => {
    if (Platform.OS === 'web' || !user?.id || !userCompanyId) return;
    const identity = { workerId: user.id, companyId: userCompanyId, deviceToken, deviceSecret };
    // Forced on open and after a check-in or check-out; throttled on foreground.
    refreshAutoCheckIn(identity, { force: true });
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshAutoCheckIn(identity);
    });
    return () => sub.remove();
  }, [user?.id, userCompanyId, deviceToken, deviceSecret, checkedIn]);

  const startedSessionIdRef = useRef<string | null>(null);
  const isOnBreakRef = useRef(isOnBreak);
  isOnBreakRef.current = isOnBreak;

  useEffect(() => {
    const sessionId = activeWorkSession?.id ?? null;

    // Only start once per unique session â€” prevents re-firing when other deps change
    if (!sessionId || sessionId === startedSessionIdRef.current) {
      return;
    }
    if (!checkedIn || !user?.id || !userCompanyId || !deviceToken || !deviceSecret) {
      return;
    }
    if (backgroundGeofenceAssignments.length === 0) {
      return;
    }
    // Wait until the session's breaks are known, so a reopened app doesn't record during a break.
    if (!breaksLoaded) {
      return;
    }

    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !supabaseKey) {
      return;
    }

    startedSessionIdRef.current = sessionId;
    BackgroundLocation.start(
      user.id,
      activeWorkSession!.assignment_id,
      userCompanyId,
      JSON.stringify({ url: supabaseUrl, key: supabaseKey, locationName: projectLocationName }),
      deviceToken,
      deviceSecret,
      JSON.stringify(backgroundGeofenceAssignments),
      sessionId
    )
      .then(() => {
        console.log('Background location tracking started successfully');
        // Reopened during a break: native code keeps a stored break paused, but if its state was
        // lost (reinstall), pause it here.
        if (isOnBreakRef.current) {
          BackgroundLocation.pause().catch(() => {});
        }
        // Don't show toast here - iOS shows system notification, and this effect runs on app reopen/language change
        // Toast is shown only during actual check-in (see handleCheckIn)
      })
      .catch((error) => {
        console.error('Failed to start background location tracking:', error);
        startedSessionIdRef.current = null; // Allow retry on failure
        Alert.alert(
          t('worker.home.trackingError', { defaultValue: 'Tracking Error' }),
          t('worker.home.trackingErrorMsg', { defaultValue: 'Location tracking failed to start. Please check out and check in again.' })
        );
      });
  }, [activeWorkSession?.id, backgroundGeofenceAssignments, checkedIn, deviceSecret, deviceToken, user?.id, userCompanyId, breaksLoaded]);

  const handleCheckIn = async () => {
    if (checkedIn || !relevantAssignment || !targetProjectLocation) return;

    // STEP 1: Check all permissions BEFORE allowing check-in
    if (Platform.OS === 'android') {
      try {
        const foreground = await Location.getForegroundPermissionsAsync();
        const background = await Location.getBackgroundPermissionsAsync();
        const batteryOptDisabled = BackgroundLocation.isBatteryOptimizationDisabled();
        
        if (!foreground.granted || !background.granted || !batteryOptDisabled) {
          // Block check-in and show requirements modal
          setShowRequirementsModal(true);
          return; // Stop here - don't proceed with check-in
        }
      } catch (error) {
        console.error('Error checking permissions:', error);
      }
    }

    // STEP 2: Lock the button immediately before any async work to prevent double-tap races.
    setIsProcessingCheckInOut(true);
    setPendingAction('checking_in');

    try {
      const today = moment().format('YYYY-MM-DD');
      if (currentDate !== today) {
        if (isOffline) {
          Alert.alert(t('worker.home.connectToRefresh'), t('worker.home.connectToRefreshMsg'));
          return;
        }
        setCurrentDate(today);
        await fetchHomeData(true, today);
        Alert.alert(t('worker.home.scheduleRefreshed'), t('worker.home.scheduleRefreshedMsg'));
        return;
      }

      if (isOffline && currentWorkersAssignments.length === 0) {
        Alert.alert(t('worker.home.connectToRefresh'), t('worker.home.connectToRefreshMsg'));
        return;
      }

      if (!isOffline && user?.id && userCompanyId) {
        let liveAssignments;
        try {
          liveAssignments = await fetchAssignmentsForWorkers(userCompanyId, today, [user.id]);
        } catch (fetchErr) {
          console.warn('handleCheckIn: could not verify live assignments, proceeding with cached data.', fetchErr);
          liveAssignments = null;
        }

        if (liveAssignments !== null) {
          if (liveAssignments.length === 0) {
            await fetchHomeData(true, today);
            Alert.alert(t('worker.home.noAssignmentsOnline'), t('worker.home.noAssignmentsOnlineMsg'));
            return;
          }
          if (!liveAssignments.some((assignment) => assignment.id === relevantAssignment.id)) {
            await fetchHomeData(true, today);
            Alert.alert(t('worker.home.scheduleUpdated'), t('worker.home.scheduleUpdatedMsg'));
            return;
          }
        }
      }

      // Android needs background location for the location foreground service to keep running after
      // a restart. On iOS, "While using" is enough for tracking a session started in the app (the
      // blue indicator shows it); "Always" is only needed for automatic check-in.
      const { status: bgStatus } = await Location.getBackgroundPermissionsAsync();
      if (bgStatus !== 'granted' && Platform.OS !== 'ios') { Alert.alert(t('worker.home.backgroundLocationRequired'), t('worker.home.backgroundLocationMsg')); return; }

      let currentLocation;
      let checkInIsMock = false;
      try {
        // Use High accuracy for check-in, but with shorter timeout and fallback
        const locPromise = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Location timeout')), 5000)
        );
        const loc = await Promise.race([locPromise, timeoutPromise]) as any;
        currentLocation = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
        // Android flags readings from a fake GPS app. iOS doesn't expose this here (native tracking checks it).
        checkInIsMock = loc.mocked === true;
      } catch (err) {
        // Fallback: try to use last known location (max 30 seconds old)
        try {
          const lastLoc = await Location.getLastKnownPositionAsync({ maxAge: 30000, requiredAccuracy: 50 });
          if (lastLoc) {
            currentLocation = { latitude: lastLoc.coords.latitude, longitude: lastLoc.coords.longitude };
            checkInIsMock = (lastLoc as any).mocked === true;
          } else {
            throw new Error('No location available');
          }
        } catch {
          Alert.alert(t('worker.home.locationError'), t('worker.home.locationTimeout') || 'Could not get your location. Please try again.');
          return;
        }
      }

      const d = getDistance(currentLocation, { latitude: targetProjectLocation.lat, longitude: targetProjectLocation.lon });
      if (d > relevantRadius) { Alert.alert(t('worker.home.tooFar'), t('worker.home.tooFarMsg', { name: projectLocationName })); return; }

      await startWorkSession(relevantAssignment.id, currentLocation);
      if (checkInIsMock && user?.id && userCompanyId) {
        // Record that the check-in position came from a fake GPS app. The manager sees a warning for the day.
        saveLocalTransitionEvent({
          timestamp: new Date().toISOString(),
          type: 'periodic_update',
          companyId: userCompanyId,
          assignmentId: relevantAssignment.id,
          workerId: user.id,
          location: currentLocation,
          notes: 'Check-in location [MOCK_LOCATION]',
        });
      }
      Toast.show({ type: 'success', text1: t('worker.home.checkedInToast'), text2: t('worker.home.checkedInToastSub', { name: projectLocationName }) });
      setSelectedNextAssignmentId(null);
    } catch (err: any) {
      Alert.alert(t('worker.home.checkInFailed'), err.message);
    } finally {
      setIsProcessingCheckInOut(false);
      setPendingAction(null);
    }
  };

  // Gets the position for check-out. iPhones can need longer than Android to get a fix (indoors, first
  // fix after launch), so iOS waits 20 s. If no fresh fix arrives, fall back to a recent known position
  // (max 5 min old) instead of failing. Returns null only if neither is available.
  const fetchCheckoutLocation = async (): Promise<{ latitude: number; longitude: number } | null> => {
    const timeoutMs = Platform.OS === 'ios' ? 20000 : 10000;
    try {
      const loc: any = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Location timeout')), timeoutMs)),
      ]);
      return { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
    } catch {
      try {
        const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
        if (last) return { latitude: last.coords.latitude, longitude: last.coords.longitude };
      } catch {
        // fall through to null
      }
      return null;
    }
  };

  const handleCheckOut = async () => {
    if (!activeWorkSession) return;
    setIsBreakModalVisible(true);
    setIsLoadingCheckoutLocation(true);
    // Get GPS in background while user fills break duration. The promise is kept so that
    // "Confirm" can wait for it if the user is faster than the GPS.
    pendingCheckoutLocationRef.current = null;
    const inFlight = fetchCheckoutLocation().then((loc) => {
      pendingCheckoutLocationRef.current = loc;
      setIsLoadingCheckoutLocation(false);
      return loc;
    });
    checkoutLocationPromiseRef.current = inFlight;
  };

  const handleBreakConfirm = async (breakMinutes: number) => {
    if (!activeWorkSession) return;

    // Never fail silently: wait for the GPS read that is still running, retry once if it failed,
    // and tell the worker (keeping the dialog open) if there is still no position.
    let currentLocation = pendingCheckoutLocationRef.current;
    if (!currentLocation && checkoutLocationPromiseRef.current) {
      currentLocation = await checkoutLocationPromiseRef.current;
    }
    if (!currentLocation) {
      setIsLoadingCheckoutLocation(true);
      currentLocation = await fetchCheckoutLocation();
      setIsLoadingCheckoutLocation(false);
    }
    if (!currentLocation) {
      Alert.alert(
        t('worker.home.locationError'),
        t('worker.home.locationTimeout') || 'Could not get your location. Please try again.'
      );
      return;
    }

    setIsBreakModalVisible(false);
    setIsProcessingCheckInOut(true);
    setPendingAction('checking_out');

    try {
      await endWorkSession(activeWorkSession.id, currentLocation, breakMinutes);
      await BackgroundLocation.stop();
      await cancelBreakReminder();
      startedSessionIdRef.current = null;
      Toast.show({ type: 'info', text1: t('worker.home.checkedOutToast'), text2: t('worker.home.checkedOutToastSub', { name: projectLocationName }) });
      setElapsedTime(0);
      setSelectedNextAssignmentId(null);
    } catch (err: any) {
      Alert.alert(t('worker.home.checkOutFailed'), err.message);
    } finally {
      setIsProcessingCheckInOut(false);
      setPendingAction(null);
      pendingCheckoutLocationRef.current = null;
      checkoutLocationPromiseRef.current = null;
    }
  };

  const handleBreakCancel = () => {
    setIsBreakModalVisible(false);
    setIsLoadingCheckoutLocation(false);
    pendingCheckoutLocationRef.current = null;
    checkoutLocationPromiseRef.current = null;
  };

  // ---- Break button ----
  const BREAK_REMINDER_MINUTES = 60;
  const breakReminderIdRef = useRef<string | null>(null);
  const [isTogglingBreak, setIsTogglingBreak] = useState(false);

  const cancelBreakReminder = async () => {
    const id = breakReminderIdRef.current;
    breakReminderIdRef.current = null;
    if (id) {
      try { await Notifications.cancelScheduledNotificationAsync(id); } catch {}
    }
  };

  const handleStartBreak = async () => {
    if (!activeWorkSession || isOnBreak || isTogglingBreak) return;
    setIsTogglingBreak(true);
    try {
      await startBreak();
      Toast.show({ type: 'info', text1: t('worker.home.breakStartedToast'), text2: t('worker.home.breakStartedToastSub') });
      try {
        breakReminderIdRef.current = await Notifications.scheduleNotificationAsync({
          content: {
            title: t('worker.home.breakReminderTitle'),
            body: t('worker.home.breakReminderBody', { minutes: BREAK_REMINDER_MINUTES }),
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: BREAK_REMINDER_MINUTES * 60 },
        });
      } catch {
        // No notification permission: the break still works.
      }
    } catch (err: any) {
      Alert.alert(t('worker.home.breakFailed'), err?.message ?? '');
    } finally {
      setIsTogglingBreak(false);
    }
  };

  const handleEndBreak = async () => {
    if (!isOnBreak || isTogglingBreak) return;
    setIsTogglingBreak(true);
    try {
      await endBreak();
      await cancelBreakReminder();
      Toast.show({ type: 'success', text1: t('worker.home.breakEndedToast') });
    } catch (err: any) {
      Alert.alert(t('worker.home.breakFailed'), err?.message ?? '');
    } finally {
      setIsTogglingBreak(false);
    }
  };

  // Minutes recorded with the break button (an open break counts up to now). The session timer
  // re-renders this screen every second, which keeps the numbers current.
  const nowForBreaks = Date.now();
  const recordedBreakMinutes = Math.round(activeBreaks.reduce((sum, b) => {
    const start = new Date(b.start_time).getTime();
    const end = b.end_time ? new Date(b.end_time).getTime() : nowForBreaks;
    return sum + Math.max(0, end - start);
  }, 0) / 60000);
  const openBreak = activeBreaks.find(b => !b.end_time) ?? null;
  const breakElapsedSeconds = openBreak ? Math.max(0, Math.floor((nowForBreaks - new Date(openBreak.start_time).getTime()) / 1000)) : 0;

  const handleNavigate = () => {
    if (!targetProjectLocation) return;
    const { lat, lon } = targetProjectLocation;
    const label = encodeURIComponent(projectLocationName);
    const url = Platform.select({
      ios: `maps:0,0?q=${label}@${lat},${lon}`,
      android: `geo:0,0?q=${lat},${lon}(${label})`,
      default: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
    });
    Linking.openURL(url);
  };

  const isActuallyProcessing = isProcessingCheckInOut || pendingAction !== null;
  const buttonDisabled = isDataLoading || (stableCheckedIn ? false : (!isNearby || !relevantAssignment || !targetProjectLocation));

  useEffect(() => {
    if (workerMapLocation && targetProjectLocation) {
      const latDelta = Math.abs(workerMapLocation.latitude - targetProjectLocation.lat) * 1.5;
      const lonDelta = Math.abs(workerMapLocation.longitude - targetProjectLocation.lon) * 1.5;
      setMapRegion({
        latitude: (workerMapLocation.latitude + targetProjectLocation.lat) / 2,
        longitude: (workerMapLocation.longitude + targetProjectLocation.lon) / 2,
        latitudeDelta: Math.max(latDelta, 0.005),
        longitudeDelta: Math.max(lonDelta, 0.005),
      });
    } else if (workerMapLocation) {
      setMapRegion({ latitude: workerMapLocation.latitude, longitude: workerMapLocation.longitude, latitudeDelta: 0.005, longitudeDelta: 0.005 });
    } else if (targetProjectLocation) {
      setMapRegion({ latitude: targetProjectLocation.lat, longitude: targetProjectLocation.lon, latitudeDelta: 0.005, longitudeDelta: 0.005 });
    }
  }, [workerMapLocation, targetProjectLocation]);

  const handleSelectAssignment = (assignmentId: string) => {
    setSelectedNextAssignmentId(assignmentId);
    setIsAssignmentSelectionModalVisible(false);
    const assignment = currentWorkersAssignments.find(a => a.id === assignmentId) as any;
    if (!assignment) return;
    const lat = assignment.type === 'project' ? assignment.project?.location?.latitude : assignment.location?.latitude;
    const lon = assignment.type === 'project' ? assignment.project?.location?.longitude : assignment.location?.longitude;
    if (lat == null || lon == null) return;
    if (mapRef.current) {
      const latDelta = workerMapLocation ? Math.max(Math.abs(workerMapLocation.latitude - lat) * 1.5, 0.005) : 0.005;
      const lonDelta = workerMapLocation ? Math.max(Math.abs(workerMapLocation.longitude - lon) * 1.5, 0.005) : 0.005;
      mapRef.current.animateToRegion({
        latitude: workerMapLocation ? (workerMapLocation.latitude + lat) / 2 : lat,
        longitude: workerMapLocation ? (workerMapLocation.longitude + lon) / 2 : lon,
        latitudeDelta: latDelta,
        longitudeDelta: lonDelta,
      }, 600);
    }
  };

  if (locationPermission !== null && locationPermission !== 'granted') {
    return (
      <View style={styles.centered}>
        <Ionicons name="location-outline" size={64} color={theme.colors.primary} />
        <Text style={styles.pageTitle} fontType="bold">{t('worker.home.locationRequired')}</Text>
        <Text style={styles.pageSubtitle}>{t('worker.home.locationRequiredSub')}</Text>
        <Button title={t('worker.home.grantPermission')} onPress={requestPermissionAgain} style={{ marginTop: 20 }} />
      </View>
    );
  }

  // Proximity ratio: 0 = far, 1 = on site
  const proximityRatio = (() => {
    if (!targetProjectLocation || distance === null) return 0;
    if (isNearby) return 1;
    const approachZone = relevantRadius * 4;
    return Math.max(0, 1 - (distance - relevantRadius) / approachZone);
  })();

  const proximityColor = isNearby
    ? theme.colors.success
    : proximityRatio > 0.6
      ? theme.colors.warning
      : theme.colors.disabledText;

  const circleButtonActive = stableCheckedIn || isNearby;


  return (
    <AnimatedScreen>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={[theme.colors.primary]} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pageHeader}>
          <Logo />
          <View style={styles.headerRight}>
            {isSyncingToCloud && (
              <View style={styles.syncPill}>
                <ActivityIndicator size="small" color={theme.colors.bodyText} style={{ transform: [{ scale: 0.6 }] }} />
                <Text style={styles.syncText} fontType="medium">{t('worker.home.syncing')}</Text>
              </View>
            )}
            <Text style={styles.dateText}>{moment().format('ddd, D MMM')}</Text>
          </View>
        </View>

        {isOffline && (
          <View style={styles.offlineBanner}>
            <Ionicons name="cloud-offline-outline" size={16} color={theme.statusColors.pendingText} />
            <Text style={styles.offlineBannerText} fontType="medium">
              {stableCheckedIn ? t('worker.home.offlineBannerCheckedIn') : t('worker.home.offlineBanner')}
            </Text>
          </View>
        )}

        {isDisabled && (
          <View style={styles.disabledBanner}>
            <Ionicons name="ban-outline" size={16} color={theme.colors.errorText} />
            <Text style={styles.disabledBannerText} fontType="medium">
              {t('worker.home.accountDisabled', { defaultValue: 'Your account has been disabled. Contact your manager for assistance.' })}
            </Text>
          </View>
        )}

        {Platform.OS === 'ios' && stableCheckedIn && trackingGapSeconds !== null && trackingGapSeconds > 600 && (
          <View style={styles.trackingGapBanner}>
            <Ionicons name="warning-outline" size={16} color={theme.statusColors.pendingText} />
            <Text style={styles.trackingGapBannerText} fontType="medium">
              {t('worker.home.trackingPausedBanner', {
                minutes: Math.round(trackingGapSeconds / 60),
                defaultValue: `Location tracking was paused for ~${Math.round(trackingGapSeconds / 60)} min (app was closed). Your hours are still recorded.`,
              })}
            </Text>
          </View>
        )}

        <View style={styles.homeContent}>

          {relevantAssignment ? (
            <View style={[styles.projectCard, isDataLoading && { opacity: 0.6 }]}>
              <Text style={styles.projectCardLabel} fontType="medium">
                {stableCheckedIn ? t('worker.home.currentlyWorkingAt') : t('worker.home.nextAssignment')}
              </Text>
              <TouchableOpacity
                onPress={() => !isSelectionLocked && !isDataLoading && setIsAssignmentSelectionModalVisible(true)}
                disabled={isSelectionLocked || isDataLoading}
                style={styles.projectNameRow}
              >
                <Text style={styles.projectName} fontType="bold" numberOfLines={1}>{projectLocationName}</Text>
                {!isSelectionLocked && <Ionicons name="chevron-down" size={16} color={theme.colors.bodyText} />}
              </TouchableOpacity>
              {!stableCheckedIn && (
                <View style={styles.projectCardBottom}>
                  <Text style={styles.projectAddress} numberOfLines={1}>
                    {(relevantAssignment as any).project?.address || (relevantAssignment as any).location?.name || ''}
                  </Text>
                  {targetProjectLocation && (
                    <TouchableOpacity onPress={handleNavigate} style={styles.navigateBtn} disabled={isDataLoading}>
                      <Ionicons name="navigate-outline" size={13} color={theme.colors.headingText} />
                      <Text style={styles.navigateBtnText} fontType="medium">{t('worker.home.navigate')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
              {stableCheckedIn && sessionStartTime && (
                <Text style={styles.sessionStartText}>
                  {t('worker.home.sessionStarted', { time: moment(sessionStartTime).format('HH:mm') })}
                </Text>
              )}
            </View>
          ) : !isDataLoading ? (
            <View style={styles.emptyProjectCard}>
              <Ionicons name="calendar-outline" size={20} color={theme.colors.disabledText} />
              <Text style={styles.emptyProjectText} fontType="medium">{t('worker.home.noAssignmentsToday')}</Text>
            </View>
          ) : (
            <View style={styles.projectCard}>
              <ActivityIndicator size="small" color={theme.colors.primary} />
            </View>
          )}

          {stableCheckedIn && isOnBreak && (
            <View style={styles.breakBanner}>
              <Ionicons name="cafe-outline" size={16} color={theme.statusColors.pendingText} />
              <Text style={styles.breakBannerText} fontType="medium">
                {t('worker.home.onBreakBanner', { time: openBreak ? moment(openBreak.start_time).format('HH:mm') : '' })}
              </Text>
            </View>
          )}

          <View style={styles.circleSection}>
            <View style={[styles.circleOuter, stableCheckedIn ? (isOnBreak ? styles.circleOuterOnBreak : styles.circleOuterCheckedIn) : circleButtonActive ? styles.circleOuterReady : styles.circleOuterFar]}>
              <TouchableOpacity
                onPress={stableCheckedIn ? (isOnBreak ? handleEndBreak : handleCheckOut) : handleCheckIn}
                disabled={isDisabled || (!isNearby && !stableCheckedIn) || buttonDisabled || isActuallyProcessing || isTogglingBreak}
                style={[styles.circleButton, stableCheckedIn ? (isOnBreak ? styles.circleButtonOnBreak : styles.circleButtonCheckedIn) : circleButtonActive ? styles.circleButtonReady : styles.circleButtonFar]}
                activeOpacity={0.85}
              >
                {isActuallyProcessing || isTogglingBreak ? (
                  <ActivityIndicator size="large" color={theme.colors.cardBackground} />
                ) : stableCheckedIn && isOnBreak ? (
                  <>
                    <Ionicons name="cafe" size={22} color="rgba(255,255,255,0.85)" />
                    <Text style={styles.circleTimer} fontType="medium">
                      {`${Math.floor(breakElapsedSeconds / 3600).toString().padStart(2, '0')}:${Math.floor((breakElapsedSeconds % 3600) / 60).toString().padStart(2, '0')}:${(breakElapsedSeconds % 60).toString().padStart(2, '0')}`}
                    </Text>
                    <Text style={styles.circleSubLabel}>{t('worker.home.onBreak')}</Text>
                  </>
                ) : stableCheckedIn && sessionStartTime ? (
                  <>
                    <Text style={styles.circleTimer} fontType="medium">
                      {`${Math.floor(elapsedTime / 3600).toString().padStart(2, '0')}:${Math.floor((elapsedTime % 3600) / 60).toString().padStart(2, '0')}:${(elapsedTime % 60).toString().padStart(2, '0')}`}
                    </Text>
                    <Text style={styles.circleSubLabel}>{t('worker.home.timeElapsed') || 'time elapsed'}</Text>
                  </>
                ) : (
                  <Text style={[styles.circleLabel, (!circleButtonActive || isDisabled) && styles.circleLabelDisabled]} fontType="medium">
                    {isDisabled ? t('worker.home.disabled', { defaultValue: 'Disabled' }) : isDataLoading ? '...' : !relevantAssignment ? t('worker.home.noAssignments') : t('worker.home.checkIn')}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
            {stableCheckedIn && (
              <View style={styles.sessionActionsRow}>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    onPress={isOnBreak ? handleEndBreak : handleStartBreak}
                    disabled={isActuallyProcessing || isTogglingBreak || !breaksLoaded}
                    style={[styles.breakButton, isOnBreak && styles.breakButtonActive, (isTogglingBreak || !breaksLoaded) && { opacity: 0.6 }]}
                    accessibilityRole="button"
                  >
                    <Ionicons name={isOnBreak ? 'play-circle-outline' : 'cafe-outline'} size={18} color={isOnBreak ? theme.colors.cardBackground : theme.colors.headingText} />
                    <Text style={[styles.breakButtonText, isOnBreak && styles.breakButtonTextActive]} fontType="medium">
                      {isOnBreak ? t('worker.home.endBreak') : t('worker.home.startBreak')}
                    </Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={handleCheckOut}
                  disabled={buttonDisabled || isActuallyProcessing || isTogglingBreak}
                  style={styles.checkOutButton}
                >
                  <Ionicons name="stop-circle-outline" size={18} color={theme.colors.cardBackground} />
                  <Text style={styles.checkOutButtonText} fontType="regular">{t('worker.home.checkOut')}</Text>
                </TouchableOpacity>
              </View>
            )}
            {stableCheckedIn && !isOnBreak && recordedBreakMinutes > 0 && (
              <Text style={styles.breakTotalText}>
                {t('worker.home.breaksToday', { minutes: recordedBreakMinutes, count: activeBreaks.length })}
              </Text>
            )}
          </View>

          {!stableCheckedIn && relevantAssignment && targetProjectLocation && (
            <View style={styles.proximityCard}>
              <View style={styles.proximityTopRow}>
                <Text style={[styles.proximityStatusText, { color: proximityColor }]} fontType="medium">
                  {isNearby
                    ? (t('worker.home.statusReady') || 'Ready to check in')
                    : !locationReady
                      ? (t('worker.home.locating') || 'Getting location...')
                      : (t('worker.home.statusAway') || 'Not on site')}
                </Text>
                {!isNearby && locationReady && distance !== null ? (
                  <Text style={[styles.proximityDistance, { color: proximityColor }]} fontType="bold">
                    {distance > 1000 ? `${(distance / 1000).toFixed(1)} km` : `${Math.round(distance)} m`}
                  </Text>
                ) : isNearby ? (
                  <Ionicons name="checkmark-circle" size={22} color={theme.colors.success} />
                ) : null}
              </View>
              <View style={styles.proximityBarTrack}>
                <View style={[styles.proximityBarFill, { width: `${Math.round(proximityRatio * 100)}%` as any, backgroundColor: proximityColor }]} />
              </View>
              {!isNearby && locationReady && (
                <Text style={styles.proximityHint}>
                  {t('worker.home.checkInZone', { meters: relevantRadius })}
                </Text>
              )}
            </View>
          )}

        </View>
      </ScrollView>

      <AssignmentSelectionModal
        isVisible={isAssignmentSelectionModalVisible}
        onClose={() => setIsAssignmentSelectionModalVisible(false)}
        assignments={currentWorkersAssignments}
        onSelectAssignment={handleSelectAssignment}
        currentSelectedId={selectedNextAssignmentId || relevantAssignment?.id || null}
      />
      <BreakDurationModal
        visible={isBreakModalVisible}
        workedMinutes={activeWorkSession ? Math.floor((Date.now() - new Date(activeWorkSession.start_time).getTime()) / 60000) : 0}
        recordedBreakMinutes={recordedBreakMinutes}
        recordedBreakCount={activeBreaks.length}
        onConfirm={handleBreakConfirm}
        onCancel={handleBreakCancel}
        isLoading={isProcessingCheckInOut || isLoadingCheckoutLocation}
      />

      {/* Check-In Requirements Modal */}
      <CheckInRequirementsModal
        visible={showRequirementsModal}
        onDismiss={() => setShowRequirementsModal(false)}
        onAllRequirementsMet={() => {
          setShowRequirementsModal(false);
          // Automatically proceed with check-in now that requirements are met
          handleCheckIn();
        }}
      />
    </AnimatedScreen>
  );
}

const CIRCLE_SIZE = 200;
// Darker than theme.colors.warning so white text on it stays readable.
const BREAK_COLOR = '#D97706';

const styles = StyleSheet.create({
  scrollContent: { paddingBottom: theme.spacing(5), flexGrow: 1 },
  pageHeader: { paddingTop: theme.spacing(4), paddingBottom: theme.spacing(2), paddingHorizontal: theme.spacing(3), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  syncPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.primaryMuted, borderRadius: theme.radius.pill, paddingHorizontal: 8, paddingVertical: 3, gap: 2 },
  syncText: { fontSize: 11, color: theme.colors.bodyText },
  dateText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  offlineBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.warningMuted, borderRadius: theme.radius.md, marginHorizontal: theme.spacing(3), marginBottom: theme.spacing(1.5), paddingHorizontal: theme.spacing(1.5), paddingVertical: 10, gap: 8 },
  offlineBannerText: { fontSize: theme.fontSizes.sm, color: theme.statusColors.pendingText, flex: 1 },
  disabledBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.errorBackground, borderRadius: theme.radius.md, marginHorizontal: theme.spacing(3), marginBottom: theme.spacing(1.5), paddingHorizontal: theme.spacing(1.5), paddingVertical: 10, gap: 8 },
  disabledBannerText: { fontSize: theme.fontSizes.sm, color: theme.colors.errorText, flex: 1 },
  trackingGapBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.warningMuted, borderRadius: theme.radius.md, marginHorizontal: theme.spacing(3), marginBottom: theme.spacing(1.5), paddingHorizontal: theme.spacing(1.5), paddingVertical: 10, gap: 8 },
  trackingGapBannerText: { fontSize: theme.fontSizes.sm, color: theme.statusColors.pendingText, flex: 1 },
  homeContent: { paddingHorizontal: theme.spacing(3), gap: theme.spacing(2.5), paddingTop: theme.spacing(1) },
  projectCard: { backgroundColor: theme.colors.cardBackground, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.cardBorder, padding: theme.spacing(2) },
  projectCardLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 4 },
  projectNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  projectName: { fontSize: 18, color: theme.colors.headingText, flexShrink: 1 },
  // Rows inside the white cards are Themed Views, which default to the gray page background.
  projectCardBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, backgroundColor: 'transparent' },
  projectAddress: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, flex: 1 },
  navigateBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: theme.colors.cardBackground, borderWidth: 1, borderColor: theme.colors.borderColor, paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.pill, marginLeft: 8 },
  navigateBtnText: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  sessionStartText: { fontSize: theme.fontSizes.sm, color: theme.colors.disabledText, marginTop: 4 },
  emptyProjectCard: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1), backgroundColor: theme.colors.cardBackground, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.cardBorder, padding: theme.spacing(2) },
  emptyProjectText: { fontSize: theme.fontSizes.md, color: theme.colors.disabledText },
  circleSection: { alignItems: 'center', paddingVertical: theme.spacing(2), gap: theme.spacing(2) },
  circleOuter: { width: CIRCLE_SIZE + 24, height: CIRCLE_SIZE + 24, borderRadius: (CIRCLE_SIZE + 24) / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  // The halo is a white ring with the card outline, like the cards on this page.
  circleOuterReady: { borderColor: theme.colors.cardBorder, backgroundColor: theme.colors.cardBackground },
  circleOuterCheckedIn: { borderColor: theme.colors.cardBorder, backgroundColor: theme.colors.cardBackground },
  circleOuterFar: { borderColor: theme.colors.cardBorder, backgroundColor: theme.colors.cardBackground },
  circleButton: { width: CIRCLE_SIZE, height: CIRCLE_SIZE, borderRadius: CIRCLE_SIZE / 2, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 6, borderColor: 'rgba(0,0,0,0.08)', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  circleButtonReady: { backgroundColor: theme.colors.primary, borderColor: 'rgba(255,255,255,0.15)' },
  circleButtonCheckedIn: { backgroundColor: theme.colors.headingText, borderColor: 'rgba(255,255,255,0.1)' },
  circleButtonFar: { backgroundColor: theme.colors.cardBorder, borderColor: theme.colors.cardBorder, shadowOpacity: 0.08, elevation: 4 },
  circleTimer: { fontSize: 28, color: theme.colors.cardBackground, letterSpacing: 1, textAlign: 'center' },
  circleSubLabel: { fontSize: theme.fontSizes.xs, color: 'rgba(255,255,255,0.6)', textTransform: 'uppercase', letterSpacing: 1, textAlign: 'center' },
  circleLabel: { fontSize: theme.fontSizes.lg, color: theme.colors.cardBackground, textTransform: 'uppercase', letterSpacing: 1.5, textAlign: 'center', paddingHorizontal: theme.spacing(1) },
  circleLabelDisabled: { color: theme.colors.disabledText },
  checkOutButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.colors.danger, paddingHorizontal: theme.spacing(3), paddingVertical: theme.spacing(1.5), borderRadius: theme.radius.pill },
  checkOutButtonText: { fontSize: theme.fontSizes.md, color: theme.colors.cardBackground },
  sessionActionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing(1.5), flexWrap: 'wrap' },
  breakButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.colors.cardBackground, borderWidth: 1, borderColor: theme.colors.borderColor, paddingHorizontal: theme.spacing(3), paddingVertical: theme.spacing(1.5), borderRadius: theme.radius.pill },
  breakButtonActive: { backgroundColor: BREAK_COLOR, borderColor: BREAK_COLOR },
  breakButtonText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  breakButtonTextActive: { color: theme.colors.cardBackground },
  breakTotalText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  breakBanner: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1), backgroundColor: theme.colors.warningMuted, borderRadius: theme.radius.md, paddingHorizontal: theme.spacing(1.5), paddingVertical: theme.spacing(1.25) },
  breakBannerText: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.statusColors.pendingText, lineHeight: 20 },
  circleOuterOnBreak: { borderColor: 'rgba(217,119,6,0.35)', backgroundColor: 'rgba(217,119,6,0.08)' },
  circleButtonOnBreak: { backgroundColor: BREAK_COLOR, borderColor: 'rgba(255,255,255,0.15)' },
  proximityCard: { backgroundColor: theme.colors.cardBackground, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.cardBorder, padding: theme.spacing(2), gap: theme.spacing(1.5) },
  proximityTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'transparent' },
  proximityStatusText: { fontSize: theme.fontSizes.md, flex: 1 },
  proximityDistance: { fontSize: 22, letterSpacing: -0.5 },
  proximityBarTrack: { width: '100%', height: 6, backgroundColor: theme.colors.cardBorder, borderRadius: theme.radius.pill, overflow: 'hidden' },
  proximityBarFill: { height: 6, borderRadius: theme.radius.pill, minWidth: 6 },
  proximityHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 10, color: theme.colors.bodyText },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginTop: theme.spacing(2), textAlign: 'center' },
  pageSubtitle: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, marginTop: 6, textAlign: 'center' },
});




