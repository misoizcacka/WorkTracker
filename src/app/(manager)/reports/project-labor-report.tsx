import React, { useState, useEffect, useMemo, useContext, useCallback } from 'react';
import { View, ScrollView, Pressable, ActivityIndicator, StyleSheet, Platform, FlatList } from 'react-native';
import { TextInput } from '../../../components/Input';
import { Text } from '../../../components/Themed';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { SkeletonBlock, SkeletonGroup } from '../../../components/Skeleton';
import { useProjects } from '../../../context/ProjectsContext';
import { supabase } from '../../../utils/supabase';
import { Project } from '~/types';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../../theme';
import { EmployeesContext, EmployeesContextType } from '../../../context/EmployeesContext';
import { useSession } from '~/context/AuthContext';
import { getCurrencySymbol } from '../../../utils/currency';
import { useTranslation } from 'react-i18next';

interface ReportRow {
  worker_id: string;
  worker_name: string;
  hours_on_project: number;
  total_labor_cost: number | null; // null if worker has no rate set for the period
}

const ProjectLaborReport = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { loadProjectsPage } = useProjects();
  const { employees } = useContext(EmployeesContext) as EmployeesContextType;
  const { userCompanyCountry, userRole } = useSession();
  // Labor cost uses hourly rates, which only owners may see (the database blanks them for managers).
  const showPay = userRole === 'owner';
  const currency = getCurrencySymbol(userCompanyCountry);
  const visibleWorkerIds = useMemo(() => new Set(employees.filter(employee => employee.role === 'worker').map(employee => employee.id)), [employees]);
  
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [reportData, setReportData] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Infinite scroll state
  const [projects, setProjects] = useState<Project[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Load projects with search + pagination
  const loadMore = useCallback(async (resetList: boolean = false) => {
    if (loadingProjects || (!hasMore && !resetList)) return;
    
    setLoadingProjects(true);
    const currentPage = resetList ? 0 : page;
    
    const { data, hasMore: more, error } = await loadProjectsPage(currentPage, 20, searchTerm);
    
    if (error) {
      console.error('Failed to load projects:', error);
      setLoadingProjects(false);
      return;
    }
    
    if (resetList) {
      setProjects(data);
      setPage(1);
    } else {
      // Deduplicate: only add projects that aren't already in the list
      setProjects(prev => {
        const existingIds = new Set(prev.map(p => p.id));
        const newProjects = data.filter(p => !existingIds.has(p.id));
        return [...prev, ...newProjects];
      });
      setPage(currentPage + 1);
    }
    
    setHasMore(more);
    setLoadingProjects(false);
  }, [loadProjectsPage, page, hasMore, searchTerm, loadingProjects]);

  // Reset pagination when search term changes
  useEffect(() => {
    setProjects([]);
    setPage(0);
    setHasMore(true);
    loadMore(true);
  }, [searchTerm]);

  // Initial load
  useEffect(() => {
    loadMore(true);
  }, []);

  useEffect(() => {
    if (!selectedProject) {
      setReportData([]);
      return;
    }

    const fetchReportData = async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('get_project_costing_report', {
        project_id_param: selectedProject.id,
      });

      if (error) {
        console.error('Error fetching job costing report:', error);
        setReportData([]);
      } else {
        setReportData((data || []).filter((row: ReportRow) => visibleWorkerIds.has(row.worker_id)));
      }
      setLoading(false);
    };

    fetchReportData();
  }, [selectedProject, visibleWorkerIds]);

  const totalProjectHours = reportData.reduce((sum: number, row: ReportRow) => sum + row.hours_on_project, 0);
  const totalProjectCost = reportData.reduce((sum: number, row: ReportRow) => sum + (row.total_labor_cost || 0), 0);
  const hasAnyCost = reportData.some(row => row.total_labor_cost !== null && row.total_labor_cost > 0);

  const renderProjectItem = ({ item }: { item: Project }) => {
    const isSelected = selectedProject?.id === item.id;
    return (
      <Pressable
        onPress={() => setSelectedProject(item)}
        style={(state: any) => [styles.projectItem, state.hovered && !isSelected && styles.projectItemHovered, isSelected && styles.selectedProjectItem]}
      >
        <View style={[styles.projectDot, { backgroundColor: item.color || theme.colors.primary }]} />
        <View style={styles.projectInfo}>
          <Text style={[styles.projectName, isSelected && styles.selectedProjectText]} fontType="medium" numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.projectSubtext} fontType="regular" numberOfLines={1}>
            {item.address || t('manager.reports.noAddress')}
          </Text>
        </View>
        {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
      </Pressable>
    );
  };

  return (
    <AnimatedScreen>
      <View style={styles.pageHeader}>
        <Pressable onPress={() => router.push('/reports')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
          <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
          <Text style={styles.backLinkText} fontType="medium">{t('manager.reports.title')}</Text>
        </Pressable>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.projectLaborPageTitle')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.reports.projectLaborPageSubtitle')}</Text>
      </View>

      {/* Two cards on the gray page, like corrections: pick a project left, see its labor right. */}
      <View style={styles.mainLayout}>
        <View style={[styles.panel, styles.leftPanel]}>
          <Text style={styles.panelTitle} fontType="medium">{t('manager.reports.projects')}</Text>
          <View style={styles.searchContainer}>
            <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('manager.reports.searchProjects')}
              value={searchTerm}
              onChangeText={setSearchTerm}
              placeholderTextColor={theme.colors.disabledText}
            />
          </View>

          {loadingProjects && page === 0 ? (
            <SkeletonGroup>
              {[0, 1, 2, 3, 4].map(i => (
                <View key={i} style={styles.projectItem}>
                  <View style={styles.projectInfo}>
                    <SkeletonBlock width="70%" height={12} />
                    <SkeletonBlock width="50%" height={10} style={{ marginTop: 6 }} />
                  </View>
                </View>
              ))}
            </SkeletonGroup>
          ) : (
            <FlatList
              data={projects}
              renderItem={renderProjectItem}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.projectListContent}
              showsVerticalScrollIndicator={false}
              onEndReached={() => loadMore(false)}
              onEndReachedThreshold={0.5}
              ListFooterComponent={
                loadingProjects && page > 0 ? (
                  <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 16 }} />
                ) : null
              }
              ListEmptyComponent={
                !loadingProjects ? (
                  <Text style={styles.listEmptyText} fontType="regular">
                    {searchTerm ? t('manager.reports.noProjectsFound') : t('manager.reports.noProjects')}
                  </Text>
                ) : null
              }
            />
          )}
        </View>

        <View style={[styles.panel, styles.rightPanel]}>
          {selectedProject ? (
            <ScrollView contentContainerStyle={styles.detailsContent} showsVerticalScrollIndicator={false}>
              <View style={styles.detailsHeader}>
                <View style={styles.projectHeaderInfo}>
                  <View style={styles.projectTitleRow}>
                    <View style={[styles.projectDotLarge, { backgroundColor: selectedProject.color || theme.colors.primary }]} />
                    <Text style={styles.projectTitle} fontType="bold" numberOfLines={1}>{selectedProject.name}</Text>
                  </View>
                  {selectedProject.address ? (
                    <Text style={styles.projectAddress} fontType="regular" numberOfLines={1}>{selectedProject.address}</Text>
                  ) : null}
                </View>
                <View style={styles.statsRow}>
                  <View style={styles.statItem}>
                    <Text style={styles.statValue} fontType="bold">{loading ? '—' : `${totalProjectHours.toFixed(2)}h`}</Text>
                    <Text style={styles.statLabel}>{t('manager.reports.totalHours')}</Text>
                  </View>
                  {showPay && (
                    <View style={styles.statItem}>
                      <Text style={styles.statValue} fontType="bold">
                        {loading ? '—' : hasAnyCost ? `${currency}${totalProjectCost.toFixed(2)}` : '—'}
                      </Text>
                      <Text style={styles.statLabel}>{t('manager.reports.laborCost')}</Text>
                    </View>
                  )}
                </View>
              </View>
              {showPay && !loading && reportData.length > 0 && !hasAnyCost && (
                <Text style={styles.statHint}>{t('manager.reports.noRatesSet')}</Text>
              )}

              <View style={styles.tableHeader}>
                <Text style={[styles.tableHeaderText, styles.colWorker]} fontType="bold">{t('manager.reports.workerName')}</Text>
                <Text style={[styles.tableHeaderText, styles.colHours]} fontType="bold">{t('manager.reports.hoursLogged')}</Text>
                {showPay && <Text style={[styles.tableHeaderText, styles.colCost]} fontType="bold">{t('manager.reports.laborCost')}</Text>}
              </View>

              {loading ? (
                <SkeletonGroup>
                  {[0, 1, 2, 3].map(i => (
                    <View key={i} style={styles.tableRow}>
                      <View style={styles.colWorker}><SkeletonBlock width={160} height={12} /></View>
                      <View style={styles.colHours}><SkeletonBlock width={50} height={12} /></View>
                      {showPay && <View style={styles.colCost}><SkeletonBlock width={60} height={12} /></View>}
                    </View>
                  ))}
                </SkeletonGroup>
              ) : reportData.length === 0 ? (
                <Text style={styles.noDataText} fontType="regular">{t('manager.reports.noLaborData')}</Text>
              ) : (
                reportData.map((row) => (
                  <View key={row.worker_id} style={styles.tableRow}>
                    <Text style={[styles.tableCellText, styles.cellStrong, styles.colWorker]} fontType="medium" numberOfLines={1}>{row.worker_name}</Text>
                    <Text style={[styles.tableCellText, styles.cellStrong, styles.colHours]} fontType="bold">{row.hours_on_project.toFixed(2)}</Text>
                    {showPay && (
                      <Text
                        style={[styles.tableCellText, styles.colCost, row.total_labor_cost !== null ? styles.cellStrong : styles.cellEmpty]}
                        fontType={row.total_labor_cost !== null ? 'medium' : 'regular'}
                      >
                        {row.total_labor_cost !== null ? `${currency}${row.total_labor_cost.toFixed(2)}` : t('manager.reports.noRate')}
                      </Text>
                    )}
                  </View>
                ))
              )}
            </ScrollView>
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="briefcase-outline" size={32} color={theme.colors.disabledText} />
              <Text style={styles.emptyStateText} fontType="regular">{t('manager.reports.selectProject')}</Text>
            </View>
          )}
        </View>
      </View>
    </AnimatedScreen>
  );
};

// Concentric corners: panels are radius.lg with spacing(2) padding, so inner elements get 24 - 16 = 8.
const PANEL_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

const styles = StyleSheet.create({
  pageHeader: {
    paddingTop: theme.spacing(3),
    paddingBottom: theme.spacing(3),
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  backLinkHovered: { opacity: 0.7 },
  backLinkText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
  pageSubtitle: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
  mainLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: theme.spacing(2),
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  panel: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  leftPanel: { width: 280, padding: theme.spacing(2) },
  rightPanel: { flex: 1 },
  panelTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(2) },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    height: 40,
    paddingHorizontal: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: PANEL_INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  // Borderless, so the Input component leaves its size alone and the box above draws the shape.
  searchInput: {
    flex: 1,
    height: '100%',
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.sm,
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  projectListContent: { paddingBottom: theme.spacing(2) },
  listEmptyText: { padding: theme.spacing(2), textAlign: 'center', color: theme.colors.disabledText, fontSize: theme.fontSizes.sm },
  // Lists you pick from: plain rows, gray on hover, primaryMuted when selected.
  projectItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.25),
    borderRadius: PANEL_INNER_RADIUS,
    marginBottom: theme.spacing(0.5),
    backgroundColor: 'transparent',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  projectItemHovered: { backgroundColor: theme.colors.pageBackground },
  selectedProjectItem: { backgroundColor: theme.colors.primaryMuted },
  projectDot: { width: 10, height: 10, borderRadius: 5, marginRight: theme.spacing(1.25) },
  projectInfo: { flex: 1, minWidth: 0 },
  projectName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  selectedProjectText: { color: theme.colors.primary },
  projectSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
  detailsContent: { padding: theme.spacing(2) },
  detailsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  projectHeaderInfo: { flex: 1, minWidth: 200 },
  projectTitleRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  projectDotLarge: { width: 12, height: 12, borderRadius: 6 },
  projectTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, flexShrink: 1 },
  projectAddress: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, marginTop: 4 },
  // Same totals as in the corrections header: value on top, label below.
  statsRow: { flexDirection: 'row', gap: theme.spacing(3) },
  statItem: { alignItems: 'flex-end' },
  statValue: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
  statLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
  statHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, textAlign: 'right', marginBottom: theme.spacing(1) },
  tableHeader: {
    flexDirection: 'row',
    paddingVertical: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  tableHeaderText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: theme.spacing(1),
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    paddingVertical: theme.spacing(1.75),
  },
  tableCellText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  cellStrong: { color: theme.colors.headingText },
  cellEmpty: { color: theme.colors.disabledText },
  colWorker: { flex: 3, paddingHorizontal: theme.spacing(1) },
  colHours: { flex: 1, paddingHorizontal: theme.spacing(1), textAlign: 'right', alignItems: 'flex-end' },
  colCost: { flex: 1.5, paddingHorizontal: theme.spacing(1), textAlign: 'right', alignItems: 'flex-end' },
  noDataText: { textAlign: 'center', paddingVertical: theme.spacing(6), fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: theme.spacing(4),
  },
  emptyStateText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center', maxWidth: 300 },
});

export default ProjectLaborReport;
