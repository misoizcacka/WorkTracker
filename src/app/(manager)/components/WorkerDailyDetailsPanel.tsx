import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, ActivityIndicator, Platform } from 'react-native';
import { Image } from '../../../components/SecureImage';
import { getAvatarPublicUrl } from '../../../services/profile';
import moment from 'moment';

import { Text } from '~/components/Themed';
import { theme } from '~/theme';
import { supabase } from '~/utils/supabase';
import DailyWorkerMap from '~/components/DailyWorkerMap';
import { Assignment, LocationEvent, useMapGeoJSON } from '~/hooks/useMapGeoJSON';
import { Ionicons } from '@expo/vector-icons';
import { Region } from 'react-native-maps';
import { EmployeesContext, EmployeesContextType } from '~/context/EmployeesContext';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { useSession } from '~/context/AuthContext';
import { fetchRouteReplayEnabled } from '~/services/privacySettings';
import { FeatureCollection } from 'geojson';

const EMPTY_COLLECTION: FeatureCollection<any> = { type: 'FeatureCollection', features: [] };

const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// Define distinct colors for each work session (matching useMapGeoJSON.ts)
const sessionColors = [
  '#10B981', // Green
  '#3B82F6', // Blue
  '#F59E0B', // Amber
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#6366F1', // Indigo
];

interface DailyEvent {
  event_id: string;
  event_timestamp: string;
  event_type: 'enter_geofence' | 'exit_geofence' | 'checkin' | 'checkout' | 'checkout_at_location';
  ref_name: string;
  ref_address: string;
  latitude: number;
  longitude: number;
  work_session_id?: string; // For check-in/check-out events
}

interface DailySummary {
  worker_full_name: string;
  worker_avatar_url: string | null;
  total_hours_worked: number;
  total_break_minutes: number;
  total_work_sessions: number;
  projects_worked_on: string[];
  approx_travelled_km: number;
  first_session_start_time: string | null;
  last_session_end_time_or_eod: string | null;
}

interface WorkerDailyDetailsPanelProps {
  workerId: string | undefined;
  date: Date;
}

const haversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); // Fixed formula
  return R * c;
};

const WorkerDailyDetailsPanel = ({ workerId, date }: WorkerDailyDetailsPanelProps) => {
  const { t } = useTranslation();
  const { getEmployeeById } = React.useContext(EmployeesContext) as EmployeesContextType;
  const [events, setEvents] = useState<DailyEvent[]>([]); // Geofence transitions + checkout events (for timeline)
  const [allLocationEvents, setAllLocationEvents] = useState<LocationEvent[]>([]); // ALL events for map
  const [workSessions, setWorkSessions] = useState<any[]>([]); // Work sessions for the day
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [mapRegion, setMapRegion] = useState<Region | undefined>(undefined);
  const [mapZoom, setMapZoom] = useState<number | undefined>(undefined);
  const [projects, setProjects] = useState<any[]>([]);
  const [commonLocations, setCommonLocations] = useState<any[]>([]);
  // Readings from a fake GPS app (flagged by the phone as [MOCK_LOCATION]) on the selected day.
  const [mockLocationCount, setMockLocationCount] = useState(0);
  
  // Infinite scroll pagination for events
  const [displayedEventCount, setDisplayedEventCount] = useState(50);
  const EVENTS_PER_PAGE = 50;

  // Use allLocationEvents for map (includes active/passive tracking)
  const locationEvents: LocationEvent[] = allLocationEvents;

  const assignments: any[] = useMemo(() => {
    interface Visit {
      startTime: string;
      endTime: string;
      isStillThere?: boolean;
    }
    
    interface GroupedProject {
      id: string;
      name: string;
      address: string;
      lat: number;
      lng: number;
      visits: Visit[];
      totalDurationMinutes: number;
    }
    
    const projectGroups: Map<string, GroupedProject> = new Map();
    const activeVisits: Map<string, string> = new Map(); // name -> startTime

    // Helper to find project/location details
    const getSiteDetails = (name: string) => {
      const p = projects.find(p => p.name === name);
      if (p) return { lat: p.latitude, lng: p.longitude, address: p.address || '', id: p.id };
      const cl = commonLocations.find(l => l.name === name);
      if (cl) return { lat: Number(cl.latitude), lng: Number(cl.longitude), address: cl.address || '', id: cl.id };
      return null;
    };

    events.forEach((event) => {
      if (event.event_type === 'enter_geofence') {
        activeVisits.set(event.ref_name, event.event_timestamp);
      } else if (event.event_type === 'exit_geofence') {
        const startTime = activeVisits.get(event.ref_name);
        if (startTime) {
          const details = getSiteDetails(event.ref_name);
          if (details) {
            const existing = projectGroups.get(event.ref_name);
            const visit: Visit = { startTime, endTime: event.event_timestamp };
            const duration = moment(visit.endTime).diff(moment(visit.startTime), 'minutes');
            
            if (existing) {
              existing.visits.push(visit);
              existing.totalDurationMinutes += duration;
            } else {
              projectGroups.set(event.ref_name, {
                ...details,
                name: event.ref_name,
                visits: [visit],
                totalDurationMinutes: duration
              });
            }
          }
          activeVisits.delete(event.ref_name);
        }
      } else if (event.event_type === 'checkout_at_location') {
        // Handle checkout events - close any active visit for this location
        const startTime = activeVisits.get(event.ref_name);
        if (startTime) {
          const details = getSiteDetails(event.ref_name);
          if (details) {
            const existing = projectGroups.get(event.ref_name);
            const visit: Visit = { startTime, endTime: event.event_timestamp };
            const duration = moment(visit.endTime).diff(moment(visit.startTime), 'minutes');
            
            if (existing) {
              existing.visits.push(visit);
              existing.totalDurationMinutes += duration;
            } else {
              projectGroups.set(event.ref_name, {
                ...details,
                name: event.ref_name,
                visits: [visit],
                totalDurationMinutes: duration
              });
            }
          }
          activeVisits.delete(event.ref_name);
        }
      }
      // Skip 'checkin' and 'checkout' events - they don't affect geofence logic
    });

    // Handle ongoing visits (no exit event)
    activeVisits.forEach((startTime, name) => {
      const details = getSiteDetails(name);
      if (details) {
        const isToday = moment(date).isSame(moment(), 'day');
        
        // Use the last location event timestamp as the end time (actual work session end)
        // instead of end-of-day (11:59 PM)
        let endTime: string;
        if (isToday) {
          endTime = moment().toISOString();
        } else if (allLocationEvents.length > 0) {
          // Use last location event timestamp (e.g., last passive_tracking or active_tracking)
          const lastEvent = allLocationEvents[allLocationEvents.length - 1];
          endTime = lastEvent.timestamp;
        } else {
          // Fallback to end of day if no location events
          endTime = moment(date).endOf('day').toISOString();
        }
        
        const visit: Visit = { startTime, endTime, isStillThere: isToday };
        const duration = moment(visit.endTime).diff(moment(visit.startTime), 'minutes');
        
        const existing = projectGroups.get(name);
        if (existing) {
          existing.visits.push(visit);
          existing.totalDurationMinutes += duration;
        } else {
          projectGroups.set(name, {
            ...details,
            name,
            visits: [visit],
            totalDurationMinutes: duration
          });
        }
      }
    });

    // Convert to array and sort by first visit start time
    return Array.from(projectGroups.values()).sort((a, b) => 
      moment(a.visits[0].startTime).valueOf() - moment(b.visits[0].startTime).valueOf()
    );
  }, [events, date, projects, commonLocations]);

  // Adapt for useMapGeoJSON - use work_sessions instead of geofence visits
  const flatAssignments: Assignment[] = useMemo(() => {
    // Map work_sessions to Assignment format
    // Use first location event's coordinates for lat/lng (map needs some coordinate)
    const firstLocation = locationEvents.length > 0 ? locationEvents[0] : { lat: 0, lng: 0 };
    
    return workSessions.map((session, index) => ({
      id: session.id,
      name: `Work Session ${index + 1}`,
      address: '',
      lat: firstLocation.lat,
      lng: firstLocation.lng,
      startTime: session.start_time,
      endTime: session.end_time || moment().toISOString(),
      sortKey: index,
    }));
  }, [workSessions, locationEvents]);

  // Route replay setting. When it is off the database only returns arrivals and departures;
  // drawing lines between those would look like a route, so the map shows the work sites only.
  const { userCompanyId, userRole } = useSession()!;
  const router = useRouter();
  const [replayEnabled, setReplayEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userCompanyId) return;
    fetchRouteReplayEnabled(userCompanyId).then(setReplayEnabled).catch(() => setReplayEnabled(false));
  }, [userCompanyId]);
  const showRoute = replayEnabled === true;

  const geo = useMapGeoJSON({ 
    assignments: flatAssignments, 
    locationEvents, 
    reportDate: date 
  });
  const assignmentPointsGeoJSON = geo.assignmentPointsGeoJSON;
  const assignmentSegmentsGeoJSON = showRoute ? geo.assignmentSegmentsGeoJSON : EMPTY_COLLECTION;
  const fullTrailGeoJSON = showRoute ? geo.fullTrailGeoJSON : EMPTY_COLLECTION;
  const trackingDotsGeoJSON = showRoute ? geo.trackingDotsGeoJSON : EMPTY_COLLECTION;

  const calculateKilometers = useCallback((eventList: LocationEvent[]) => {
    let totalKm = 0;
    for (let i = 0; i < eventList.length - 1; i++) {
      const p1 = eventList[i];
      const p2 = eventList[i + 1];
      const dist = haversineDistance(p1.lat, p1.lng, p2.lat, p2.lng);
      totalKm += dist;
    }
    const result = parseFloat(totalKm.toFixed(2));
    return result;
  }, []);

  useEffect(() => {
    if (!workerId || !date || !getEmployeeById(workerId)) {
      setEvents([]);
      setDailySummary(null);
      setDisplayedEventCount(50); // Reset pagination
      return;
    }

    const fetchDetails = async () => {
      setLoading(true);
      
      const [projRes, locRes, detailsRes, allEventsRes, sessionsRes, mockRes] = await Promise.all([
        supabase.from('projects').select('*'),
        supabase.from('common_locations').select('*'),
        // Geofence transitions only (for timeline)
        supabase.rpc('get_worker_daily_details', {
          worker_id_param: workerId,
          report_date: moment(date).format('YYYY-MM-DD'),
          p_timezone: viewerTimeZone,
        }),
        // ALL location events (for map path)
        supabase.rpc('get_worker_daily_location_events', {
          worker_id_param: workerId,
          report_date: moment(date).format('YYYY-MM-DD'),
          p_timezone: viewerTimeZone,
        }),
        // Work sessions that overlap with the selected day
        // Include: sessions that started before/on this day AND (ended on/after this day OR are still active)
        supabase
          .from('work_sessions')
          .select('*')
          .eq('worker_id', workerId)
          .lte('start_time', moment(date).endOf('day').toISOString())
          .or(`end_time.gte.${moment(date).startOf('day').toISOString()},end_time.is.null`)
          .order('start_time', { ascending: true })
          ,
        // Events the phone marked as coming from a fake GPS app (count only; managers can read this table).
        supabase
          .from('location_events')
          .select('id', { count: 'exact', head: true })
          .eq('worker_id', workerId)
          .ilike('notes', '%[MOCK_LOCATION]%')
          .gte('created_at', moment(date).startOf('day').toISOString())
          .lte('created_at', moment(date).endOf('day').toISOString()),
      ]);

      if (projRes.data) setProjects(projRes.data);
      setMockLocationCount(mockRes?.error ? 0 : (mockRes?.count ?? 0));
      if (locRes.data) setCommonLocations(locRes.data);

      if (detailsRes.error) {
        console.error('Error fetching daily details:', detailsRes.error);
        setEvents([]);
      } else {
        const geofenceEvents = detailsRes.data || [];
        
        // Get work sessions
        const sessions = (!sessionsRes.error && sessionsRes.data) ? sessionsRes.data : [];
        setWorkSessions(sessions);
        
        // Create check-in and check-out events from work sessions
        const workSessionEvents: DailyEvent[] = [];
        
        // Group events by ref_name to track enter/exit pairs
        const eventsByLocation = new Map<string, { enters: DailyEvent[], exits: DailyEvent[] }>();
        
        geofenceEvents.forEach((event: DailyEvent) => {
          if (!eventsByLocation.has(event.ref_name)) {
            eventsByLocation.set(event.ref_name, { enters: [], exits: [] });
          }
          const group = eventsByLocation.get(event.ref_name)!;
          if (event.event_type === 'enter_geofence') {
            group.enters.push(event);
          } else if (event.event_type === 'exit_geofence') {
            group.exits.push(event);
          }
        });
        
        // For each work session, create check-in and check-out events
        sessions.forEach((session: any) => {
          // Add check-in event
          workSessionEvents.push({
            event_id: `checkin-${session.id}`,
            event_timestamp: session.start_time,
            event_type: 'checkin',
            ref_name: '', // No location for generic check-in
            ref_address: '',
            latitude: 0,
            longitude: 0,
            work_session_id: session.id,
          });
          
          // Add check-out event
          if (session.end_time) {
            // Find the LAST location the worker entered without exiting
            let lastLocationName = '';
            let lastEnterTime: moment.Moment | null = null;
            
            eventsByLocation.forEach((group, locationName) => {
              // Check if any enter event for this location is within this session
              // and doesn't have a matching exit
              const sessionEnters = group.enters.filter((enter: DailyEvent) => {
                const enterTime = moment(enter.event_timestamp);
                return enterTime.isBetween(moment(session.start_time), moment(session.end_time), undefined, '[]');
              });
              
              const sessionExits = group.exits.filter((exit: DailyEvent) => {
                const exitTime = moment(exit.event_timestamp);
                return exitTime.isBetween(moment(session.start_time), moment(session.end_time), undefined, '[]');
              });
              
              // If more enters than exits, worker was still at this location
              if (sessionEnters.length > sessionExits.length) {
                // Find the LAST (most recent) unmatched enter for this location
                const lastUnmatchedEnter = sessionEnters[sessionEnters.length - 1];
                const lastUnmatchedEnterTime = moment(lastUnmatchedEnter.event_timestamp);
                
                // Keep track of the most recent enter across all locations
                if (!lastEnterTime || lastUnmatchedEnterTime.isAfter(lastEnterTime)) {
                  lastEnterTime = lastUnmatchedEnterTime;
                  lastLocationName = locationName;
                }
              }
            });
            
            workSessionEvents.push({
              event_id: `checkout-${session.id}`,
              event_timestamp: session.end_time,
              event_type: lastLocationName ? 'checkout_at_location' : 'checkout',
              ref_name: lastLocationName,
              ref_address: '',
              latitude: 0,
              longitude: 0,
              work_session_id: session.id,
            });
          }
        });
        
        // Merge all events: geofence events + work session events, sort by timestamp
        const allEvents = [...geofenceEvents, ...workSessionEvents].sort((a, b) => 
          moment(a.event_timestamp).valueOf() - moment(b.event_timestamp).valueOf()
        );
        
        // Deduplicate events - only remove truly consecutive duplicates
        const deduplicatedEvents: DailyEvent[] = [];
        let lastEvent: DailyEvent | null = null;
        
        allEvents.forEach((event) => {
          // Check if this is a duplicate of the immediately previous event
          // (same location, same type, happens right after)
          if (lastEvent && 
              lastEvent.ref_name === event.ref_name && 
              lastEvent.event_type === event.event_type &&
              (event.event_type === 'enter_geofence' || event.event_type === 'exit_geofence')) {
            return; // Skip this consecutive duplicate
          }
          
          // Check for events at exact same timestamp (GPS glitch - multiple exits at once)
          if (lastEvent && 
              lastEvent.event_timestamp === event.event_timestamp &&
              (event.event_type === 'enter_geofence' || event.event_type === 'exit_geofence')) {
            return; // Skip events at exact same time
          }
          
          deduplicatedEvents.push(event);
          lastEvent = event;
        });
        
        setEvents(deduplicatedEvents);
      }

      if (allEventsRes.error) {
        console.error('Error fetching all location events:', allEventsRes.error);
        setAllLocationEvents([]);
      } else {
        // Convert to LocationEvent format for map
        const mappedEvents = (allEventsRes.data || []).map((e: any) => ({
          lat: e.latitude,
          lng: e.longitude,
          timestamp: e.event_timestamp,
          type: e.event_type
        }));
        setAllLocationEvents(mappedEvents);

        // Calculate distance from all location events
        const distance = calculateKilometers(mappedEvents);

        // Set map region based on first location event
        if (detailsRes.data && detailsRes.data.length > 0) {
            setMapRegion({
                latitude: detailsRes.data[0].latitude,
                longitude: detailsRes.data[0].longitude,
                latitudeDelta: 0.05,
                longitudeDelta: 0.05,
            });
        }
        
        // Update summary with calculated distance
        setDailySummary(prev => {
          if (!prev) return null;
          const updated = {
            ...prev,
            approx_travelled_km: distance,
          };
          return updated;
        });
      }
      setLoading(false);
    };

    const fetchSummary = async () => {
        setLoadingSummary(true);
        const { data, error } = await supabase.rpc('get_worker_daily_summary', {
            worker_id_param: workerId,
            report_date: moment(date).format('YYYY-MM-DD'),
            p_timezone: viewerTimeZone,
        });

        if (error) {
            console.error('Error fetching daily summary:', error);
            setDailySummary(null);
        } else {
            if (data && data.length > 0) {
                const summaryData = {
                    ...data[0],
                    total_hours_worked: data[0].total_hours_worked || 0,
                    total_break_minutes: data[0].total_break_minutes || 0,
                    total_work_sessions: data[0].total_work_sessions || 0,
                    approx_travelled_km: 0
                };
                setDailySummary(summaryData);
            } else {
                setDailySummary(null);
            }
        }
        setLoadingSummary(false);
    };

    fetchDetails();
    fetchSummary();
    setDisplayedEventCount(50); // Reset to first page when date/worker changes
  }, [workerId, date, calculateKilometers, getEmployeeById]);
  
  // Load more events when scrolling
  const handleLoadMore = useCallback(() => {
    if (displayedEventCount < events.length) {
      setDisplayedEventCount(prev => Math.min(prev + EVENTS_PER_PAGE, events.length));
    }
  }, [displayedEventCount, events.length, EVENTS_PER_PAGE]);
  
  // Check if user scrolled near bottom
  const handleScroll = useCallback((e: any) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    const paddingToBottom = 100;
    const isNearBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - paddingToBottom;
    
    if (isNearBottom) {
      handleLoadMore();
    }
  }, [handleLoadMore]);
  
  // Displayed events (paginated)
  const displayedEvents = useMemo(() => {
    return events.slice().reverse().slice(0, displayedEventCount);
  }, [events, displayedEventCount]);

  const renderEvent = (event: DailyEvent) => {
    const isEnter = event.event_type === 'enter_geofence';
    const isExit = event.event_type === 'exit_geofence';
    const isCheckin = event.event_type === 'checkin';
    const isCheckout = event.event_type === 'checkout';
    const isCheckoutAtLocation = event.event_type === 'checkout_at_location';
    
    let iconName: any = 'enter-outline';
    let iconColor = theme.colors.success;
    let bgColor = theme.statusColors.successBackground;
    let label = event.ref_name ? t('manager.dailyDetails.enteredAt', { name: event.ref_name }) : t('manager.dailyDetails.entered');
    
    if (isExit) {
      iconName = 'exit-outline';
      iconColor = theme.colors.danger;
      bgColor = theme.statusColors.warningBackground;
      label = event.ref_name ? t('manager.dailyDetails.leftAt', { name: event.ref_name }) : t('manager.dailyDetails.left');
    } else if (isCheckin) {
      iconName = 'time';
      iconColor = theme.colors.primary;
      bgColor = theme.colors.primaryMuted;
      label = t('manager.dailyDetails.checkedIn');
    } else if (isCheckout) {
      iconName = 'time-outline';
      iconColor = theme.colors.primary;
      bgColor = theme.colors.primaryMuted;
      label = t('manager.dailyDetails.checkedOut');
    } else if (isCheckoutAtLocation) {
      iconName = 'time-outline';
      iconColor = theme.colors.warning;
      bgColor = theme.colors.warningMuted;
      label = t('manager.dailyDetails.checkedOutAt', { name: event.ref_name });
    }
    
    return (
      <View key={event.event_id} style={styles.tableRow}>
        <View style={styles.colIcon}>
            <View style={[styles.eventBadge, {backgroundColor: bgColor}]}>
                <Ionicons name={iconName} size={18} color={iconColor} />
            </View>
        </View>
        <View style={styles.colEventDesc}>
            <Text style={styles.eventText} fontType="medium" numberOfLines={1}>
                {label}
            </Text>
            <Text style={styles.eventSubtext} fontType="regular">
                {new Intl.DateTimeFormat(undefined, {
                    timeZone: viewerTimeZone,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                }).format(new Date(event.event_timestamp))}
            </Text>
        </View>
      </View>
    );
  };

  if ((loading || loadingSummary)) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  if (workerId && !getEmployeeById(workerId)) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="lock-closed-outline" size={32} color={theme.colors.disabledText} />
        <Text style={styles.emptyText} fontType="regular">{t('manager.dailyDetails.noAccess')}</Text>
      </View>
    );
  }

  if (events.length === 0 && !dailySummary) {
    const daysOld = moment().diff(moment(date), 'days');
    const isDataDeleted = daysOld > 90;
    
    return (
      <View style={styles.centerContainer}>
        <Ionicons name={isDataDeleted ? "shield-checkmark-outline" : "calendar-outline"} size={32} color={theme.colors.disabledText} />
        <Text style={styles.emptyText} fontType="regular">
          {isDataDeleted ? t('manager.dailyDetails.dataDeleted') : t('manager.dailyDetails.noActivity')}
        </Text>
        {isDataDeleted && (
          <Text style={styles.emptySubtext} fontType="regular">{t('manager.dailyDetails.dataDeletedSub')}</Text>
        )}
      </View>
    );
  }

  // Calculate days old for warning banner
  const daysOld = moment().diff(moment(date), 'days');
  const showWarning = daysOld >= 60 && daysOld <= 90;
  const deletionDate = moment(date).add(90, 'days').format('MMM D, YYYY');

  return (
    <View style={styles.container}>
      {/* Fake GPS warning: the phone flagged readings from a mock location provider */}
      {mockLocationCount > 0 && (
        <View style={styles.mockBanner}>
          <Ionicons name="alert-circle-outline" size={20} color={theme.colors.danger} style={styles.warningIcon} />
          <View style={styles.warningContent}>
            <Text style={styles.mockTitle} fontType="bold">
              {t('manager.dailyDetails.mockLocationTitle')}
            </Text>
            <Text style={styles.mockText} fontType="regular">
              {t('manager.dailyDetails.mockLocationMessage', { count: mockLocationCount })}
            </Text>
          </View>
        </View>
      )}
      {/* GDPR Retention Warning Banner */}
      {showWarning && (
        <View style={styles.warningBanner}>
          <Ionicons name="time-outline" size={20} color={theme.colors.warning} style={styles.warningIcon} />
          <View style={styles.warningContent}>
            <Text style={styles.warningTitle} fontType="bold">
              {t('manager.dailyDetails.deletionWarningTitle', { date: deletionDate })}
            </Text>
            <Text style={styles.warningText} fontType="regular">{t('manager.dailyDetails.deletionWarningText')}</Text>
          </View>
        </View>
      )}
      
      {dailySummary && (
        <View style={styles.summaryHeader}>
            <View style={styles.workerInfo}>
                {dailySummary.worker_avatar_url ? (
                    <Image source={{ uri: getAvatarPublicUrl(dailySummary.worker_avatar_url) ?? undefined }} style={styles.avatar} />
                ) : (
                    <View style={styles.avatarPlaceholder}>
                        <Ionicons name="person" size={20} color={theme.colors.bodyText} />
                    </View>
                )}
                <View style={styles.flexShrink}>
                    <Text style={styles.workerName} fontType="bold" numberOfLines={1}>{dailySummary.worker_full_name}</Text>
                    <Text style={styles.workerSubtext} fontType="regular">{new Intl.DateTimeFormat(undefined, { timeZone: viewerTimeZone, year: 'numeric', month: 'long', day: 'numeric' }).format(date)}</Text>
                </View>
            </View>
            {/* Same totals as in the corrections header: value on top, label below. */}
            <View style={styles.statsRow}>
                {[
                  { key: 'hours', value: `${dailySummary.total_hours_worked.toFixed(2)}h`, label: t('manager.dailyDetails.statHours') },
                  { key: 'break', value: `${dailySummary.total_break_minutes}m`, label: t('manager.dailyDetails.statBreak') },
                  // Distance is derived from the route, so it is only shown when the route is.
                  ...(showRoute ? [{ key: 'km', value: `${dailySummary.approx_travelled_km || 0} km`, label: t('manager.dailyDetails.statDistance') }] : []),
                  { key: 'events', value: String(events.length), label: t('manager.dailyDetails.statEvents') },
                ].map(stat => (
                  <View key={stat.key} style={styles.statItem}>
                    <Text style={styles.statValue} fontType="bold">{stat.value}</Text>
                    <Text style={styles.statLabel}>{stat.label}</Text>
                  </View>
                ))}
            </View>
        </View>
      )}

      <View style={styles.contentLayout}>
        <View style={styles.leftColumn}>
            <Text style={styles.sectionTitle} fontType="medium">{t('manager.dailyDetails.timelineTitle')}</Text>
            <View style={styles.tableContainer}>
                <ScrollView 
                  showsVerticalScrollIndicator={true} 
                  style={styles.timelineScroll}
                  onScroll={handleScroll}
                  scrollEventThrottle={400}
                >
                    {displayedEvents.map(event => renderEvent(event))}
                    {displayedEventCount < events.length && (
                      <View style={styles.loadingMoreContainer}>
                        <ActivityIndicator size="small" color={theme.colors.primary} />
                        <Text style={styles.loadingMoreText} fontType="regular">
                          {t('manager.dailyDetails.loadingMore', { shown: displayedEventCount, total: events.length })}
                        </Text>
                      </View>
                    )}
                </ScrollView>
            </View>
        </View>

        <View style={styles.rightColumn}>
            <Text style={styles.sectionTitle} fontType="medium">{showRoute ? t('manager.dailyDetails.routeTitle') : t('manager.dailyDetails.sitesTitle')}</Text>
            {replayEnabled === false && (
              <View style={styles.routeOffNote}>
                <Ionicons name="lock-closed-outline" size={14} color={theme.colors.bodyText} />
                <Text style={styles.routeOffText}>
                  {userRole === 'owner' ? t('manager.dailyDetails.routeOffOwner') : t('manager.dailyDetails.routeOffManager')}
                </Text>
                {userRole === 'owner' && (
                  <Text style={styles.routeOffLink} fontType="medium" onPress={() => router.push('/(manager)/account')}>
                    {t('manager.privacySettings.openSettings')}
                  </Text>
                )}
              </View>
            )}
            {locationEvents.length > 0 ? (
              <View style={styles.mapContainer}>
                  <View style={styles.mapViewWrapper}>
                      <DailyWorkerMap
                          style={{ flex: 1 }}
                          zoom={mapZoom}
                          onWebZoomChange={setMapZoom}
                          assignments={assignments}
                          locationEvents={locationEvents}
                          workerId={workerId || ''}
                          assignmentPointsGeoJSON={assignmentPointsGeoJSON}
                          assignmentSegmentsGeoJSON={assignmentSegmentsGeoJSON}
                          fullTrailGeoJSON={fullTrailGeoJSON}
                          trackingDotsGeoJSON={trackingDotsGeoJSON}
                      />
                  </View>
                  
                  {/* Work Sessions Legend */}
                  {workSessions.length > 0 && (
                    <View style={styles.legendContainer}>
                      <Text style={styles.legendTitle} fontType="medium">{t('manager.dailyDetails.workSessions')}</Text>
                      <View style={styles.legendItems}>
                        {workSessions.map((session, index) => (
                          <View key={session.id} style={styles.legendItem}>
                            <View style={[styles.legendDot, { backgroundColor: sessionColors[index % sessionColors.length] }]} />
                            <Text style={styles.legendText} fontType="regular">
                              {t('manager.locationReplay.sessionLabel', {
                                n: index + 1,
                                start: moment(session.start_time).format('HH:mm'),
                                end: session.end_time ? moment(session.end_time).format('HH:mm') : t('manager.locationReplay.now'),
                              })}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
              </View>
            ) : (
              <View style={styles.mapContainer}>
                  <View style={styles.noMapDataContainer}>
                      <Ionicons name="map-outline" size={32} color={theme.colors.disabledText} />
                      <Text style={styles.noMapDataText} fontType="regular">{t('manager.dailyDetails.noLocationData')}</Text>
                  </View>
              </View>
            )}
        </View>
      </View>
    </View>
  );
};

// Concentric corners: the panel sits in a radius.lg card with spacing(2) padding, so inner boxes get 24 - 16 = 8.
const INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

const styles = StyleSheet.create({
    container: {
        flex: 1,
        padding: theme.spacing(2),
    },
    flexShrink: { flexShrink: 1 },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: theme.spacing(1.5),
        padding: theme.spacing(4),
    },
    emptyText: {
        fontSize: theme.fontSizes.md,
        color: theme.colors.bodyText,
        textAlign: 'center',
        maxWidth: 360,
    },
    emptySubtext: {
        fontSize: theme.fontSizes.sm,
        color: theme.colors.disabledText,
        textAlign: 'center',
    },
    // Notices: soft background, rounded, no side stripe.
    warningBanner: {
        flexDirection: 'row',
        backgroundColor: theme.colors.warningMuted,
        padding: theme.spacing(1.5),
        marginBottom: theme.spacing(2),
        borderRadius: INNER_RADIUS,
    },
    mockBanner: {
        flexDirection: 'row',
        backgroundColor: theme.colors.errorBackground,
        padding: theme.spacing(1.5),
        marginBottom: theme.spacing(2),
        borderRadius: INNER_RADIUS,
    },
    mockTitle: { fontSize: theme.fontSizes.md, color: theme.colors.errorText, marginBottom: 2 },
    mockText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
    warningIcon: { marginRight: theme.spacing(1.25), marginTop: 1 },
    warningContent: { flex: 1 },
    warningTitle: { fontSize: theme.fontSizes.md, color: theme.statusColors.pendingText, marginBottom: 2 },
    warningText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
    // Header: worker on the left, totals on the right
    summaryHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: theme.spacing(2),
        paddingBottom: theme.spacing(2),
        marginBottom: theme.spacing(2),
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.divider,
    },
    workerInfo: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1.5), flexShrink: 1 },
    avatar: { width: 44, height: 44, borderRadius: 22 },
    avatarPlaceholder: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: theme.colors.pageBackground,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        justifyContent: 'center',
        alignItems: 'center',
    },
    workerName: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
    workerSubtext: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: 2 },
    statsRow: { flexDirection: 'row', gap: theme.spacing(3) },
    statItem: { alignItems: 'flex-end' },
    statValue: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
    statLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
    // Timeline and map
    contentLayout: {
        flex: 1,
        flexDirection: 'row',
        gap: theme.spacing(2),
        ...Platform.select({ native: { flexDirection: 'column' } }),
    },
    leftColumn: { flex: 1.2 },
    rightColumn: { flex: 2 },
    sectionTitle: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(1.5),
    },
    tableContainer: { flex: 1 },
    timelineScroll: { flex: 1 },
    tableRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.divider,
        paddingVertical: theme.spacing(1.25),
    },
    colIcon: { width: 44, alignItems: 'flex-start' },
    colEventDesc: { flex: 1, paddingRight: theme.spacing(1) },
    eventBadge: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
    },
    eventText: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
    eventSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
    mapContainer: {
        flex: 1,
        minHeight: 320,
        backgroundColor: theme.colors.pageBackground,
        borderRadius: INNER_RADIUS,
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
        overflow: 'hidden',
    },
    mapViewWrapper: { flex: 1 },
    noMapDataContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: theme.spacing(1.5),
        padding: theme.spacing(4),
    },
    noMapDataText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
    loadingMoreContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: theme.spacing(2),
        gap: theme.spacing(1),
    },
    loadingMoreText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
    routeOffNote: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        marginBottom: theme.spacing(1.5),
    },
    routeOffText: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, flexShrink: 1 },
    routeOffLink: { fontSize: theme.fontSizes.xs, color: theme.colors.primary, textDecorationLine: 'underline' },
    legendContainer: {
        padding: theme.spacing(1.5),
        borderTopWidth: 1,
        borderTopColor: theme.colors.cardBorder,
        backgroundColor: theme.colors.cardBackground,
    },
    legendTitle: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: theme.spacing(1) },
    legendItems: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 10, height: 10, borderRadius: 5 },
    legendText: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText },
});

export default WorkerDailyDetailsPanel;
