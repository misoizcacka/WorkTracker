import React, { useState, useContext, useMemo, useEffect } from 'react';
import { View, StyleSheet, FlatList, Pressable, Platform } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import { MapView } from '../../components/MapView';
import SubNavBar from '../../components/SubNavBar';
import { useSession } from '~/context/AuthContext';
import { EmployeesContext, EmployeesContextType } from '~/context/EmployeesContext';
import { Project, ProjectsContext, ProjectsContextType } from '~/context/ProjectsContext';
import { theme } from '../../theme'; // Corrected import path
import AnimatedScreen from '../../components/AnimatedScreen'; // Corrected import path
import { Ionicons } from '@expo/vector-icons'; 
import UserAvatar from '../../components/UserAvatar';
import { useTranslation } from 'react-i18next';

import { Employee } from '../../types';
import { fetchLatestLocationForWorkers, LatestLocation } from '~/services/locationEvents';
import { supabase } from '~/utils/supabase';

// Concentric corners: panels are radius.lg with spacing(2) padding, so inner elements get 24 - 16 = 8.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

export default function MapOverviewScreen() { 
  const { user } = useSession();
  const { employees } = useContext(EmployeesContext) as EmployeesContextType;
  const { projects } = useContext(ProjectsContext) as ProjectsContextType;
  const { t } = useTranslation();

  const [selectedWorkers, setSelectedWorkers] = useState<Employee[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<Project[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchTermProject, setSearchTermProject] = useState('');
  const [workerLocations, setWorkerLocations] = useState<LatestLocation[]>([]);
  const [workersWithGPSToday, setWorkersWithGPSToday] = useState<Set<string>>(new Set());

  // Fetch workers who have GPS data today
  useEffect(() => {
    const fetchWorkersWithGPS = async () => {
      try {
        const today = new Date();
        const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        
        const { data, error } = await supabase
          .from('location_events')
          .select('worker_id')
          .gte('created_at', startOfDay.toISOString());
        
        if (error) throw error;
        
        const workerIds = new Set(data?.map(row => row.worker_id) || []);
        setWorkersWithGPSToday(workerIds);
      } catch (error) {
        console.error('Error fetching workers with GPS today:', error);
      }
    };

    fetchWorkersWithGPS();
    // Refresh every 5 minutes to catch new workers who start their day
    const interval = setInterval(fetchWorkersWithGPS, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Initial fetch of locations
  useEffect(() => {
    if (selectedWorkers.length > 0) {
      const workerIds = selectedWorkers.map(w => w.id);
      fetchLatestLocationForWorkers(workerIds).then(locations => {
        setWorkerLocations(current => {
          // Merge initial fetch with existing (real-time) locations, 
          // keeping the most recent one for each worker.
          const merged = [...current];
          locations.forEach(newLoc => {
            const existingIdx = merged.findIndex(l => l.worker_id === newLoc.worker_id);
            if (existingIdx === -1) {
              merged.push(newLoc);
            } else {
              const existing = merged[existingIdx];
              if (new Date(newLoc.timestamp) > new Date(existing.timestamp)) {
                merged[existingIdx] = newLoc;
              }
            }
          });
          return merged;
        });
      });
    } else {
      setWorkerLocations([]);
    }
  }, [selectedWorkers]);

  // Real-time subscription for location updates
  useEffect(() => {
    if (selectedWorkers.length === 0) return;

    const workerIds = selectedWorkers.map(w => w.id);
    
    // Use a unique channel name to avoid conflicts during rapid toggling
    const channelId = `map-overview-${Math.random().toString(36).substring(7)}`;
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'location_events',
        },
        (payload) => {
          const newEvent = payload.new;
          if (workerIds.includes(newEvent.worker_id)) {
            const updatedLocation: LatestLocation = {
              worker_id: newEvent.worker_id,
              latitude: newEvent.latitude,
              longitude: newEvent.longitude,
              timestamp: newEvent.created_at,
              full_name: '', 
            };

            setWorkerLocations(current => {
              const existingIdx = current.findIndex(l => l.worker_id === updatedLocation.worker_id);
              if (existingIdx === -1) {
                return [...current, updatedLocation];
              }
              
              const existing = current[existingIdx];
              // Only update if the new event is actually newer
              if (new Date(updatedLocation.timestamp) > new Date(existing.timestamp)) {
                const newLocations = [...current];
                newLocations[existingIdx] = updatedLocation;
                return newLocations;
              }
              return current;
            });
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('Real-time subscription active for workers:', workerIds);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedWorkers]);

  const handleWorkerPress = (employee: Employee) => {
    setSelectedWorkers(prev =>
      prev.find(e => e.id === employee.id)
        ? prev.filter(e => e.id !== employee.id)
        : [...prev, employee]
    );
  };

  const handleProjectPress = (project: Project) => {
    setSelectedProjects(prev =>
      prev.find(p => p.id === project.id)
        ? prev.filter(p => p.id !== project.id) // Fixed logic here: filter by project.id, not p.id
        : [...prev, project]
    );
  };

  const filteredWorkers = employees.filter((employee: Employee) => // Explicitly typed
    employee.full_name.toLowerCase().includes(searchTerm.toLowerCase()) &&
    employee.role === 'worker' &&
    employee.status === 'active' && // Only show active workers on live map
    employee.id !== user?.id
  );

  const filteredProjects = useMemo(() =>
    projects.filter((project: Project) => // Explicitly typed
      project.status === 'active' &&
      project.name.toLowerCase().includes(searchTermProject.toLowerCase())
    ),
    [projects, searchTermProject]
  );

  useEffect(() => {
    setSelectedProjects((currentSelected) =>
      currentSelected.filter((selectedProject) =>
        projects.some((project) => project.id === selectedProject.id && project.status === 'active')
      )
    );
  }, [projects]);

  const renderWorkerItem = ({ item }: { item: Employee }) => {
    const isSelected = selectedWorkers.some(e => e.id === item.id);
    const locationData = workerLocations.find(l => l.worker_id === item.id);
    const hasGPSToday = workersWithGPSToday.has(item.id);

    // Worker status from how recent the last GPS point is
    const getWorkerStatus = () => {
      if (!hasGPSToday) {
        return { status: 'no-data', color: theme.colors.disabledText, label: t('manager.mapOverview.statusNoLocationData') };
      }
      if (!locationData) {
        // Has GPS today but not loaded yet (not selected)
        return { status: 'unknown', color: theme.colors.iconColor, label: t('manager.mapOverview.statusHasLocationData') };
      }
      const minutesAgo = (Date.now() - new Date(locationData.timestamp).getTime()) / (1000 * 60);
      if (minutesAgo < 15) return { status: 'active', color: theme.colors.success, label: t('manager.mapOverview.statusActiveNow') };
      if (minutesAgo < 120) return { status: 'recent', color: theme.colors.warning, label: t('manager.mapOverview.statusRecentActivity') };
      return { status: 'earlier', color: '#F97316', label: t('manager.mapOverview.statusActiveEarlier') };
    };

    const workerStatus = getWorkerStatus();
    const isDisabled = workerStatus.status === 'no-data';

    return (
      <Pressable
        onPress={() => handleWorkerPress(item)}
        disabled={isDisabled}
        style={(state: any) => [
          styles.listRow,
          state.hovered && !isSelected && !isDisabled && styles.listRowHovered,
          isSelected && styles.listRowSelected,
          isDisabled && styles.listRowDisabled,
        ]}
      >
        <Ionicons
          name={isSelected ? 'checkbox' : 'square-outline'}
          size={20}
          color={isSelected ? theme.colors.primary : theme.colors.bodyText}
          style={styles.checkIcon}
        />
        <View style={styles.avatarContainer}>
          <UserAvatar avatarUrl={item.avatar_url} size={40} />
          <View style={[styles.statusDot, { backgroundColor: workerStatus.color }]} />
        </View>
        <View style={styles.rowInfo}>
          <Text style={[styles.rowName, isSelected && styles.rowNameSelected]} fontType="medium" numberOfLines={1}>
            {item.full_name}
          </Text>
          <Text style={styles.rowSub} fontType="regular" numberOfLines={1}>
            {item.employee_number ? `#${item.employee_number} · ` : ''}{workerStatus.label}
          </Text>
        </View>
      </Pressable>
    );
  };

  const renderProjectItem = ({ item }: { item: Project }) => {
    const isSelected = selectedProjects.some(p => p.id === item.id);
    return (
      <Pressable
        onPress={() => handleProjectPress(item)}
        style={(state: any) => [styles.listRow, state.hovered && !isSelected && styles.listRowHovered, isSelected && styles.listRowSelected]}
      >
        <Ionicons
          name={isSelected ? 'checkbox' : 'square-outline'}
          size={20}
          color={isSelected ? theme.colors.primary : theme.colors.bodyText}
          style={styles.checkIcon}
        />
        <View style={[styles.projectDot, { backgroundColor: item.color || theme.colors.primary }]} />
        <View style={styles.rowInfo}>
          <Text style={[styles.rowName, isSelected && styles.rowNameSelected]} fontType="medium" numberOfLines={1}>{item.name}</Text>
          {item.address ? <Text style={styles.rowSub} fontType="regular" numberOfLines={1}>{item.address}</Text> : null}
        </View>
      </Pressable>
    );
  };

  const mapViewSelectedWorkers = useMemo(() => {
    return selectedWorkers.map((e: Employee) => {
      const locationData = workerLocations.find(l => l.worker_id === e.id);
      return {
        id: e.id,
        name: e.full_name,
        avatar: e.public_avatar_url ?? undefined,
        location: locationData ? {
          latitude: locationData.latitude,
          longitude: locationData.longitude,
        } : undefined,
        lastSeen: locationData?.timestamp,
      };
    });
  }, [selectedWorkers, workerLocations]);

  const mapViewSelectedProjects = useMemo(() => {
    return selectedProjects.map(p => ({
      id: p.id,
      name: p.name,
      address: p.address,
      location: p.location,
      color: p.color,
      lastModified: p.lastModified,
    }));
  }, [selectedProjects]);

  // Calculate initial region from first selected worker or project
  const mapInitialRegion = useMemo(() => {
    // Try to get first worker location
    if (mapViewSelectedWorkers.length > 0 && mapViewSelectedWorkers[0].location) {
      return {
        latitude: mapViewSelectedWorkers[0].location.latitude,
        longitude: mapViewSelectedWorkers[0].location.longitude,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1,
        zoom: 12,
      };
    }
    
    // Try to get first project location
    if (mapViewSelectedProjects.length > 0 && mapViewSelectedProjects[0].location) {
      return {
        latitude: mapViewSelectedProjects[0].location.latitude,
        longitude: mapViewSelectedProjects[0].location.longitude,
        latitudeDelta: 0.1,
        longitudeDelta: 0.1,
        zoom: 12,
      };
    }
    
    // Default to world view if nothing selected (won't be used since map is hidden)
    return {
      latitude: 0,
      longitude: 0,
      latitudeDelta: 180,
      longitudeDelta: 180,
      zoom: 2,
    };
  }, [mapViewSelectedWorkers, mapViewSelectedProjects]);


  return (
    <View style={{ flex: 1 }}>
      <SubNavBar items={[
        { label: t('manager.navigation.projects'), href: '/(manager)/projects' },
        { label: t('manager.navigation.commonLocations'), href: '/(manager)/common-locations' },
        { label: t('manager.navigation.liveMap'), href: '/(manager)/map-overview' },
        { label: t('manager.navigation.locationReplay'), href: '/(manager)/location-replay' },
      ]} />
      <AnimatedScreen>
      <View style={styles.pageHeader}>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.mapOverview.title')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.mapOverview.subtitle')}</Text>
      </View>
      {/* Three separate cards on the gray page, like worker assignments. */}
      <View style={styles.mainContentCard}>
        <View style={styles.mainLayout}>
          <View style={[styles.panel, styles.sidePanel]}>
            <Text style={styles.panelTitle} fontType="medium">{t('manager.mapOverview.workers')}</Text>
            <TextInput
              style={styles.searchInput}
              radius={PANEL_INNER_RADIUS}
              placeholder={t('manager.mapOverview.searchWorkers')}
              value={searchTerm}
              onChangeText={setSearchTerm}
              placeholderTextColor={theme.colors.disabledText}
            />
            <FlatList
              data={filteredWorkers}
              renderItem={renderWorkerItem}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.workerListContent}
            />
          </View>

          <View style={[styles.panel, styles.mapPanel]}>
            {selectedWorkers.length === 0 ? (
              <View style={styles.emptyMap}>
                <Ionicons name="map-outline" size={32} color={theme.colors.disabledText} />
                <Text style={styles.emptyMapText} fontType="regular">
                  {t('manager.mapOverview.selectWorkerHint')}
                </Text>
              </View>
            ) : (
              <MapView
                initialRegion={mapInitialRegion}
                selectedWorkers={mapViewSelectedWorkers}
                selectedProjects={mapViewSelectedProjects}
              />
            )}
          </View>

          <View style={[styles.panel, styles.sidePanel]}>
            <Text style={styles.panelTitle} fontType="medium">{t('manager.mapOverview.projects')}</Text>
            <TextInput
              style={styles.searchInput}
              radius={PANEL_INNER_RADIUS}
              placeholder={t('manager.mapOverview.searchProjects')}
              value={searchTermProject}
              onChangeText={setSearchTermProject}
              placeholderTextColor={theme.colors.disabledText}
            />
            <FlatList
              data={filteredProjects} 
              renderItem={renderProjectItem}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.projectListContent}
            />
          </View>
        </View>
      </View>
      </AnimatedScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  mainContentCard: {
    flex: 1,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  pageHeader: {
    paddingVertical: theme.spacing(4),
    paddingHorizontal: theme.spacing(2),
    backgroundColor: theme.colors.background,
    alignItems: 'flex-start',
  },
  pageTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  pageSubtitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.bodyText,
  },
  mainLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: theme.spacing(2),
  },
  panel: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  sidePanel: { width: 280, padding: theme.spacing(2) },
  mapPanel: { flex: 1 },
  emptyMap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
  },
  emptyMapText: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.md,
    textAlign: 'center',
    maxWidth: 320,
  },
  panelTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  searchInput: {
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    color: theme.colors.headingText,
  },
  workerListContent: { paddingBottom: theme.spacing(2) },
  projectListContent: { paddingBottom: theme.spacing(2) },
  // Lists you pick from: plain rows, gray on hover, primaryMuted when selected.
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.25),
    borderRadius: PANEL_INNER_RADIUS,
    marginBottom: theme.spacing(0.5),
    backgroundColor: 'transparent',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  listRowHovered: { backgroundColor: theme.colors.pageBackground },
  listRowSelected: { backgroundColor: theme.colors.primaryMuted },
  listRowDisabled: {
    opacity: 0.45,
    ...Platform.select({ web: { cursor: 'default' } as any }),
  },
  checkIcon: { marginRight: theme.spacing(1) },
  avatarContainer: { position: 'relative', marginRight: theme.spacing(1.25) },
  statusDot: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    bottom: 0,
    right: 0,
    borderWidth: 2,
    borderColor: theme.colors.cardBackground,
  },
  projectDot: { width: 10, height: 10, borderRadius: 5, marginRight: theme.spacing(1.25) },
  rowInfo: { flex: 1, minWidth: 0 },
  rowName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  rowNameSelected: { color: theme.colors.primary },
  rowSub: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },

});
