import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { Text } from '~/components/Themed';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import moment from 'moment';

import { useTranslation } from 'react-i18next';
import { theme } from '~/theme';
import { supabase } from '~/utils/supabase';
import { MapView } from '~/components/MapView';
import { Region } from 'react-native-maps';
import { WorkerLocation } from '~/components/map-types';
import { EmployeesContext, EmployeesContextType } from '~/context/EmployeesContext';
import { useSession } from '~/context/AuthContext';
import { useRouter } from 'expo-router';
import { Button } from '~/components/Button';
import { fetchRouteReplayEnabled } from '~/services/privacySettings';

const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// Concentric corners: the panel is radius.lg with spacing(2) padding, so the map gets 24 - 16 = 8.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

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
  event_type: 'enter_geofence' | 'exit_geofence' | 'active_tracking' | 'passive_tracking';
  ref_name: string;
  latitude: number;
  longitude: number;
}

interface DailySummary { // Still need this for first_session_start_time, last_session_end_time_or_eod
  first_session_start_time: string | null;
  last_session_end_time_or_eod: string | null;
}

interface WorkSession {
  id: string;
  start_time: string;
  end_time: string | null;
  assignment_id: string | null;
}

interface LocationReplayMapOnlyPanelProps {
  workerId: string | undefined;
  date: Date;
}

const haversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371; // Radius of Earth in kilometers
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in km
};

const LocationReplayMapOnlyPanel = ({ workerId, date }: LocationReplayMapOnlyPanelProps) => {
  const { getEmployeeById } = React.useContext(EmployeesContext) as EmployeesContextType;
  const { t } = useTranslation();
  const router = useRouter();
  const { userCompanyId, userRole } = useSession()!;
  // null while loading. When off, the database only returns arrivals and departures.
  const [replayEnabled, setReplayEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    if (!userCompanyId) return;
    fetchRouteReplayEnabled(userCompanyId).then(setReplayEnabled).catch(() => setReplayEnabled(false));
  }, [userCompanyId]);
  const [events, setEvents] = useState<DailyEvent[]>([]);
  const [workSessions, setWorkSessions] = useState<WorkSession[]>([]);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [mapRegion, setMapRegion] = useState<Region | undefined>(undefined);
  const [selectedMapTime, setSelectedMapTime] = useState<number | null>(null);
  const [temporarySelectedMapTime, setTemporarySelectedMapTime] = useState<number | null>(null);
  const [inferredLocation, setInferredLocation] = useState<DailyEvent | null>(null);
  const [sliderMinTime, setSliderMinTime] = useState<number | null>(null);
  const [sliderMaxTime, setSliderMaxTime] = useState<number | null>(null);
  const [mapWorker, setMapWorker] = useState<WorkerLocation[]>([]);
  const [mapZoom, setMapZoom] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (inferredLocation && workerId) {
      const employee = getEmployeeById(workerId);
      setMapWorker([{
        id: workerId,
        name: employee?.full_name || "Worker",
        avatar: employee?.public_avatar_url || undefined,
        location: {
          latitude: inferredLocation.latitude,
          longitude: inferredLocation.longitude,
        },
        lastSeen: inferredLocation.event_timestamp,
        type: 'worker',
      }]);
    } else {
      setMapWorker([]);
    }
  }, [inferredLocation, workerId, getEmployeeById]);

  const calculateKilometers = useCallback((eventList: DailyEvent[]) => {
    let totalKm = 0;
    for (let i = 0; i < eventList.length - 1; i++) {
      const p1 = eventList[i];
      const p2 = eventList[i + 1];
      totalKm += haversineDistance(p1.latitude, p1.longitude, p2.latitude, p2.longitude);
    }
    return parseFloat(totalKm.toFixed(2));
  }, []);

  useEffect(() => {
    if (!workerId || !date || !getEmployeeById(workerId)) {
        setEvents([]);
        setWorkSessions([]);
        setDailySummary(null);
        setMapWorker([]);
        setInferredLocation(null);
        setSelectedMapTime(null);
        setTemporarySelectedMapTime(null);
        setSliderMinTime(null);
        setSliderMaxTime(null);
        setMapRegion(undefined);
        return;
    };

    const fetchDetails = async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('get_worker_daily_location_events', {
        worker_id_param: workerId,
        report_date: moment(date).format('YYYY-MM-DD'),
        p_timezone: viewerTimeZone,
      });

      if (error) {
        console.error('Error fetching daily location events:', error);
        setEvents([]);
      } else {
        setEvents(data || []);
        if (data && data.length > 0) {
            setMapRegion({
                latitude: data[0].latitude,
                longitude: data[0].longitude,
                latitudeDelta: 0.015,
                longitudeDelta: 0.0421,
            });
            // Update kilometers in summary after events are fetched - not needed here as no summary displayed
        }
      }
      setLoading(false);
    };

    const fetchWorkSessions = async () => {
      const { data, error } = await supabase
        .from('work_sessions')
        .select('id, start_time, end_time, assignment_id')
        .eq('worker_id', workerId)
        .gte('start_time', moment(date).startOf('day').toISOString())
        .lte('start_time', moment(date).endOf('day').toISOString())
        .order('start_time', { ascending: true });

      if (error) {
        console.error('Error fetching work sessions:', error);
        setWorkSessions([]);
      } else {
        setWorkSessions(data || []);
      }
    };

    const fetchSummary = async () => { // Only fetching start/end times here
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
                    first_session_start_time: data[0].first_session_start_time,
                    last_session_end_time_or_eod: data[0].last_session_end_time_or_eod,
                };
                setDailySummary(summaryData);
            } else {
                setDailySummary(null);
            }
        }
        setLoadingSummary(false);
    };

    fetchDetails();
    fetchWorkSessions();
    fetchSummary();
  }, [workerId, date, calculateKilometers, getEmployeeById]);

  // Effect to initialize selectedMapTime and map region when all data is loaded
  useEffect(() => {
    if (!dailySummary || !date || (loading || loadingSummary)) {
      return;
    }

    // Don't initialize if there are no events
    if (events.length === 0) {
      return;
    }

    let minTime: number;
    let maxTime: number;

    if (dailySummary.first_session_start_time) {
        minTime = moment(dailySummary.first_session_start_time).valueOf();
    } else if (events.length > 0) {
        minTime = moment(events[0].event_timestamp).valueOf();
    } else {
        minTime = moment(date).startOf('day').valueOf();
    }

    // For maxTime: if there's an active work session today, use current time
    const isToday = moment(date).isSame(moment(), 'day');
    const hasActiveSession = isToday && workSessions.some(s => s.end_time === null);
    
    if (hasActiveSession) {
        // Active session today - slider should go to current time
        maxTime = moment().valueOf();
    } else if (dailySummary.last_session_end_time_or_eod) {
        maxTime = moment(dailySummary.last_session_end_time_or_eod).valueOf();
    } else if (events.length > 0) {
        maxTime = moment(events[events.length - 1].event_timestamp).valueOf();
    } else if (isToday) {
        // Worker hasn't checked in yet today - use current time instead of EOD
        maxTime = moment().valueOf();
    } else {
        // Historical date with no data - use end of day
        maxTime = moment(date).endOf('day').valueOf();
    }

    if (selectedMapTime === null || selectedMapTime < minTime || selectedMapTime > maxTime) {
        setSelectedMapTime(minTime);
        setTemporarySelectedMapTime(minTime);
    }

    if (!mapRegion && events.length > 0 && inferredLocation) {
        setMapRegion({
            latitude: inferredLocation.latitude,
            longitude: inferredLocation.longitude,
            latitudeDelta: 0.015,
            longitudeDelta: 0.0421,
        });
        setMapZoom(12);
    }

    setSliderMinTime(minTime);
    setSliderMaxTime(maxTime);

  }, [dailySummary, events, date, loading, loadingSummary, selectedMapTime, mapRegion, inferredLocation, temporarySelectedMapTime, workSessions]);

  // Auto-update slider max time for active sessions
  useEffect(() => {
    const isToday = moment(date).isSame(moment(), 'day');
    const hasActiveSession = isToday && workSessions.some(s => s.end_time === null);
    
    if (!hasActiveSession || !sliderMaxTime) return;
    
    // Update slider max time every 10 seconds for active sessions
    const interval = setInterval(() => {
      const newMaxTime = moment().valueOf();
      setSliderMaxTime(newMaxTime);
      
      // If slider is near the end, move it forward too
      if (selectedMapTime && selectedMapTime > newMaxTime - 60000) { // Within 1 minute
        setSelectedMapTime(newMaxTime);
        setTemporarySelectedMapTime(newMaxTime);
      }
    }, 10000);
    
    return () => clearInterval(interval);
  }, [date, workSessions, sliderMaxTime, selectedMapTime]);

  // Effect to update inferred location based on selectedMapTime and events
  useEffect(() => {
    if (selectedMapTime === null || events.length === 0) {
      setInferredLocation(null);
      return;
    }

    let foundEvent: DailyEvent | null = null;

    for (let i = events.length - 1; i >= 0; i--) {
        const current = events[i];
        const currentTime = moment(current.event_timestamp).valueOf();
        if (currentTime <= selectedMapTime) {
            foundEvent = current;
            break;
        }
    }

    if (!foundEvent && events.length > 0) {
        foundEvent = events[0];
    }

    setInferredLocation(foundEvent);
  }, [selectedMapTime, events]);


  // New useEffect to update mapRegion when inferredLocation changes
  useEffect(() => {
    if (inferredLocation) {
      setMapRegion(prevRegion => ({
        latitude: inferredLocation.latitude,
        longitude: inferredLocation.longitude,
        latitudeDelta: prevRegion?.latitudeDelta || 0.015,
        longitudeDelta: prevRegion?.longitudeDelta || 0.0421,
        zoom: mapZoom ?? 12,
      }));
    }
  }, [inferredLocation, mapZoom]);

  // Filter and deduplicate geofence events for timeline (keep all events for map trail)
  const timelineEvents = useMemo(() => {
    const geofenceEvents = events.filter(e => 
      e.event_type === 'enter_geofence' || e.event_type === 'exit_geofence'
    );
    
    // Deduplicate consecutive same-type events for same location
    const deduplicatedEvents: DailyEvent[] = [];
    let lastEvent: DailyEvent | null = null;
    
    geofenceEvents.forEach((event) => {
      // Check if this is a duplicate of the immediately previous event
      if (lastEvent && 
          lastEvent.ref_name === event.ref_name && 
          lastEvent.event_type === event.event_type) {
        return; // Skip consecutive duplicate
      }
      
      // Check for events at exact same timestamp
      if (lastEvent && lastEvent.event_timestamp === event.event_timestamp) {
        return; // Skip same-timestamp duplicate
      }
      
      deduplicatedEvents.push(event);
      lastEvent = event;
    });
    
    return deduplicatedEvents;
  }, [events]);

  const trailCoordinates = useMemo(() => {
    if (!inferredLocation || events.length === 0) return [];
    const idx = events.findIndex(e => e.event_id === inferredLocation.event_id);
    const sliceEnd = idx >= 0 ? idx + 1 : events.length;
    return events.slice(0, sliceEnd).map(e => ({ latitude: e.latitude, longitude: e.longitude }));
  }, [events, inferredLocation]);

  const eventLabel = useMemo(() => {
    if (!inferredLocation || !events.length) return null;
    
    // If current event is a geofence transition, show it immediately
    if (inferredLocation.event_type === 'enter_geofence') {
      return inferredLocation.ref_name ? t('manager.locationReplay.entered', { name: inferredLocation.ref_name }) : null;
    }
    if (inferredLocation.event_type === 'exit_geofence') {
      return inferredLocation.ref_name ? t('manager.locationReplay.left', { name: inferredLocation.ref_name }) : null;
    }
    
    // For tracking events, look back to find the last geofence event before this time
    const currentTime = moment(inferredLocation.event_timestamp).valueOf();
    let lastGeofenceEvent: DailyEvent | null = null;
    
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      const eventTime = moment(event.event_timestamp).valueOf();
      
      if (eventTime > currentTime) continue;
      
      if (event.event_type === 'enter_geofence' || event.event_type === 'exit_geofence') {
        lastGeofenceEvent = event;
        break;
      }
    }
    
    if (!lastGeofenceEvent) {
      // No geofence event before this time, assume in transit
      return t('manager.locationReplay.inTransit');
    }
    
    // If last geofence was enter, we're at that location
    if (lastGeofenceEvent.event_type === 'enter_geofence') {
      return lastGeofenceEvent.ref_name ? t('manager.locationReplay.at', { name: lastGeofenceEvent.ref_name }) : t('manager.locationReplay.atLocation');
    }
    
    // If last geofence was exit, we're in transit
    return t('manager.locationReplay.inTransit');
  }, [inferredLocation, events, t]);

  if (replayEnabled === false) {
    return (
      <View style={styles.centered}>
        <Ionicons name="lock-closed-outline" size={32} color={theme.colors.disabledText} />
        <Text style={styles.disabledTitle} fontType="medium">{t('manager.privacySettings.disabledTitle')}</Text>
        <Text style={styles.centeredText} fontType="regular">
          {userRole === 'owner' ? t('manager.privacySettings.disabledOwner') : t('manager.privacySettings.disabledManager')}
        </Text>
        {userRole === 'owner' && (
          <Button type="outline" title={t('manager.privacySettings.openSettings')} onPress={() => router.push('/(manager)/account')} />
        )}
      </View>
    );
  }

  if (!workerId || !date) {
    return (
      <View style={styles.centered}>
        <Ionicons name="map-outline" size={32} color={theme.colors.disabledText} />
        <Text style={styles.centeredText} fontType="regular">{t('manager.locationReplay.selectWorkerHint')}</Text>
      </View>
    );
  }

  if (!getEmployeeById(workerId)) {
    return (
      <View style={styles.centered}>
        <Text style={styles.centeredText} fontType="regular">{t('manager.locationReplay.noAccess')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {(loading || loadingSummary) ? (
          <ActivityIndicator size="large" color={theme.colors.primary} style={{flex: 1, marginTop: 50}}/>
      ) : (
          <>
              {(events.length === 0 || !dailySummary) ? (
                  <View style={styles.centered}>
                    <Text style={styles.centeredText} fontType="regular">{t('manager.locationReplay.noLocationData')}</Text>
                  </View>
              ) : (
                  <View style={styles.mapCard}>
                      <View style={styles.mapViewContainer}>
                          <MapView
                              style={{ flex: 1 }}
                              region={mapRegion}
                              onRegionChangeComplete={(region) => setMapRegion(region)}
                              selectedWorkers={mapWorker}
                              zoom={mapZoom}
                              onWebZoomChange={setMapZoom}
                              disableWorkerHover
                              disableWorkerPopup
                              polylineCoordinates={trailCoordinates}
                          >
                          </MapView>
                      </View>
                      {dailySummary && sliderMinTime !== null && sliderMaxTime !== null && (
                          <View style={styles.timelineSliderContainer}>
                              <Text style={styles.timelineSliderLabel} fontType="regular">
                                  {t('manager.locationReplay.time')}: {temporarySelectedMapTime ? new Intl.DateTimeFormat(undefined, {
                                      timeZone: viewerTimeZone,
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                      hour12: false,
                                  }).format(new Date(temporarySelectedMapTime)) : 'N/A'}
                              </Text>
                              {eventLabel && (
                                  <Text style={styles.eventLabel} fontType="medium">{eventLabel}</Text>
                              )}
                              
                              {/* Timeline with event markers and work session bars */}
                              <View style={styles.timelineContainer}>
                                {/* Work session bars in background */}
                                {workSessions.map((session, index) => {
                                  const checkIn = moment(session.start_time);
                                  const checkOut = session.end_time 
                                    ? moment(session.end_time) 
                                    : moment(); // Active session goes to now
                                  
                                  const startOffset = checkIn.diff(sliderMinTime);
                                  const duration = checkOut.diff(checkIn);
                                  
                                  const left = Math.max(0, (startOffset / (sliderMaxTime - sliderMinTime)) * 100);
                                  const width = (duration / (sliderMaxTime - sliderMinTime)) * 100;
                                  
                                  return (
                                    <View
                                      key={session.id}
                                      style={[
                                        styles.workSessionBar,
                                        {
                                          left: `${left}%`,
                                          width: `${width}%`,
                                          backgroundColor: sessionColors[index % sessionColors.length],
                                        }
                                      ]}
                                    />
                                  );
                                })}
                                
                                <Slider
                                  style={styles.timelineSlider}
                                  minimumValue={sliderMinTime}
                                  maximumValue={sliderMaxTime}
                                  value={temporarySelectedMapTime || sliderMinTime}
                                  onValueChange={(val) => { setTemporarySelectedMapTime(val); setSelectedMapTime(val); }}
                                  minimumTrackTintColor={theme.colors.primary}
                                  maximumTrackTintColor={theme.colors.cardBorder}
                                  thumbTintColor={theme.colors.primary}
                                />
                                
                                {/* Event markers on timeline - only geofence events */}
                                <View style={styles.eventMarkersContainer}>
                                  {timelineEvents.map((event) => {
                                    const eventTime = moment(event.event_timestamp).valueOf();
                                    const position = ((eventTime - sliderMinTime) / (sliderMaxTime - sliderMinTime)) * 100;
                                    
                                    return (
                                      <View
                                        key={event.event_id}
                                        style={[
                                          styles.eventMarker,
                                          {
                                            left: `${position}%`,
                                            backgroundColor: event.event_type === 'enter_geofence' 
                                              ? theme.colors.success 
                                              : theme.colors.danger,
                                          }
                                        ]}
                                      />
                                    );
                                  })}
                                </View>
                              </View>
                              
                              <View style={styles.timeLabelsContainer}>
                                  <Text style={styles.timeLabel}>{new Intl.DateTimeFormat(undefined, { timeZone: viewerTimeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(sliderMinTime))}</Text>
                                  <Text style={styles.timeLabel} fontType="regular">{new Intl.DateTimeFormat(undefined, { timeZone: viewerTimeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(sliderMaxTime))}</Text>
                              </View>
                              
                              {/* Legend for markers and work sessions */}
                              <View style={styles.legendContainer}>
                                <View style={styles.legendItem}>
                                  <View style={[styles.legendDot, { backgroundColor: theme.colors.success }]} />
                                  <Text style={styles.legendText}>{t('manager.locationReplay.legendEntered')}</Text>
                                </View>
                                <View style={styles.legendItem}>
                                  <View style={[styles.legendDot, { backgroundColor: theme.colors.danger }]} />
                                  <Text style={styles.legendText}>{t('manager.locationReplay.legendExited')}</Text>
                                </View>
                                {workSessions.map((session, index) => (
                                  <View key={session.id} style={styles.legendItem}>
                                    <View style={[styles.legendDot, { backgroundColor: sessionColors[index % sessionColors.length] }]} />
                                    <Text style={styles.legendText}>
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
              )}
          </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
    // Sits inside the white panel card of the page.
    container: { flex: 1, padding: theme.spacing(2) },
    centered: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: theme.spacing(1.5),
        padding: theme.spacing(3),
    },
    centeredText: { color: theme.colors.bodyText, fontSize: theme.fontSizes.md, textAlign: 'center', maxWidth: 360 },
    disabledTitle: { color: theme.colors.headingText, fontSize: theme.fontSizes.lg },
    mapCard: {
        flex: 1,
        minHeight: 400,
    },
    mapViewContainer: {
        flex: 1,
        borderRadius: PANEL_INNER_RADIUS,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: theme.colors.cardBorder,
    },
    timelineSliderContainer: {
        marginTop: theme.spacing(2),
        paddingHorizontal: theme.spacing(1),
        width: '100%',
    },
    timelineSliderLabel: {
        fontSize: 14,
        color: theme.colors.bodyText,
        marginBottom: theme.spacing(1),
        textAlign: 'center',
    },
    timelineContainer: {
        position: 'relative',
        width: '100%',
        height: 40,
    },
    workSessionBar: {
        position: 'absolute',
        top: 15,
        height: 10,
        borderRadius: 2,
        opacity: 0.3,
        pointerEvents: 'none',
    },
    timelineSlider: {
        width: '100%',
        height: 40,
    },
    eventMarkersContainer: {
        position: 'absolute',
        top: 18,
        left: 0,
        right: 0,
        height: 4,
        pointerEvents: 'none',
    },
    eventMarker: {
        position: 'absolute',
        width: 8,
        height: 8,
        borderRadius: 4,
        borderWidth: 2,
        borderColor: 'white',
        marginLeft: -4,
        marginTop: -2,
    },
    timeLabelsContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: theme.spacing(0.5),
        paddingHorizontal: theme.spacing(1),
    },
    timeLabel: {
        fontSize: 12,
        color: theme.colors.bodyText,
    },
    eventLabel: {
        fontSize: 13,
        color: theme.colors.primary,
        textAlign: 'center',
        marginBottom: theme.spacing(1),
    },
    legendContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 16,
        marginTop: theme.spacing(2),
        paddingTop: theme.spacing(2),
        borderTopWidth: 1,
        borderTopColor: theme.colors.divider,
        flexWrap: 'wrap',
    },
    legendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    legendDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        borderWidth: 2,
        borderColor: 'white',
    },
    legendText: {
        fontSize: 11,
        color: theme.colors.bodyText,
    },
});

export default LocationReplayMapOnlyPanel;
