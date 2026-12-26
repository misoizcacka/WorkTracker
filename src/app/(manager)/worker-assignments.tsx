import React, { useState, useCallback, useContext, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Platform, TouchableOpacity, Image, FlatList, ScrollView, Pressable } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '~/components/Themed';
import moment from 'moment';
import { DragDropContext, DropResult, Droppable } from '@hello-pangea/dnd';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SubNavBar from '~/components/SubNavBar';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';

// NEW: Use new types for AssignmentsContext
import { Employee, Project, CommonLocation, AssignmentRecord, ProcessedAssignmentStep } from '~/types';
import { useAssignments } from '~/context/AssignmentsContext'; // NEW: AssignmentsContext
import ScheduleGrid from '~/components/ScheduleGrid';
import CrossPlatformDatePicker from '~/components/CrossPlatformDatePicker';
// NEW: AddAssignmentModal and SetAssignmentTimeModal are now used differently with AssignmentsContext
import AddAssignmentModal from '~/components/AddAssignmentModal';
import SetAssignmentTimeModal from '~/components/SetAssignmentTimeModal';
import { theme } from '~/theme';
import { EmployeesContext } from '~/context/EmployeesContext';
import { useProjects } from '~/context/ProjectsContext';
import DraggableProjectItem from '~/components/DraggableProjectItem';
import DraggableLocationItem from '~/components/DraggableLocationItem'; // NEW: For common locations
import { Ionicons } from '@expo/vector-icons';
import { useSession } from '~/context/AuthContext'; // NEW: For user session
import Toast from 'react-native-toast-message'; // NEW: For toast messages
import { generateKeyBetween } from '~/utils/fractionalIndexing'; // NEW: For fractional indexing
import UserAvatar from '~/components/UserAvatar';
import { SkeletonBlock, SkeletonGroup } from '~/components/Skeleton';

// Placeholder cards while projects or locations load.
const ListSkeleton = () => (
  <SkeletonGroup>
    {[0, 1, 2, 3].map(i => (
      <View key={i} style={{ padding: theme.spacing(1.5), marginBottom: theme.spacing(1), borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.cardBorder, gap: 6 }}>
        <SkeletonBlock width={i % 2 === 0 ? '65%' : '50%'} height={13} />
        <SkeletonBlock width="40%" height={11} />
      </View>
    ))}
  </SkeletonGroup>
);
import { batchCheckHourlyRates } from '~/services/hourlyRates'; // NEW: Check hourly rates

// Helper component from old project-assignment.tsx
const CrossPlatformScrollContainer = React.forwardRef((props: any, ref) => {
    if (Platform.OS === 'web') {
      return <div ref={ref as any} {...props} style={{...props.style, overflowY: 'auto'}} />;
    } else {
      return <ScrollView ref={ref as any} {...props} scrollEventThrottle={400} />; // Add scrollEventThrottle for performance
    }
  });

export default function ProjectAssignmentScreen() {
  const { employees } = useContext(EmployeesContext)!;
  const { projects, isLoading: projectsLoading } = useProjects()!;
  const { user } = useSession()!; // NEW: From useSession
  const { t } = useTranslation();

  // NEW: Use AssignmentsContext for data management
  const {
    processedAssignments,
    assignments, // Raw assignments from context
    commonLocations,
    loadAssignmentsForDate,
    clearAssignments,
    insertAssignmentStep,
    updateAssignmentSortKey,
    deleteAssignmentStep,
    moveAssignmentBetweenWorkers,
    isLoading: assignmentsLoading,
    updateAssignmentStartTime,
  } = useAssignments();

  // The dashboard's "Plan tomorrow" opens this screen with ?date=YYYY-MM-DD.
  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();
  const parseDateParam = (value?: string) => {
    const m = value ? moment(value, 'YYYY-MM-DD', true) : null;
    return m?.isValid() ? m.toDate() : null;
  };

  const [selectedDate, setSelectedDate] = useState<Date>(() => parseDateParam(dateParam) ?? new Date());

  useEffect(() => {
    const parsed = parseDateParam(dateParam);
    if (parsed) setSelectedDate(prev => (moment(prev).isSame(parsed, 'day') ? prev : parsed));
  }, [dateParam]);
  // NEW: State for SetAssignmentTimeModal, uses editingStep
  const [isSetTimeModalVisible, setIsSetTimeModalVisible] = useState(false);
  const [editingStep, setEditingStep] = useState<{workerId: string, stepId: string, startTime: string | null} | null>(null);

  const [selectedWorkers, setSelectedWorkers] = useState<Employee[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchTermProject, setSearchTermProject] = useState('');
  const [searchTermLocation, setSearchTermLocation] = useState(''); // NEW: For common locations search
  const [workerHourlyRates, setWorkerHourlyRates] = useState<Map<string, boolean>>(new Map()); // NEW: Track which workers have rates

  // NEW: State for AddAssignmentModal
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [addingToWorkerId, setAddingToWorkerId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'projects' | 'locations'>('projects'); // NEW: State for active tab

  const prevSelectedWorkersRef = useRef<Employee[]>([]);

  // NEW: Handle add assignment for modal
  const handleAddAssignment = (workerId: string) => {
    setAddingToWorkerId(workerId);
    setIsAddModalVisible(true);
  };

  const handleWorkerPress = (employee: Employee) => {
    setSelectedWorkers(prev =>
      prev.find(e => e.id === employee.id)
        ? prev.filter(e => e.id !== employee.id)
        : [...prev, employee]
    );
  };

  const filteredWorkers = employees.filter(employee =>
    employee.full_name.toLowerCase().includes(searchTerm.toLowerCase()) &&
    employee.role === 'worker' &&
    employee.status === 'active' && // Only show active workers for assignments
    employee.id !== user?.id
  );

  const filteredProjects = React.useMemo(() =>
    projects.filter(project =>
      project.status === 'active' &&
      project.name.toLowerCase().includes(searchTermProject.toLowerCase())
    ),
    [projects, searchTermProject]
  );
  
  // NEW: Filtered locations
  const filteredLocations = React.useMemo(() =>
      commonLocations.filter((location: CommonLocation) =>
          location.name.toLowerCase().includes(searchTermLocation.toLowerCase())
      ),
      [commonLocations, searchTermLocation]
  );

  // Effect for date changes (from current worker-assignments.tsx)
  useEffect(() => {
    clearAssignments();
    const workerIds = selectedWorkers.map(w => w.id);
    if (workerIds.length > 0) {
      const dateStr = moment(selectedDate).format('YYYY-MM-DD');
      loadAssignmentsForDate(dateStr, workerIds);
    }
  }, [selectedDate, clearAssignments, loadAssignmentsForDate, selectedWorkers.length]);

  // Effect for worker selection changes (from current worker-assignments.tsx)
  useEffect(() => {
    const dateStr = moment(selectedDate).format('YYYY-MM-DD');
    const newlySelectedWorkers = selectedWorkers.filter(
      sw => !prevSelectedWorkersRef.current.some((psw: Employee) => psw.id === sw.id)
    );

    const workerIdsToFetch = newlySelectedWorkers
      .map(w => w.id)
      .filter(id => !assignments.some((assign: AssignmentRecord) => assign.worker_id === id && assign.assigned_date === dateStr));

    if (workerIdsToFetch.length > 0) {
      loadAssignmentsForDate(dateStr, workerIdsToFetch);
    }
    
    prevSelectedWorkersRef.current = selectedWorkers;
  }, [selectedWorkers, assignments, selectedDate, loadAssignmentsForDate]);

  // NEW: Effect to load hourly rates for workers
  useEffect(() => {
    const loadHourlyRates = async () => {
      const workerIds = employees
        .filter(e => e.role === 'worker' && e.status === 'active')
        .map(e => e.id);
      
      if (workerIds.length > 0) {
        const rates = await batchCheckHourlyRates(workerIds);
        setWorkerHourlyRates(rates);
      }
    };
    
    loadHourlyRates();
  }, [employees]);
  
  // renderWorkerItem (from old project-assignment.tsx, uses Image)
  const renderWorkerItem = ({ item }: { item: Employee }) => {
    const isSelected = selectedWorkers.some(e => e.id === item.id);
    const hasHourlyRate = workerHourlyRates.get(item.id) ?? false;

    return (
      <Pressable
        onPress={() => handleWorkerPress(item)} 
        disabled={!hasHourlyRate}
        style={(state: any) => [
          styles.workerItem,
          state.hovered && hasHourlyRate && !isSelected && styles.workerItemHovered,
          isSelected && styles.selectedWorkerItem,
          !hasHourlyRate && styles.disabledWorkerItem
        ]}
      >
          <Ionicons
            name={isSelected ? "checkbox" : "square-outline"}
            size={20}
            color={!hasHourlyRate ? theme.colors.disabledText : isSelected ? theme.colors.primary : theme.colors.bodyText}
            style={styles.workerIcon}
          />
          <UserAvatar 
            avatarUrl={item.avatar_url} 
            size={40} 
            style={!hasHourlyRate ? [styles.avatar, styles.disabledAvatar] : styles.avatar} 
          />
          <View style={styles.workerInfo}>
            <Text 
              style={[
                styles.itemName, 
                isSelected && styles.selectedWorkerText,
                !hasHourlyRate && styles.disabledText
              ]} 
              fontType="medium"
            >
              {item.full_name}
            </Text>
            {item.employee_number && (
              <Text style={styles.itemSubtext} fontType="regular">#{item.employee_number}</Text>
            )}
            {!hasHourlyRate && (
              <Text style={styles.warningText} fontType="regular">
                {t('manager.assignments.noCurrentRate')}
              </Text>
            )}
          </View>
          {!hasHourlyRate && (
            <Ionicons 
              name="warning" 
              size={20} 
              color={theme.colors.danger} 
              style={styles.warningIcon}
            />
          )}
          {isSelected && hasHourlyRate && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
      </Pressable>
    );
  };

  // onDragEnd logic from current worker-assignments.tsx (using AssignmentsContext)
  const onDragEnd = useCallback(async (result: DropResult) => {
    const { source, destination, draggableId } = result;

    if (!destination) {
      // Show toast only if dragging from sidebar and dropped outside
      if (source.droppableId === 'project-list' || source.droppableId === 'location-list') {
        Toast.show({ 
          type: 'info', 
          text1: t('manager.assignments.assignmentNotAddedTitle'), 
          text2: t('manager.assignments.assignmentNotAddedMessage')
        });
      }
      return;
    }

    const assignedDateStr = moment(selectedDate).format('YYYY-MM-DD');
    
    // Improved parsing for draggableId:
    // Formats: "project-UUID" or "common_location-UUID"
    let draggedItemType: 'project' | 'common_location';
    let draggedItemRefId: string;

    if (draggableId.startsWith('project-')) {
      draggedItemType = 'project';
      draggedItemRefId = draggableId.replace('project-', '');
    } else if (draggableId.startsWith('common_location-')) {
      draggedItemType = 'common_location';
      draggedItemRefId = draggableId.replace('common_location-', '');
    } else {
      // Fallback for existing items already in a worker column
      // These draggableIds are just the assignment UUID
      draggedItemType = 'project'; // Default, though reordering uses assignment ID
      draggedItemRefId = draggableId;
    }

    const getWorkerAssignments = (workerId: string) => {
      return [...(processedAssignments[workerId] || [])].sort((a, b) => a.sort_key.localeCompare(b.sort_key));
    };

    const calculateNewSortKey = (destIndex: number, currentAssignments: (ProcessedAssignmentStep | AssignmentRecord)[]) => {
        const prevAssignment = destIndex > 0 ? currentAssignments[destIndex - 1] : null;
        const nextAssignment = destIndex < currentAssignments.length ? currentAssignments[destIndex] : null;
        return generateKeyBetween(prevAssignment?.sort_key || null, nextAssignment?.sort_key || null);
    };

    // --- Dragging from a sidebar to a worker column (ADD NEW ASSIGNMENT) ---
    if ((source.droppableId === 'project-list' || source.droppableId === 'location-list') && destination.droppableId.startsWith('worker-')) {
      const workerId = destination.droppableId.replace('worker-', '');
      const currentWorkerAssignments = getWorkerAssignments(workerId);
      
      if (currentWorkerAssignments.some((assign: ProcessedAssignmentStep) => assign.ref_id === draggedItemRefId)) { 
        Toast.show({ 
          type: 'info', 
          text1: t('manager.assignments.assignmentExistsTitle'), 
          text2: t('manager.assignments.assignmentExistsMessage')
        });
        return;
      }

      const newSortKey = calculateNewSortKey(destination.index, currentWorkerAssignments);

      try {
        await insertAssignmentStep({
          worker_id: workerId,
          assigned_date: assignedDateStr,
          sort_key: newSortKey,
          ref_id: draggedItemRefId,
          ref_type: draggedItemType as 'project' | 'common_location',
          start_time: null,
        });
        Toast.show({ type: 'success', text1: t('manager.assignments.assignmentAddedTitle') });
      } catch (err: any) {
        Toast.show({ 
          type: 'error', 
          text1: t('manager.assignments.failedToAddTitle'), 
          text2: err.message || t('manager.assignments.failedToAddMessage')
        });
        console.error("Error adding assignment:", err);
      }
      return;
    }

    // --- Reordering within the same worker column (UPDATE SORT_KEY) ---
    if (source.droppableId === destination.droppableId && source.droppableId.startsWith('worker-')) {
      const workerId = source.droppableId.replace('worker-', '');
      const currentWorkerAssignments = getWorkerAssignments(workerId);
      
      const movedAssignment = currentWorkerAssignments.find((assign: ProcessedAssignmentStep) => assign.id === draggableId);
      if (!movedAssignment) return;

      const tempSequence = Array.from(currentWorkerAssignments);
      tempSequence.splice(source.index, 1); // Remove from source

      // Calculate the key for the GAP at the destination index BEFORE inserting the item back
      const newSortKey = calculateNewSortKey(destination.index, tempSequence as (ProcessedAssignmentStep | AssignmentRecord)[]);

      // Update local sequence for any potential UI sync needs
      tempSequence.splice(destination.index, 0, movedAssignment);

      try {
        await updateAssignmentSortKey(movedAssignment.id, newSortKey);
        Toast.show({ type: 'success', text1: t('manager.assignments.assignmentReorderedTitle') });
      } catch (err: any) {
        Toast.show({ type: 'error', text1: t('manager.assignments.failedToReorderTitle'), text2: err.message || t('manager.assignments.failedToReorderMessage') });
        console.error("Error reordering assignment:", err);
      }
      return;
    }

    // --- Moving from one worker to another (UPDATE WORKER_ID & SORT_KEY) ---
    if (source.droppableId.startsWith('worker-') && destination.droppableId.startsWith('worker-')) {
      const sourceWorkerId = source.droppableId.replace('worker-', '');
      const destWorkerId = destination.droppableId.replace('worker-', '');
      
      const sourceWorkerAssignments = getWorkerAssignments(sourceWorkerId);
      const destWorkerAssignments = getWorkerAssignments(destWorkerId);

      const movedAssignment = sourceWorkerAssignments.find((assign: ProcessedAssignmentStep) => assign.id === draggableId);
      if (!movedAssignment) return;

      if (destWorkerAssignments.some((assign: ProcessedAssignmentStep) => assign.ref_id === movedAssignment.ref_id)) {
        Toast.show({ type: 'info', text1: t('manager.assignments.assignmentExistsTitle'), text2: t('manager.assignments.assignmentExistsMessage') });
        return;
      }

      const newSortKey = calculateNewSortKey(destination.index, destWorkerAssignments);

      try {
        await moveAssignmentBetweenWorkers(movedAssignment.id, destWorkerId, newSortKey);
        Toast.show({ type: 'success', text1: t('manager.assignments.assignmentMovedTitle') });
      } catch (err: any) {
        Toast.show({ type: 'error', text1: t('manager.assignments.failedToMoveTitle'), text2: err.message || t('manager.assignments.failedToMoveMessage') });
        console.error("Error moving assignment:", err);
      }
      return;
    }
  }, [selectedDate, processedAssignments, insertAssignmentStep, updateAssignmentSortKey, moveAssignmentBetweenWorkers]);

  const handleDeleteAssignment = useCallback(async (workerId: string, stepId: string) => {
    try {
      await deleteAssignmentStep(stepId);
      Toast.show({ type: 'success', text1: t('manager.assignments.assignmentDeletedTitle') });
    } catch (err: any) {
      Toast.show({ type: 'error', text1: t('manager.assignments.failedToDeleteTitle'), text2: err.message || t('manager.assignments.failedToDeleteMessage') });
      console.error("Error deleting assignment:", err);
    }
  }, [deleteAssignmentStep]);
  
  const handleEditAssignmentTime = useCallback(async (workerId: string, stepId: string, startTime: string | null) => {
    setEditingStep({ workerId, stepId, startTime });
    setIsSetTimeModalVisible(true);
  }, []);

  const handleSaveEditedAssignmentTime = useCallback(async (newStartTime: string | null) => {
      if (!editingStep) return;
      const { stepId } = editingStep;
      try {
        await updateAssignmentStartTime(stepId, newStartTime);
        Toast.show({ type: 'success', text1: t('manager.assignments.timeUpdatedTitle') });
      } catch (err: any) {
        Toast.show({ type: 'error', text1: t('manager.assignments.failedToUpdateTimeTitle'), text2: err.message || t('manager.assignments.failedToUpdateTimeMessage') });
        console.error("Error updating assignment time:", err);
      } finally {
        setIsSetTimeModalVisible(false);
        setEditingStep(null);
      }
  }, [editingStep, updateAssignmentStartTime]);

  const isPastDate = moment(selectedDate).isBefore(moment(), 'day');

  return (
    <SafeAreaProvider>
      <DragDropContext onDragEnd={onDragEnd}>
        <View style={{ flex: 1, backgroundColor: theme.colors.pageBackground }}>
          <SubNavBar items={[
            { label: t('manager.navigation.employees'), href: '/(manager)/employees' },
            { label: t('manager.navigation.assignments'), href: '/(manager)/worker-assignments' },
            { label: t('manager.navigation.corrections'), href: '/(manager)/corrections' },
            { label: t('manager.navigation.timeOff'), href: '/(manager)/time-off' },
          ]} />
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} fontType="bold">{t('manager.assignments.title')}</Text>
            <Text style={styles.pageSubtitle}>{t('manager.assignments.subtitle')}</Text>
          </View>
          <View style={styles.container}>
          <View style={styles.topControls}>
            <View style={styles.dateNavigation}>
              <TouchableOpacity style={styles.dateNavButton} onPress={() => setSelectedDate(moment(selectedDate).subtract(1, 'day').toDate())}>
                <Ionicons name="chevron-back" size={24} color={theme.colors.primary} />
              </TouchableOpacity>
              <View style={styles.datePickerContainer}>
                <CrossPlatformDatePicker date={selectedDate} onDateChange={setSelectedDate} />
              </View>
              <TouchableOpacity style={styles.dateNavButton} onPress={() => setSelectedDate(moment(selectedDate).add(1, 'day').toDate())}>
                <Ionicons name="chevron-forward" size={24} color={theme.colors.primary} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.mainLayout}>
            {/* Left Panel: Worker List */}
            <View style={styles.leftPanel}>
              <Text style={styles.panelTitle} fontType="medium">{t('manager.assignments.workers')}</Text>
              <TextInput
                style={styles.searchInput}
                placeholder={t('manager.assignments.searchWorkers')}
                value={searchTerm}
                onChangeText={setSearchTerm}
              />
              <FlatList
                data={filteredWorkers}
                renderItem={renderWorkerItem}
                keyExtractor={item => item.id}
                contentContainerStyle={styles.workerListContent}
              />
            </View>

            {/* Center Panel: Schedule Grid */}
            <View style={styles.centerPanel}>
              {selectedWorkers.length === 0 ? (
                <View style={styles.noWorkerSelectedContainer}>
                  <Text style={styles.noWorkerSelectedText} fontType="regular">{t('manager.assignments.selectWorker')}</Text>
                </View>
              ) : (
                <ScheduleGrid
                  employees={selectedWorkers}
                  assignments={processedAssignments}
                  selectedEmployees={selectedWorkers}
                  onDeleteAssignment={handleDeleteAssignment}
                  onEditAssignmentTime={handleEditAssignmentTime}
                  onAddAssignment={handleAddAssignment}
                  isPastDate={isPastDate}
                />
              )}
            </View>

            {/* Right Panel: Project and Location List */}
            <View style={styles.rightPanel}>
                <View style={styles.tabContainer}>
                    <TouchableOpacity
                        style={[styles.tabButton, activeTab === 'projects' && styles.activeTabButton]}
                        onPress={() => setActiveTab('projects')}
                    >
                        <Text style={[styles.tabButtonText, activeTab === 'projects' && styles.activeTabButtonText]} fontType="bold">Projects</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.tabButton, activeTab === 'locations' && styles.activeTabButton]}
                        onPress={() => setActiveTab('locations')}
                    >
                        <Text style={[styles.tabButtonText, activeTab === 'locations' && styles.activeTabButtonText]} fontType="bold">Locations</Text>
                    </TouchableOpacity>
                </View>

                {activeTab === 'projects' && (
                    <View style={styles.tabContent}>
                        <TextInput
                            style={styles.searchInput}
                            placeholder={t('manager.assignments.searchProjects')}
                            value={searchTermProject}
                            onChangeText={setSearchTermProject}
                        />
                        <Droppable droppableId="project-list" type="TASK">
                        {(provided) => (
                            <CrossPlatformScrollContainer
                                ref={provided.innerRef}
                                {...provided.droppableProps}
                                style={{flex: 1}}
                            >
                            {filteredProjects.map((project, index) => (
                              <DraggableProjectItem
                                  key={project.id}
                                  item={project}
                                  index={index}
                                  isSelected={false}
                                  onPress={() => {}}
                              />
                            ))}
                            {projectsLoading && filteredProjects.length === 0 && <ListSkeleton />}
                            {provided.placeholder}
                            </CrossPlatformScrollContainer>
                        )}
                        </Droppable>
                    </View>
                )}
                
                {activeTab === 'locations' && (
                    <View style={styles.tabContent}>
                        <TextInput
                            style={styles.searchInput}
                            placeholder={t('manager.assignments.searchLocations')}
                            value={searchTermLocation}
                            onChangeText={setSearchTermLocation}
                        />
                        <Droppable droppableId="location-list" type="TASK">
                        {(provided) => (
                            <CrossPlatformScrollContainer
                                ref={provided.innerRef}
                                {...provided.droppableProps}
                                style={{flex: 1}}
                            >
                            {filteredLocations.map((item: CommonLocation, index: number) => (
                            <DraggableLocationItem
                              key={item.id}
                              item={item}
                              index={index}
                            />
                            ))}
                            {assignmentsLoading && filteredLocations.length === 0 && <ListSkeleton />}
                            {provided.placeholder}
                            </CrossPlatformScrollContainer>
                        )}
                        </Droppable>
                    </View>
                )}
            </View>
          </View>
        </View>

        <SetAssignmentTimeModal
            isVisible={isSetTimeModalVisible}
            onClose={() => {
              setIsSetTimeModalVisible(false);
              setEditingStep(null);
            }}
            onSave={handleSaveEditedAssignmentTime}
            initialTime={editingStep?.startTime ?? null}
        />

        <AddAssignmentModal
          isVisible={isAddModalVisible}
          onClose={() => setIsAddModalVisible(false)}
          workerId={addingToWorkerId}
          assignedDate={moment(selectedDate).format('YYYY-MM-DD')}
        />
        </View>{/* end outer wrapper */}
      </DragDropContext>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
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
  title: {
    fontSize: 24,
    fontWeight: '600',
    marginBottom: theme.spacing(2),
    textAlign: 'center',
    color: theme.colors.headingText,
  },
  topControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
    padding: theme.spacing(1),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  modeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modeToggleLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: theme.colors.bodyText,
    marginHorizontal: theme.spacing(1.5),
  },
  dateNavigation: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  datePickerContainer: {
    marginHorizontal: theme.spacing(1.5),
    position: 'relative',
    zIndex: 100, // Ensure date picker is on top
  },
  dateNavButton: {
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.lg,
  },
  mainLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: theme.spacing(2),
  },
  leftPanel: {
    width: 280,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
    padding: theme.spacing(2),
  },
  centerPanel: {
    flex: 1,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  rightPanel: {
    width: 280,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
    padding: theme.spacing(2),
  },
  panelTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  searchInput: {
    height: theme.spacing(5),
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    color: theme.colors.headingText,
  },
  workerListContent: {
    paddingBottom: theme.spacing(2),
  },
  projectListContent: { // From old file (project-assignment.tsx)
    paddingBottom: theme.spacing(2),
  },
  workerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    marginBottom: theme.spacing(0.5),
    backgroundColor: 'transparent',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  workerItemHovered: {
    backgroundColor: theme.colors.pageBackground,
  },
  selectedWorkerItem: {
    backgroundColor: theme.colors.primaryMuted,
  },
  workerIcon: {
    marginRight: theme.spacing(1.5),
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: theme.spacing(1.5),
  },
  workerInfo: {
    flex: 1,
  },
  disabledWorkerItem: {
    opacity: 0.5,
    ...Platform.select({ web: { cursor: 'default' } as any }),
  },
  disabledAvatar: {
    opacity: 0.6,
  },
  disabledText: {
    color: theme.colors.bodyText,
  },
  warningText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.danger,
    marginTop: theme.spacing(0.25),
  },
  warningIcon: {
    marginLeft: theme.spacing(1),
  },
  itemName: {
    color: theme.colors.headingText,
  },
  itemSubtext: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  selectedWorkerText: {
    color: theme.colors.primary,
  },
  itemSubtitle: {
    fontSize: 11,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    marginRight: theme.spacing(2),
    textAlign: 'center',
    lineHeight: 40,
  },
  noWorkerSelectedContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noWorkerSelectedText: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.bodyText,
    textAlign: 'center',
  },
  tabContainer: {
    flexDirection: 'row',
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    height: theme.spacing(6), // Fixed height for tabs
  },
  tabButton: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderColor: 'transparent',
  },
  activeTabButton: {
    borderBottomColor: theme.colors.primary,
  },
  tabButtonText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  activeTabButtonText: {
    color: theme.colors.primary,
  },
  tabContent: {
    flex: 1,
  },
  addAssignmentButton: { // From old file (project-assignment.tsx)
    backgroundColor: theme.colors.primary,
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    alignItems: 'center',
    marginTop: theme.spacing(2),
  },
  addAssignmentButtonText: { // From old file (project-assignment.tsx)
    color: 'white',
    // fontWeight: 'bold', // This will be handled by fontType
  },
  dragOverlay: { // From old file (project-assignment.tsx)
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    opacity: 0.9,
    ...theme.shadow.soft,
  },
  dragOverlayText: { // From old file (project-assignment.tsx)
    color: '#fff',
    textAlign: 'center',
  },
  assignmentDragOverlay: { // From old file (project-assignment.tsx)
    position: 'absolute',
    borderRadius: theme.radius.md,
    padding: theme.spacing(0.5),
    justifyContent: 'center',
    alignItems: 'center',
    width: '90%',
    left: '5%',
  },
});

