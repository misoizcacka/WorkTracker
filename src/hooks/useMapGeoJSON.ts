import { useMemo } from 'react';
import { FeatureCollection, Point, LineString, Feature } from 'geojson';
import moment from 'moment';

// Define interfaces for inputs as specified by the user
export interface Assignment {
  id: string;
  lat: number;
  lng: number;
  startTime: string; // ISO string
  endTime: string; // ISO string
  sortKey: number;
  name: string; // Assuming name is needed for point properties
  address?: string;
  totalDurationMinutes?: number;
  visits?: {
    startTime: string;
    endTime: string;
    isStillThere?: boolean;
  }[];
}

export interface LocationEvent {
  lat: number;
  lng: number;
  timestamp: string; // ISO string
  type: string;
}

interface UseMapGeoJSONProps {
  assignments: Assignment[];
  locationEvents: LocationEvent[];
  reportDate: Date; // Needed for handling un-ended assignments
}

interface UseMapGeoJSONResult {
  assignmentPointsGeoJSON: FeatureCollection<Point>;
  assignmentSegmentsGeoJSON: FeatureCollection<LineString>;
  fullTrailGeoJSON: FeatureCollection<LineString>;
  trackingDotsGeoJSON: FeatureCollection<Point>;
}

export const useMapGeoJSON = ({ assignments, locationEvents, reportDate }: UseMapGeoJSONProps): UseMapGeoJSONResult => {
  const trackingDotsGeoJSON: FeatureCollection<Point> = useMemo(() => {
    const features: Feature<Point>[] = locationEvents
      .filter(event => event.type !== 'enter_geofence' && event.type !== 'exit_geofence')
      .map(event => ({
        type: 'Feature',
        properties: {
          type: event.type,
          timestamp: event.timestamp
        },
        geometry: {
          type: 'Point',
          coordinates: [event.lng, event.lat],
        },
      }));
    return {
      type: 'FeatureCollection',
      features: features,
    };
  }, [locationEvents]);

  const assignmentPointsGeoJSON: FeatureCollection<Point> = useMemo(() => {
    const features: Feature<Point>[] = assignments.map((assignment, index) => ({
      type: 'Feature',
      properties: {
        id: assignment.id,
        name: assignment.name,
        address: assignment.address || '',
        startTime: assignment.startTime,
        endTime: assignment.endTime,
        assignmentOrder: index + 1, // 1-based index
      },
      geometry: {
        type: 'Point',
        coordinates: [assignment.lng, assignment.lat],
      },
    }));
    return {
      type: 'FeatureCollection',
      features: features,
    };
  }, [assignments]);

  const assignmentSegmentsGeoJSON: FeatureCollection<LineString> = useMemo(() => {
    const features: Feature<LineString>[] = [];
    for (let i = 0; i < assignments.length - 1; i++) {
      const currentAssignment = assignments[i];
      const nextAssignment = assignments[i + 1];

      const segmentEvents = locationEvents.filter(event => {
        const eventTime = new Date(event.timestamp).getTime();
        const endTime = new Date(currentAssignment.endTime).getTime();
        const nextStartTime = new Date(nextAssignment.startTime).getTime();
        return eventTime >= endTime && eventTime <= nextStartTime;
      }).sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()); // Ensure chronological order

      if (segmentEvents.length > 1) {
        features.push({
          type: 'Feature',
          properties: {
            fromAssignment: i,
            toAssignment: i + 1,
            fromAssignmentName: currentAssignment.name,
            toAssignmentName: nextAssignment.name,
          },
          geometry: {
            type: 'LineString',
            coordinates: segmentEvents.map(event => [event.lng, event.lat]),
          },
        });
      }
    }
    return {
      type: 'FeatureCollection',
      features: features,
    };
  }, [assignments, locationEvents]);

  const fullTrailGeoJSON: FeatureCollection<LineString> = useMemo(() => {
    // Sort all location events chronologically
    const sortedLocationEvents = [...locationEvents].sort((a, b) => 
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    console.log('🗺️ Daily Report: Building trail from', sortedLocationEvents.length, 'location events');
    console.log('🗺️ Daily Report: Assignments (work sessions):', assignments.length);

    if (sortedLocationEvents.length < 2) {
      return {
        type: 'FeatureCollection',
        features: [],
      };
    }

    // Define distinct colors for each work session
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

    // Helper function to find which assignment (work session) a location event belongs to
    const getAssignmentForEvent = (eventTimestamp: string): Assignment | null => {
      const eventTime = moment(eventTimestamp);
      return assignments.find(a => 
        eventTime.isSameOrAfter(moment(a.startTime)) && 
        eventTime.isSameOrBefore(moment(a.endTime))
      ) || null;
    };

    // Group location events by work session
    const features: Feature<LineString>[] = [];
    let currentSessionId: string | null = null;
    let currentSegmentEvents: LocationEvent[] = [];

    sortedLocationEvents.forEach((event, i) => {
      const assignment = getAssignmentForEvent(event.timestamp);
      const sessionId = assignment?.id || 'break';

      if (currentSessionId === null) {
        // First event
        currentSessionId = sessionId;
        currentSegmentEvents.push(event);
      } else if (currentSessionId === sessionId) {
        // Same session, add to current segment
        currentSegmentEvents.push(event);
      } else {
        // Session changed, finalize previous segment
        if (currentSegmentEvents.length >= 2) {
          const assignmentIndex = assignments.findIndex(a => a.id === currentSessionId);
          const color = currentSessionId === 'break' 
            ? '#9CA3AF' // Gray for breaks/travel between sessions
            : sessionColors[assignmentIndex % sessionColors.length];

          features.push({
            type: 'Feature',
            properties: {
              color,
              sessionId: currentSessionId,
              sessionName: currentSessionId === 'break' ? 'Travel/Break' : assignments.find(a => a.id === currentSessionId)?.name,
              startTime: currentSegmentEvents[0].timestamp,
              endTime: currentSegmentEvents[currentSegmentEvents.length - 1].timestamp,
            },
            geometry: {
              type: 'LineString',
              coordinates: currentSegmentEvents.map(e => [e.lng, e.lat]),
            },
          });
        }

        // Start new segment
        currentSessionId = sessionId;
        currentSegmentEvents = [event];
      }
    });

    // Finalize last segment
    if (currentSegmentEvents.length >= 2) {
      const assignmentIndex = assignments.findIndex(a => a.id === currentSessionId);
      const color = currentSessionId === 'break' 
        ? '#9CA3AF' 
        : sessionColors[assignmentIndex % sessionColors.length];

      features.push({
        type: 'Feature',
        properties: {
          color,
          sessionId: currentSessionId,
          sessionName: currentSessionId === 'break' ? 'Travel/Break' : assignments.find(a => a.id === currentSessionId)?.name,
          startTime: currentSegmentEvents[0].timestamp,
          endTime: currentSegmentEvents[currentSegmentEvents.length - 1].timestamp,
        },
        geometry: {
          type: 'LineString',
          coordinates: currentSegmentEvents.map(e => [e.lng, e.lat]),
        },
      });
    }

    console.log('🗺️ Created', features.length, 'trail segments (one per work session)');
    return {
      type: 'FeatureCollection',
      features: features,
    };
  }, [locationEvents, assignments]);

  return { assignmentPointsGeoJSON, assignmentSegmentsGeoJSON, fullTrailGeoJSON, trackingDotsGeoJSON };
};