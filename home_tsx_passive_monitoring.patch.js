/**
 * MANUAL PATCH FOR home.tsx
 * 
 * Add this code after line 468 (after "}, [workerMapLocation, targetProjectLocation]);")
 * and BEFORE "const startedSessionIdRef = useRef<string | null>(null);"
 */

// Add this ref
const passiveMonitoringStarted = useRef(false);

// Add this useEffect BEFORE the active tracking useEffect
useEffect(() => {
  const startPassiveMonitoring = async () => {
    if (checkedIn) {
      if (passiveMonitoringStarted.current) {
        try {
          await BackgroundLocation.stopGeofenceMonitoring();
          passiveMonitoringStarted.current = false;
          console.log('Passive monitoring stopped (checked in)');
        } catch (err) {}
      }
      return;
    }

    const autoEnabled = await AsyncStorage.getItem('auto_checkin_enabled');
    if (autoEnabled !== 'true' || currentWorkersAssignments.length === 0) {
      if (passiveMonitoringStarted.current) {
        try {
          await BackgroundLocation.stopGeofenceMonitoring();
          passiveMonitoringStarted.current = false;
        } catch (err) {}
      }
      return;
    }

    const hour = moment().hour();
    if (hour >= 0 && hour < 5) return;

    if (!passiveMonitoringStarted.current && user?.id && backgroundGeofenceAssignments.length > 0) {
      try {
        await BackgroundLocation.startGeofenceMonitoring(user.id, JSON.stringify(backgroundGeofenceAssignments));
        passiveMonitoringStarted.current = true;
        console.log(`Passive monitoring started (${backgroundGeofenceAssignments.length} geofences)`);
      } catch (err) {
        console.error('Failed to start passive monitoring:', err);
      }
    }
  };

  startPassiveMonitoring();
}, [checkedIn, currentWorkersAssignments, user?.id, backgroundGeofenceAssignments]);
