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

  const { assignmentPointsGeoJSON, assignmentSegmentsGeoJSON, fullTrailGeoJSON, trackingDotsGeoJSON } = useMapGeoJSON({ 
    assignments: flatAssignments, 
    locationEvents, 
    reportDate: date 
  });

  const calculateKilometers = useCallback((eventList: LocationEvent[]) => {
    console.log('Calculating distance from', eventList.length, 'location events');
    let totalKm = 0;
    for (let i = 0; i < eventList.length - 1; i++) {
      const p1 = eventList[i];
      const p2 = eventList[i + 1];
      const dist = haversineDistance(p1.lat, p1.lng, p2.lat, p2.lng);
      totalKm += dist;
    }
    const result = parseFloat(totalKm.toFixed(2));
    console.log('Total distance calculated:', result, 'km');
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
        
        console.log('[DEBUG] Work sessions found:', sessions.length);
        sessions.forEach((s: any, idx: number) => {
          console.log(`[DEBUG] Session ${idx + 1}:`, {
            id: s.id,
            start_time: s.start_time,
            end_time: s.end_time,
            assignment_id: s.assignment_id,
          });
        });
        console.log('[DEBUG] Geofence events found:', geofenceEvents.length);
        geofenceEvents.forEach((e: any, idx: number) => {
          console.log(`[DEBUG] Event ${idx + 1}:`, {
            type: e.event_type,
            location: e.ref_name,
            timestamp: e.event_timestamp,
          });
        });
        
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
            console.log(`[DEBUG] Skipping consecutive duplicate ${event.event_type} for ${event.ref_name} at ${event.event_timestamp}`);
            return; // Skip this consecutive duplicate
          }
          
          // Check for events at exact same timestamp (GPS glitch - multiple exits at once)
          if (lastEvent && 
              lastEvent.event_timestamp === event.event_timestamp &&
              (event.event_type === 'enter_geofence' || event.event_type === 'exit_geofence')) {
            console.log(`[DEBUG] Skipping same-timestamp duplicate ${event.event_type} for ${event.ref_name} at ${event.event_timestamp}`);
            return; // Skip events at exact same time
          }
          
          deduplicatedEvents.push(event);
          lastEvent = event;
        });
        
        console.log('[DEBUG] Total events after merge:', allEvents.length);
        console.log('[DEBUG] Total events after deduplication:', deduplicatedEvents.length);
        console.log('[DEBUG] Event types:', deduplicatedEvents.map(e => `${e.event_type}:${e.ref_name}`).join(', '));
        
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
        console.log('Setting distance in summary:', distance);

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
          console.log('Previous summary:', prev);
          if (!prev) return null;
          const updated = {
            ...prev,
            approx_travelled_km: distance,
          };
          console.log('Updated summary:', updated);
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
    let eventLabel = 'Entered';
    let locationText = event.ref_name;
    
    if (isExit) {
      iconName = 'exit-outline';
      iconColor = theme.colors.danger;
      bgColor = theme.statusColors.warningBackground;
      eventLabel = 'Exited';
    } else if (isCheckin) {
      iconName = 'time';
      iconColor = theme.colors.primary;
      bgColor = theme.colors.primaryMuted;
      eventLabel = 'Checked in';
      locationText = '';
    } else if (isCheckout) {
      iconName = 'time-outline';
      iconColor = theme.colors.primary;
      bgColor = theme.colors.primaryMuted;
      eventLabel = 'Checked out';
      locationText = '';
    } else if (isCheckoutAtLocation) {
      iconName = 'time-outline';
      iconColor = theme.colors.warning;
      bgColor = '#FFF4E5';
      eventLabel = 'Checked out at';
      locationText = event.ref_name;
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
                {eventLabel}{locationText ? ` ${locationText}` : ''}
            </Text>
            <Text style={styles.eventSubtext} fontType="regular">
                {new Intl.DateTimeFormat(undefined, {
                    timeZone: viewerTimeZone,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: true,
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
        <Ionicons name="lock-closed-outline" size={64} color={theme.colors.borderColor} />
        <Text style={styles.emptyText} fontType="regular">You do not have access to this worker.</Text>
      </View>
    );
  }

  if (events.length === 0 && !dailySummary) {
    const daysOld = moment().diff(moment(date), 'days');
    const isDataDeleted = daysOld > 90;
    
    return (
      <View style={styles.centerContainer}>
        <Ionicons name={isDataDeleted ? "shield-checkmark-outline" : "calendar-outline"} size={64} color={theme.colors.borderColor} />
        <Text style={styles.emptyText} fontType="regular">
          {isDataDeleted 
            ? "Detailed location data has been deleted per GDPR (90-day retention)."
            : "No activity found for this worker on the selected date."}
        </Text>
        {isDataDeleted && (
          <Text style={styles.emptySubtext} fontType="regular">
            Work hours are preserved in Time Tracking Reports.
          </Text>
        )}
      </View>
    );
  }

  // Calculate days old for warning banner
  const daysOld = moment().diff(moment(date), 'days');
  const showWarning = daysOld >= 60 && daysOld <= 90;
  const deletionDate = moment(date).add(90, 'days').format('MMM D, YYYY');

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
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
              Location data will be deleted on {deletionDate}
            </Text>
            <Text style={styles.warningText} fontType="regular">
              GPS location data is automatically deleted after 90 days (GDPR compliance). Time-tracking data is preserved.
            </Text>
          </View>
        </View>
      )}
      
      {dailySummary && (
        <View style={styles.statsRow}>
            <View style={styles.workerInfo}>
                <View style={styles.avatarContainer}>
                    {dailySummary.worker_avatar_url ? (
                        <Image source={{ uri: getAvatarPublicUrl(dailySummary.worker_avatar_url) ?? undefined }} style={styles.avatar} />
                    ) : (
                        <View style={styles.avatarPlaceholder}>
                            <Ionicons name="person" size={24} color={theme.colors.bodyText} />
                        </View>
                    )}
                </View>
                <View>
                    <Text style={styles.workerName} fontType="bold">{dailySummary.worker_full_name}</Text>
                    <Text style={styles.workerSubtext} fontType="regular">{new Intl.DateTimeFormat(undefined, { timeZone: viewerTimeZone, year: 'numeric', month: 'long', day: 'numeric' }).format(date)}</Text>
                </View>
            </View>
            
            <View style={styles.statDivider} />
            
            <View style={styles.statBox}>
                <Text style={styles.statLabel} fontType="bold">Total Hours</Text>
                <Text style={styles.statValue} fontType="bold">{dailySummary.total_hours_worked.toFixed(2)}h</Text>
            </View>
            
            <View style={styles.statDivider} />
            
            <View style={styles.statBox}>
                <Text style={styles.statLabel} fontType="bold">Break Time</Text>
                <Text style={styles.statValue} fontType="bold">{dailySummary.total_break_minutes}m</Text>
            </View>
            
            <View style={styles.statDivider} />
            
            <View style={styles.statBox}>
                <Text style={styles.statLabel} fontType="bold">Distance</Text>
                <Text style={styles.statValue} fontType="bold">{dailySummary.approx_travelled_km || 0}km</Text>
            </View>
            
            <View style={styles.statDivider} />
            
            <View style={styles.statBox}>
                <Text style={styles.statLabel} fontType="bold">Total Events</Text>
                <Text style={styles.statValue} fontType="bold">{events.length}</Text>
            </View>
        </View>
      )}

      <View style={styles.contentLayout}>
        <View style={styles.leftColumn}>
            <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} fontType="bold">Activity Timeline</Text>
            </View>
            <View style={styles.tableContainer}>
                <View style={styles.tableHeader}>
                    <Text style={[styles.tableHeaderText, styles.colIcon]} fontType="bold"></Text>
                    <Text style={[styles.tableHeaderText, styles.colEventDesc]} fontType="bold">Event Details</Text>
                </View>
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
                          Loading more events... ({displayedEventCount} of {events.length})
                        </Text>
                      </View>
                    )}
                </ScrollView>
            </View>
        </View>

        <View style={styles.rightColumn}>
            <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle} fontType="bold">Location Replay</Text>
            </View>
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
                      <Text style={styles.legendTitle} fontType="medium">Work Sessions</Text>
                      <View style={styles.legendItems}>
                        {workSessions.map((session, index) => (
                          <View key={session.id} style={styles.legendItem}>
                            <View style={[styles.legendDot, { backgroundColor: sessionColors[index % sessionColors.length] }]} />
                            <Text style={styles.legendText} fontType="regular">
                              Session {index + 1}: {moment(session.start_time).format('HH:mm')} - {session.end_time ? moment(session.end_time).format('HH:mm') : 'now'}
                            </Text>
                          </View>
                        ))}
                      </View>
                      {workSessions.length === 0 && (
                        <Text style={styles.legendText} fontType="regular">Gray trail = no active work session (travel/break)</Text>
                      )}
                    </View>
                  )}
              </View>
            ) : (
              <View style={styles.mapContainer}>
                  <View style={styles.noMapDataContainer}>
                      <Ionicons name="map-outline" size={48} color={theme.colors.borderColor} />
                      <Text style={styles.noMapDataText} fontType="regular">
                          No location data available for this date
                      </Text>
                  </View>
              </View>
            )}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: theme.colors.cardBackground,
    },
    scrollContent: {
        padding: theme.spacing(3),
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: theme.spacing(10),
    },
    emptyText: {
        marginTop: theme.spacing(2),
        fontSize: theme.fontSizes.md,
        color: theme.colors.bodyText,
        textAlign: 'center',
    },
    emptySubtext: {
        marginTop: theme.spacing(1),
        fontSize: theme.fontSizes.sm,
        color: theme.colors.borderColor,
        textAlign: 'center',
    },
    warningBanner: {
        flexDirection: 'row',
        backgroundColor: '#FFF4E5',
        borderLeftWidth: 4,
        borderLeftColor: theme.colors.warning || '#F59E0B',
        padding: theme.spacing(2),
        marginBottom: theme.spacing(3),
        borderRadius: theme.radius.md,
    },
    mockBanner: {
        flexDirection: 'row',
        backgroundColor: theme.colors.danger + '15',
        borderLeftWidth: 4,
        borderLeftColor: theme.colors.danger,
        padding: theme.spacing(2),
        marginBottom: theme.spacing(3),
        borderRadius: theme.radius.md,
    },
    mockTitle: {
        fontSize: theme.fontSizes.md,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(0.5),
    },
    mockText: {
        fontSize: theme.fontSizes.sm,
        color: theme.colors.bodyText,
    },
    warningIcon: {
        marginRight: theme.spacing(1.5),
        marginTop: theme.spacing(0.25),
    },
    warningContent: {
        flex: 1,
    },
    warningTitle: {
        fontSize: theme.fontSizes.md,
        color: '#92400E',
        marginBottom: theme.spacing(0.5),
    },
    warningText: {
        fontSize: theme.fontSizes.sm,
        color: '#78350F',
    },
    statsRow: {
        flexDirection: 'row',
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.lg,
        padding: theme.spacing(2),
        marginBottom: theme.spacing(3),
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        alignItems: 'center',
    },
    workerInfo: {
        flex: 2,
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatarContainer: {
        marginRight: theme.spacing(1.5),
    },
    avatar: {
        width: 44,
        height: 44,
        borderRadius: 22,
    },
    avatarPlaceholder: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: theme.colors.borderColor,
        justifyContent: 'center',
        alignItems: 'center',
    },
    workerName: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.headingText,
    },
    workerSubtext: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.bodyText,
    },
    statDivider: {
        width: 1,
        height: '60%',
        backgroundColor: theme.colors.borderColor,
        marginHorizontal: theme.spacing(2),
    },
    statBox: {
        flex: 1,
        alignItems: 'center',
    },
    statLabel: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.bodyText,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    statValue: {
        fontSize: theme.fontSizes.lg,
        color: theme.colors.primary,
    },
    contentLayout: {
        flexDirection: 'row',
        gap: theme.spacing(3),
        ...Platform.select({
            native: {
                flexDirection: 'column',
            }
        })
    },
    leftColumn: {
        flex: 1.2,
    },
    rightColumn: {
        flex: 2,
    },
    sectionHeader: {
        marginBottom: theme.spacing(2),
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
        paddingBottom: theme.spacing(1),
    },
    sectionTitle: {
        fontSize: theme.fontSizes.md,
        color: theme.colors.headingText,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    tableContainer: {
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        overflow: 'hidden',
        minHeight: 650,
    },
    timelineScroll: {
        flex: 1,
    },
    tableHeader: {
        flexDirection: 'row',
        backgroundColor: theme.colors.background,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
        paddingVertical: theme.spacing(1.5),
    },
    tableHeaderText: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.headingText,
        paddingHorizontal: theme.spacing(1.5),
    },
    tableRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.borderColor,
        paddingVertical: theme.spacing(1.5),
        backgroundColor: theme.colors.cardBackground,
    },
    colIcon: {
        width: 50,
        alignItems: 'center',
    },
    colEventDesc: {
        flex: 1,
        paddingRight: theme.spacing(1.5),
    },
    eventBadge: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
    },
    eventText: {
        fontSize: theme.fontSizes.sm,
        color: theme.colors.headingText,
    },
    eventSubtext: {
        fontSize: theme.fontSizes.xs,
        color: theme.colors.bodyText,
    },
    mapContainer: {
        flex: 1,
        backgroundColor: theme.colors.pageBackground,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.borderColor,
        overflow: 'hidden',
        minHeight: 650,
    },
    mapViewWrapper: {
        flex: 1,
    },
    noMapDataContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: theme.spacing(4),
    },
    noMapDataText: {
        marginTop: theme.spacing(2),
        fontSize: theme.fontSizes.md,
        color: theme.colors.borderColor,
        textAlign: 'center',
    },
    loadingMoreContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: theme.spacing(2),
        gap: theme.spacing(1),
    },
    loadingMoreText: {
        fontSize: theme.fontSizes.sm,
        color: theme.colors.bodyText,
    },
    legendContainer: {
        padding: theme.spacing(2),
        borderTopWidth: 1,
        borderTopColor: theme.colors.borderColor,
        backgroundColor: theme.colors.cardBackground,
    },
    legendTitle: {
        fontSize: 14,
        color: theme.colors.headingText,
        marginBottom: theme.spacing(1),
    },
    legendItems: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
    },
    legendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    legendDot: {
        width: 12,
        height: 12,
        borderRadius: 6,
    },
    legendText: {
        fontSize: 12,
        color: theme.colors.bodyText,
    },
});

export default WorkerDailyDetailsPanel;
