import React, { useState, useContext, useMemo, useEffect } from "react";
import { View, StyleSheet, useWindowDimensions, Pressable, Platform, ScrollView } from 'react-native';
import moment from "moment";
import { Image } from '../../../components/SecureImage';
import { TextInput } from '../../../components/Input';
import { Text } from "~/components/Themed";
import AnimatedScreen from "~/components/AnimatedScreen";
import SubNavBar from "~/components/SubNavBar";
import { theme } from "~/theme";
import { useRouter } from "expo-router";
import { ProjectsContext, Project, ProjectsContextType } from "~/context/ProjectsContext";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "~/components/Button";
import { AssignmentsContext } from "~/context/AssignmentsContext";
import { CreateProjectModal } from "~/components/CreateProjectModal";
import { RowActionsMenu } from "~/components/RowActionsMenu";
import { SkeletonBlock, SkeletonGroup } from "~/components/Skeleton";
import { useTranslation } from "react-i18next";

type StatusFilter = 'active' | 'closed' | 'all';
type SortBy = 'newest' | 'alphabetical';

/** A row of options where exactly one is chosen (white with an outline, chosen one primaryMuted). */
function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map(option => {
        const isActive = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function ManagerProjects() {
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { t } = useTranslation();
  const { projects, loadInitialProjects, isLoading: projectsLoading } = useContext(ProjectsContext) as ProjectsContextType;
  const { assignments } = useContext(AssignmentsContext)!;

  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('newest');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [isModalVisible, setModalVisible] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [gridWidth, setGridWidth] = useState(0);

  useEffect(() => {
    loadInitialProjects();
  }, [loadInitialProjects]);

  const getNumColumns = () => {
    if (width < 640) return 1;
    if (width < 1024) return 2;
    if (width < 1440) return 3;
    return 4;
  };

  const numColumns = getNumColumns();
  const itemsPerPage = useMemo(() => {
    if (numColumns >= 4) return 20;
    if (numColumns === 3) return 15;
    if (numColumns === 2) return 12;
    return 10;
  }, [numColumns]);

  // Distinct workers assigned to each project.
  const workerCountByProject = useMemo(() => {
    const map = new Map<string, Set<string>>();
    assignments.forEach(a => {
      if (!a.ref_id) return;
      if (!map.has(a.ref_id)) map.set(a.ref_id, new Set());
      map.get(a.ref_id)!.add(a.worker_id);
    });
    return map;
  }, [assignments]);

  const sortedAndFilteredProjects = useMemo(() => {
    let currentProjects = [...projects];

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      currentProjects = currentProjects.filter(project =>
        project.name.toLowerCase().includes(term) || (project.address || '').toLowerCase().includes(term)
      );
    }

    if (statusFilter !== 'all') {
      currentProjects = currentProjects.filter(project =>
        statusFilter === 'closed' ? project.status === 'closed' : project.status !== 'closed'
      );
    }

    if (sortBy === 'newest') {
      currentProjects.sort((a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime());
    } else {
      currentProjects.sort((a, b) => a.name.localeCompare(b.name));
    }

    return currentProjects;
  }, [projects, searchTerm, sortBy, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, sortBy, statusFilter, numColumns]);

  const totalPages = Math.max(1, Math.ceil(sortedAndFilteredProjects.length / itemsPerPage));
  const paginatedProjects = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFilteredProjects.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFilteredProjects, currentPage, itemsPerPage]);

  const projectCardWidth = useMemo(() => {
    if (gridWidth <= 0) return undefined;
    return Math.max(0, (gridWidth - theme.spacing(2) * (numColumns - 1)) / numColumns);
  }, [gridWidth, numColumns]);

  const gridStyle = useMemo(() => (
    Platform.OS === 'web'
      ? {
          display: 'grid' as any,
          gridTemplateColumns: `repeat(${numColumns}, minmax(0, 1fr))`,
          gap: theme.spacing(2),
          alignContent: 'start',
        }
      : null
  ), [numColumns]);

  const cardWidthStyle = Platform.OS !== 'web' && projectCardWidth
    ? { width: projectCardWidth }
    : { width: '100%' as const };

  const handleCreateProject = () => {
    setEditingProject(null);
    setModalVisible(true);
  };

  const handleEditProject = (project: Project) => {
    setEditingProject(project);
    setModalVisible(true);
  };

  const renderProjectCard = (item: Project) => {
    const workerCount = workerCountByProject.get(item.id as string)?.size ?? 0;
    const isClosed = item.status === 'closed';
    const hasPhoto = item.photos && item.photos.length > 0;
    // Initials fallback: first letters of up to 2 words
    const initials = item.name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w: string) => w[0].toUpperCase())
      .join('');

    return (
      <View key={item.id} style={[styles.cardOuter, cardWidthStyle]}>
        <Pressable
          onPress={() => router.push(`/(manager)/projects/${item.id}`)}
          style={(state: any) => [styles.card, state.hovered && styles.cardHovered]}
        >
          <View style={styles.cardBanner}>
            {hasPhoto ? (
              <Image source={{ uri: item.photos[0] }} style={[styles.bannerImage, isClosed && styles.bannerClosed]} resizeMode="cover" />
            ) : (
              <View style={[styles.bannerFallback, { backgroundColor: item.color || theme.colors.primary }, isClosed && styles.bannerClosed]}>
                <Text style={styles.bannerInitials} fontType="bold">{initials}</Text>
              </View>
            )}
            {/* Only the unusual state gets a badge. */}
            {isClosed && (
              <View style={styles.closedPill}>
                <Text style={styles.closedPillText} fontType="medium">{t('manager.projects.statusClosed')}</Text>
              </View>
            )}
          </View>

          <View style={styles.cardBody}>
            <View style={styles.nameRow}>
              <View style={[styles.colorDot, { backgroundColor: item.color || theme.colors.primary }]} />
              <Text style={styles.projectName} fontType="bold" numberOfLines={1}>{item.name}</Text>
              <RowActionsMenu
                accessibilityLabel={t('manager.employees.moreActions')}
                actions={[
                  { key: 'edit', label: t('manager.employees.actionEdit'), icon: 'pencil-outline', onPress: () => handleEditProject(item) },
                ]}
              />
            </View>

            <View style={styles.metaItem}>
              <Ionicons name="location-outline" size={14} color={item.address ? theme.colors.bodyText : theme.colors.disabledText} />
              <Text style={[styles.metaText, !item.address && styles.metaEmpty]} fontType="regular" numberOfLines={1}>
                {item.address || '—'}
              </Text>
            </View>

            <View style={styles.cardFooter}>
              <View style={styles.metaItem}>
                <Ionicons name="people-outline" size={14} color={theme.colors.bodyText} />
                <Text style={styles.metaText} fontType="regular">
                  {workerCount} {workerCount === 1 ? t('manager.projects.worker') : t('manager.projects.workers')}
                </Text>
              </View>
              <Text style={styles.lastModified} fontType="regular">
                {t('manager.projects.updated', { date: moment(item.lastModified).format('D MMM YYYY') })}
              </Text>
            </View>
          </View>
        </Pressable>
      </View>
    );
  };

  const skeletonCards = (
    <SkeletonGroup>
      <View style={[styles.grid, gridStyle as any]}>
        {Array.from({ length: Math.min(itemsPerPage, numColumns * 2) }).map((_, i) => (
          <View key={i} style={[styles.cardOuter, cardWidthStyle]}>
            <View style={styles.card}>
              <SkeletonBlock height={130} radius={0} />
              <View style={styles.cardBody}>
                <SkeletonBlock width="60%" height={14} />
                <SkeletonBlock width="80%" height={12} />
                <View style={styles.cardFooter}>
                  <SkeletonBlock width={70} height={12} />
                  <SkeletonBlock width={90} height={12} />
                </View>
              </View>
            </View>
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );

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
          <Text style={styles.pageTitle} fontType="bold">{t('manager.projects.title')}</Text>
          <Text style={styles.pageSubtitle} fontType="regular">{t('manager.projects.subtitle')}</Text>
        </View>

        {/* Project cards sit directly on the gray page, so the toolbar does too (no card around cards). */}
        <View style={styles.page}>
          <View style={styles.toolbar}>
            <View style={styles.filters}>
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
                <TextInput
                  style={styles.searchInput}
                  placeholder={t('manager.projects.searchPlaceholder') as string}
                  value={searchTerm}
                  onChangeText={setSearchTerm}
                  placeholderTextColor={theme.colors.disabledText}
                />
              </View>
              <Segmented<StatusFilter>
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'active', label: t('manager.projects.filterActive') },
                  { value: 'closed', label: t('manager.projects.filterClosed') },
                  { value: 'all', label: t('manager.projects.filterAllShort') },
                ]}
              />
              <Segmented<SortBy>
                value={sortBy}
                onChange={setSortBy}
                options={[
                  { value: 'newest', label: t('manager.projects.sortNewestShort') },
                  { value: 'alphabetical', label: t('manager.projects.sortNameShort') },
                ]}
              />
            </View>
            <Button
              title={t('manager.projects.createProject') as string}
              onPress={handleCreateProject}
              icon={<Ionicons name="add" size={18} color={theme.colors.pageBackground} />}
            />
          </View>

          <View style={styles.contentArea} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>
            {projectsLoading && projects.length === 0 ? (
              skeletonCards
            ) : sortedAndFilteredProjects.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyStateText} fontType="regular">{t('manager.projects.noProjects')}</Text>
              </View>
            ) : (
              <>
                <ScrollView style={styles.projectsScrollView} contentContainerStyle={styles.projectsScrollContent}>
                  <View style={[styles.grid, gridStyle as any]}>
                    {paginatedProjects.map(renderProjectCard)}
                  </View>
                </ScrollView>

                {totalPages > 1 && (
                  <View style={styles.paginationBar}>
                    <Text style={styles.paginationText} fontType="regular">
                      {t('manager.projects.pageOf', { current: currentPage, total: totalPages })}
                    </Text>
                    <View style={styles.paginationActions}>
                      <Button
                        type="outline"
                        size="sm"
                        title={t('manager.projects.previous') as string}
                        onPress={() => setCurrentPage(page => Math.max(1, page - 1))}
                        disabled={currentPage === 1}
                      />
                      <Button
                        type="outline"
                        size="sm"
                        title={t('manager.projects.next') as string}
                        onPress={() => setCurrentPage(page => Math.min(totalPages, page + 1))}
                        disabled={currentPage === totalPages}
                      />
                    </View>
                  </View>
                )}
              </>
            )}
          </View>
        </View>
        <CreateProjectModal
          visible={isModalVisible}
          onClose={() => {
            setModalVisible(false);
            setEditingProject(null);
          }}
          mode={editingProject ? 'edit' : 'create'}
          project={editingProject}
        />
      </AnimatedScreen>
    </View>
  );
}

const styles = StyleSheet.create({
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
  page: {
    flex: 1,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  filters: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
  },
  // On the gray page, controls are white with the light outline.
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 260,
    height: 36,
    paddingHorizontal: theme.spacing(1.5),
    gap: theme.spacing(1),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.pill,
  },
  // Borderless, so the Input component leaves its size alone and the box above draws the shape.
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  segmented: {
    flexDirection: 'row',
    height: 36,
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.pill,
  },
  segment: {
    paddingHorizontal: theme.spacing(1.5),
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
  contentArea: {
    flex: 1,
    minHeight: 0,
  },
  projectsScrollView: {
    flex: 1,
  },
  projectsScrollContent: {
    paddingBottom: theme.spacing(1),
  },
  grid: {
    width: '100%',
    ...Platform.select({
      native: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: theme.spacing(2),
        alignContent: 'flex-start',
      },
    }),
  },
  // --- Project card ---
  cardOuter: {
    ...Platform.select({ native: { marginBottom: theme.spacing(2) } }),
  },
  card: {
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    ...Platform.select({
      web: { cursor: 'pointer', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' } as any,
    }),
  },
  cardHovered: {
    borderColor: theme.colors.borderColor,
    ...Platform.select({ web: { boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)' } as any }),
  },
  cardBanner: {
    width: '100%',
    height: 130,
    position: 'relative',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerClosed: { opacity: 0.5 },
  bannerInitials: {
    fontSize: 36,
    color: 'rgba(255,255,255,0.9)',
    letterSpacing: 2,
  },
  closedPill: {
    position: 'absolute',
    top: theme.spacing(1.5),
    left: theme.spacing(1.5),
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  closedPillText: { fontSize: theme.fontSizes.xs, color: 'white' },
  cardBody: {
    padding: theme.spacing(2),
    gap: theme.spacing(1),
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginRight: -theme.spacing(1), // let the ⋮ button sit closer to the edge
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  projectName: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    flex: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    paddingTop: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    flexShrink: 1,
  },
  metaEmpty: { color: theme.colors.disabledText },
  lastModified: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
  },
  // --- Empty state ---
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: theme.spacing(6),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  emptyStateText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
  },
  // --- Pagination ---
  paginationBar: {
    marginTop: theme.spacing(2),
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  paginationText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  paginationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
});
