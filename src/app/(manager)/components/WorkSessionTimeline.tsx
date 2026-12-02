import React from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { Text } from '~/components/Themed';
import { theme } from '~/theme';
import moment from 'moment';

interface WorkSession {
  id: string;
  check_in_at: string;
  check_out_at: string | null;
  sessionIndex: number;
  color: string;
}

interface WorkSessionTimelineProps {
  workSessions: WorkSession[];
  date: Date;
  timezone: string;
}

const WorkSessionTimeline = ({ workSessions, date, timezone }: WorkSessionTimelineProps) => {
  if (workSessions.length === 0) {
    return null;
  }

  // Calculate timeline bounds
  const dayStart = moment(date).startOf('day');
  const dayEnd = moment(date).endOf('day');
  const isToday = moment(date).isSame(moment(), 'day');

  // Find the actual time range of work sessions
  const firstCheckIn = moment(workSessions[0].check_in_at);
  const lastSession = workSessions[workSessions.length - 1];
  const lastCheckOut = lastSession.check_out_at 
    ? moment(lastSession.check_out_at) 
    : (isToday ? moment() : moment(lastSession.check_in_at).add(8, 'hours')); // Fallback if still checked in

  // Timeline starts 1 hour before first check-in, ends 1 hour after last check-out (but within day bounds)
  const timelineStart = moment.max(dayStart, firstCheckIn.clone().subtract(1, 'hour'));
  const timelineEnd = moment.min(dayEnd, lastCheckOut.clone().add(1, 'hour'));
  const totalTimelineMs = timelineEnd.diff(timelineStart);

  // Format time for display
  const formatTime = (time: moment.Moment) => {
    return time.format('HH:mm');
  };

  // Calculate position and width for a session bar
  const getSessionStyle = (session: WorkSession) => {
    const checkIn = moment(session.check_in_at);
    const checkOut = session.check_out_at 
      ? moment(session.check_out_at) 
      : (isToday ? moment() : checkIn.clone().add(8, 'hours'));

    const startOffset = checkIn.diff(timelineStart);
    const duration = checkOut.diff(checkIn);

    const left = (startOffset / totalTimelineMs) * 100;
    const width = (duration / totalTimelineMs) * 100;

    return {
      left: `${left}%` as any, // Web-only percentage positioning
      width: `${width}%` as any, // Web-only percentage sizing
      backgroundColor: session.color,
    };
  };

  // Generate time markers (every 2 hours)
  const timeMarkers: moment.Moment[] = [];
  let currentMarker = timelineStart.clone().startOf('hour');
  if (currentMarker.isBefore(timelineStart)) {
    currentMarker.add(1, 'hour');
  }

  while (currentMarker.isBefore(timelineEnd)) {
    if (currentMarker.hour() % 2 === 0 || currentMarker.isSame(timelineStart, 'hour')) {
      timeMarkers.push(currentMarker.clone());
    }
    currentMarker.add(1, 'hour');
  }
  // Always add the end marker
  if (!timeMarkers.some(m => m.isSame(timelineEnd, 'hour'))) {
    timeMarkers.push(timelineEnd.clone());
  }

  return (
    <View style={styles.timelineContainer}>
      <Text style={styles.timelineTitle} fontType="medium">Work Sessions Timeline</Text>
      
      {/* Timeline bar with sessions */}
      <View style={styles.timelineBarContainer}>
        {/* Background bar */}
        <View style={styles.timelineBackground} />
        
        {/* Session bars */}
        {workSessions.map((session) => (
          <View
            key={session.id}
            style={[styles.sessionBar, getSessionStyle(session)]}
          >
            {/* Show time labels on the bar if it's wide enough */}
            {Platform.OS === 'web' && (
              <View style={styles.sessionBarContent}>
                <Text style={styles.sessionBarText} numberOfLines={1}>
                  {formatTime(moment(session.check_in_at))} - {formatTime(session.check_out_at ? moment(session.check_out_at) : moment())}
                </Text>
              </View>
            )}
          </View>
        ))}
        
        {/* Time markers */}
        {timeMarkers.map((marker, index) => {
          const offset = marker.diff(timelineStart);
          const position = (offset / totalTimelineMs) * 100;
          
          return (
            <View
              key={index}
              style={[styles.timeMarker, { left: `${position}%` as any }]}
            >
              <View style={styles.timeMarkerLine} />
              <Text style={styles.timeMarkerText}>{formatTime(marker)}</Text>
            </View>
          );
        })}
      </View>

      {/* Legend */}
      <View style={styles.legendContainer}>
        {workSessions.map((session, index) => (
          <View key={session.id} style={styles.legendItem}>
            <View style={[styles.legendColor, { backgroundColor: session.color }]} />
            <Text style={styles.legendText} fontType="regular">
              Session {session.sessionIndex + 1}: {formatTime(moment(session.check_in_at))} - {formatTime(session.check_out_at ? moment(session.check_out_at) : moment())}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  timelineContainer: {
    marginTop: theme.spacing(3),
    paddingTop: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  timelineTitle: {
    fontSize: 16,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  timelineBarContainer: {
    position: 'relative',
    height: 60,
    marginBottom: theme.spacing(4),
  },
  timelineBackground: {
    position: 'absolute',
    top: 15,
    left: 0,
    right: 0,
    height: 30,
    backgroundColor: theme.colors.borderColor,
    borderRadius: 4,
  },
  sessionBar: {
    position: 'absolute',
    top: 15,
    height: 30,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({
      web: {
        boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
      },
      default: {
        elevation: 2,
      },
    }),
  },
  sessionBarContent: {
    paddingHorizontal: theme.spacing(1),
  },
  sessionBarText: {
    fontSize: 11,
    color: 'white',
    fontWeight: '600',
  },
  timeMarker: {
    position: 'absolute',
    top: 0,
    height: 60,
    alignItems: 'center',
  },
  timeMarkerLine: {
    width: 1,
    height: 45,
    backgroundColor: theme.colors.borderColor,
  },
  timeMarkerText: {
    fontSize: 11,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  legendContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginTop: theme.spacing(2),
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  legendColor: {
    width: 16,
    height: 16,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 13,
    color: theme.colors.bodyText,
  },
});

export default WorkSessionTimeline;
