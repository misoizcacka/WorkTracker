import React, { useState, useEffect, useMemo, useContext } from 'react';
import { View, ScrollView, TouchableOpacity, StyleSheet, Platform, FlatList, Pressable } from 'react-native';
import { TextInput } from '../../../components/Input';
import { Text } from '../../../components/Themed';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { SkeletonBlock, SkeletonGroup } from '../../../components/Skeleton';
import { supabase } from '../../../utils/supabase';
import { WorkSession, TimeOffRecord } from '~/types';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../../theme';
import { EmployeesContext, EmployeesContextType } from '../../../context/EmployeesContext';
import { useSession } from '~/context/AuthContext';
import moment from 'moment';
import { getCurrencySymbol } from '../../../utils/currency';
import UserAvatar from '../../../components/UserAvatar';
import { useTranslation } from 'react-i18next';

interface WorkerTimesheetData {
  worker_id: string;
  employee_number: string | null;
  worker_name: string;
  sessions: WorkSession[];
  timeOffRecords: TimeOffRecord[];
  total_work_hours: number;
  total_break_minutes: number;
  total_correction_minutes: number;
  total_time_off_hours: number;
  payable_hours: number;
  effective_hourly_rate: number | null;
  total_pay: number | null;
}

const WorkerTimesheetReport = () => {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { t } = useTranslation();
  const { employees } = useContext(EmployeesContext) as EmployeesContextType;
  const { userCompanyCountry, userRole } = useSession();
  // Pay is owner-only (the database also hides rates from managers).
  const showPay = userRole === 'owner';
  const currency = getCurrencySymbol(userCompanyCountry);

  const workers = useMemo(
    () => employees.filter(emp => emp.role === 'worker' && emp.status === 'active'),
    [employees]
  );

  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(
    typeof params.workerId === 'string' ? params.workerId : null
  );
  
  // Parse month from URL params (format: YYYY-MM)
  const initialMonth = useMemo(() => {
    if (typeof params.month === 'string') {
      const parsed = moment(params.month, 'YYYY-MM');
      if (parsed.isValid()) {
        return { month: parsed.month() + 1, year: parsed.year() };
      }
    }
    return { month: moment().month() + 1, year: moment().year() };
  }, [params.month]);
  
  const [selectedMonth, setSelectedMonth] = useState(initialMonth.month);
  const [selectedYear, setSelectedYear] = useState(initialMonth.year);
  const [allSessions, setAllSessions] = useState<WorkSession[]>([]);
  const [allTimeOffRecords, setAllTimeOffRecords] = useState<TimeOffRecord[]>([]);
  const [hourlyRate, setHourlyRate] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredWorkers = useMemo(() => {
    return workers.filter(worker =>
      worker.full_name.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [workers, searchTerm]);

  const selectedWorker = useMemo(
    () => workers.find(w => w.id === selectedWorkerId),
    [workers, selectedWorkerId]
  );

  // Fetch all sessions and hourly rate for the selected worker
  useEffect(() => {
    if (!selectedWorkerId) {
      setAllSessions([]);
      setAllTimeOffRecords([]);
      setHourlyRate(null);
      return;
    }

    const fetchData = async () => {
      setLoading(true);
      try {
        // Fetch sessions for the entire year
        const startOfYear = moment().year(selectedYear).startOf('year').toISOString();
        const endOfYear = moment().year(selectedYear).endOf('year').toISOString();

        const sessionsPromise = supabase
          .from('work_sessions')
          .select('*')
          .eq('worker_id', selectedWorkerId)
          .gte('start_time', startOfYear)
          .lte('start_time', endOfYear)
          .order('start_time', { ascending: true });

        // Fetch time off records for the entire year
        const startOfYearDate = moment().year(selectedYear).startOf('year').format('YYYY-MM-DD');
        const endOfYearDate = moment().year(selectedYear).endOf('year').format('YYYY-MM-DD');

        const timeOffPromise = supabase
          .from('time_off_records')
          .select('*')
          .eq('worker_id', selectedWorkerId)
          .gte('date', startOfYearDate)
          .lte('date', endOfYearDate)
          .order('date', { ascending: true });

        // Fetch the effective hourly rate for the selected month
        const monthStart = moment().year(selectedYear).month(selectedMonth - 1).startOf('month').toISOString();
        const ratePromise = supabase
          .from('employee_hourly_rates')
          .select('hourly_rate')
          .eq('employee_id', selectedWorkerId)
          .lte('effective_from', monthStart)
          .order('effective_from', { ascending: false })
          .limit(1)
          .maybeSingle();

        const [sessionsResult, timeOffResult, rateResult] = await Promise.all([sessionsPromise, timeOffPromise, ratePromise]);

        if (sessionsResult.error) throw sessionsResult.error;
        setAllSessions(sessionsResult.data || []);

        if (timeOffResult.error) throw timeOffResult.error;
        // Filter only paid time off types
        const paidTimeOff = (timeOffResult.data || []).filter(
          record => record.time_off_type !== 'unpaid_leave'
        );
        setAllTimeOffRecords(paidTimeOff);

        if (rateResult.error && rateResult.error.code !== 'PGRST116') {
          console.error('Error fetching hourly rate:', rateResult.error);
        }
        setHourlyRate(rateResult.data?.hourly_rate || null);
      } catch (error) {
        console.error('Error fetching data:', error);
        setAllSessions([]);
        setAllTimeOffRecords([]);
        setHourlyRate(null);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [selectedWorkerId, selectedYear, selectedMonth]);

  // Compute timesheet data for the selected month from cached sessions
  const timesheetData = useMemo((): WorkerTimesheetData | null => {
    if (!selectedWorkerId || !selectedWorker) return null;

    const startOfMonth = moment().year(selectedYear).month(selectedMonth - 1).startOf('month');
    const endOfMonth = moment().year(selectedYear).month(selectedMonth - 1).endOf('month');

    // Filter sessions for the selected month
    const monthSessions = allSessions.filter(session => {
      const sessionDate = moment(session.start_time);
      return sessionDate.isSameOrAfter(startOfMonth) && sessionDate.isSameOrBefore(endOfMonth);
    });

    // Filter time off records for the selected month
    const monthTimeOff = allTimeOffRecords.filter(record => {
      const recordDate = moment(record.date);
      return recordDate.isSameOrAfter(startOfMonth) && recordDate.isSameOrBefore(endOfMonth);
    });

    // Calculate totals locally
    let total_work_hours = 0;
    let total_break_minutes = 0;
    let total_correction_minutes = 0;

    monthSessions.forEach(session => {
      if (session.end_time) {
        const durationMinutes = moment(session.end_time).diff(moment(session.start_time), 'minutes');
        total_work_hours += durationMinutes / 60;
        total_break_minutes += session.total_break_minutes || 0;
        total_correction_minutes += session.correction_minutes || 0;
      }
    });

    // Calculate total time off hours
    const total_time_off_hours = monthTimeOff.reduce((sum, record) => sum + record.hours, 0);

    const worked_hours = total_work_hours - (total_break_minutes / 60) + (total_correction_minutes / 60);
    const payable_hours = worked_hours + total_time_off_hours;
    const total_pay = hourlyRate ? payable_hours * hourlyRate : null;

    return {
      worker_id: selectedWorkerId,
      employee_number: selectedWorker.employee_number || null,
      worker_name: selectedWorker.full_name,
      sessions: monthSessions,
      timeOffRecords: monthTimeOff,
      total_work_hours,
      total_break_minutes,
      total_correction_minutes,
      total_time_off_hours,
      payable_hours,
      effective_hourly_rate: hourlyRate,
      total_pay,
    };
  }, [selectedWorkerId, selectedWorker, selectedMonth, selectedYear, allSessions, allTimeOffRecords, hourlyRate]);

  const handlePrevMonth = () => {
    const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).subtract(1, 'month');
    setSelectedYear(newDate.year());
    setSelectedMonth(newDate.month() + 1);
  };

  const handleNextMonth = () => {
    const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).add(1, 'month');
    setSelectedYear(newDate.year());
    setSelectedMonth(newDate.month() + 1);
  };

  const renderWorkerItem = ({ item }: { item: typeof workers[0] }) => {
    const isSelected = selectedWorkerId === item.id;
    return (
      <Pressable
        onPress={() => setSelectedWorkerId(item.id)}
        style={(state: any) => [styles.workerItem, state.hovered && !isSelected && styles.workerItemHovered, isSelected && styles.selectedWorkerItem]}
      >
        <UserAvatar avatarUrl={item.avatar_url} size={36} style={styles.workerItemAvatar} />
        <View style={styles.workerInfo}>
          <Text style={[styles.workerName, isSelected && styles.selectedWorkerText]} fontType="medium" numberOfLines={1}>
            {item.full_name}
          </Text>
          {item.employee_number && (
            <Text style={styles.workerSubtext} fontType="regular">#{item.employee_number}</Text>
          )}
        </View>
        {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
      </Pressable>
    );
  };

  const dash = <Text style={[styles.cellText, styles.cellEmpty]}>—</Text>;

  const renderSessionRow = (session: WorkSession) => {
    const isActive = !session.end_time;
    const duration = session.end_time
      ? (moment(session.end_time).diff(moment(session.start_time), 'minutes') - session.total_break_minutes) / 60
      : 0;
    const correction = session.correction_minutes || 0;

    return (
      <View key={session.id} style={styles.tableRow}>
        <View style={styles.colDate}>
          <Text style={[styles.cellText, styles.cellStrong]} fontType="medium">{moment(session.start_time).format('ddd, D MMM')}</Text>
        </View>
        <View style={styles.colTime}>
          <View style={styles.timeLine}>
            <Text style={styles.cellText}>{moment(session.start_time).format('HH:mm')}</Text>
            <Text style={styles.cellText}>–</Text>
            {isActive ? (
              <View style={styles.activeBadge}>
                <Text style={styles.activeBadgeText} fontType="medium">{t('manager.reports.active')}</Text>
              </View>
            ) : (
              <Text style={styles.cellText}>{moment(session.end_time).format('HH:mm')}</Text>
            )}
          </View>
        </View>
        <View style={styles.colNum}>
          {session.end_time ? <Text style={[styles.cellText, styles.cellStrong]} fontType="medium">{duration.toFixed(1)}h</Text> : dash}
        </View>
        <View style={styles.colNum}>
          {session.total_break_minutes ? <Text style={styles.cellText}>{session.total_break_minutes}m</Text> : dash}
        </View>
        <View style={styles.colNum}>
          {correction ? (
            <View style={[styles.correctionPill, correction > 0 ? styles.correctionPlus : styles.correctionMinus]}>
              <Text style={[styles.correctionPillText, { color: correction > 0 ? theme.statusColors.successText : theme.colors.errorText }]} fontType="medium">
                {correction > 0 ? '+' : ''}{correction}m
              </Text>
            </View>
          ) : dash}
        </View>
        <View style={styles.colAction}>
          <Pressable
            style={(state: any) => [styles.iconButton, state.hovered && styles.iconButtonHovered]}
            accessibilityLabel={t('manager.reports.openRoute')}
            onPress={() => router.push({
              pathname: '/(manager)/location-replay',
              params: { worker_id: selectedWorkerId, date: moment(session.start_time).format('YYYY-MM-DD') },
            })}
          >
            <Ionicons name="map-outline" size={16} color={theme.colors.headingText} />
          </Pressable>
        </View>
      </View>
    );
  };

  // Paid time off in the same table and columns as sessions: the type sits where the times are.
  const renderTimeOffRow = (record: TimeOffRecord) => {
    const note = record.notes || record.reason;
    return (
      <View key={record.id} style={[styles.tableRow, styles.timeOffRow]}>
        <View style={styles.colDate}>
          <Text style={[styles.cellText, styles.cellStrong]} fontType="medium">{moment(record.date).format('ddd, D MMM')}</Text>
        </View>
        <View style={styles.colTime}>
          <View style={styles.typePill}>
            <Text style={styles.typePillText} fontType="medium">{t(`manager.timeOff.typeLabels.${record.time_off_type}`)}</Text>
          </View>
          {note ? <Text style={styles.rowNote} numberOfLines={1}>{note}</Text> : null}
        </View>
        <View style={styles.colNum}>
          <Text style={[styles.cellText, styles.cellStrong]} fontType="medium">{record.hours}h</Text>
        </View>
        <View style={styles.colNum}>{dash}</View>
        <View style={styles.colNum}>{dash}</View>
        <View style={styles.colAction} />
      </View>
    );
  };

  // One list for the month, newest last, sessions and time off mixed by date.
  const monthRows = timesheetData
    ? [
        ...timesheetData.sessions.map(s => ({ key: s.id, at: moment(s.start_time).valueOf(), render: () => renderSessionRow(s) })),
        ...timesheetData.timeOffRecords.map(r => ({ key: r.id, at: moment(r.date).startOf('day').valueOf(), render: () => renderTimeOffRow(r) })),
      ].sort((a, b) => a.at - b.at)
    : [];

  const stats = timesheetData ? [
    { key: 'worked', label: t('manager.reports.workedHours'), value: `${(timesheetData.total_work_hours - (timesheetData.total_break_minutes / 60) + (timesheetData.total_correction_minutes / 60)).toFixed(1)}h` },
    { key: 'off', label: t('manager.reports.timeOffHours'), value: `${timesheetData.total_time_off_hours.toFixed(1)}h` },
    { key: 'sessions', label: t('manager.reports.sessionsCount'), value: String(timesheetData.sessions.length) },
    { key: 'break', label: t('manager.reports.break'), value: `${timesheetData.total_break_minutes}m` },
    {
      key: 'corr',
      label: t('manager.reports.correction'),
      value: `${timesheetData.total_correction_minutes > 0 ? '+' : ''}${timesheetData.total_correction_minutes}m`,
      color: timesheetData.total_correction_minutes > 0 ? theme.statusColors.successText : timesheetData.total_correction_minutes < 0 ? theme.colors.errorText : undefined,
    },
    { key: 'payable', label: t('manager.reports.payableHours'), value: `${timesheetData.payable_hours.toFixed(1)}h`, strong: true },
    ...(showPay && timesheetData.total_pay !== null
      ? [{ key: 'pay', label: t('manager.reports.totalPay'), value: `${currency}${timesheetData.total_pay.toFixed(2)}`, strong: true }]
      : []),
  ] as { key: string; label: string; value: string; color?: string; strong?: boolean }[] : [];

  return (
    <AnimatedScreen>
      <View style={styles.pageHeader}>
        <Pressable onPress={() => router.push('/reports')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
          <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
          <Text style={styles.backLinkText} fontType="medium">{t('manager.reports.title')}</Text>
        </Pressable>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.workerTimesheetPageTitle')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.reports.workerTimesheetPageSubtitle')}</Text>
      </View>

      {/* Two cards on the gray page, like corrections. */}
      <View style={styles.mainLayout}>
        <View style={[styles.panel, styles.leftPanel]}>
          <Text style={styles.panelTitle} fontType="medium">{t('manager.reports.selectWorker')}</Text>
          <View style={styles.searchContainer}>
            <Ionicons name="search-outline" size={16} color={theme.colors.bodyText} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('manager.reports.searchWorkers')}
              value={searchTerm}
              onChangeText={setSearchTerm}
              placeholderTextColor={theme.colors.disabledText}
            />
          </View>
          <FlatList
            data={filteredWorkers}
            renderItem={renderWorkerItem}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.workerListContent}
            showsVerticalScrollIndicator={false}
          />
        </View>

        <View style={[styles.panel, styles.rightPanel]}>
          {!selectedWorkerId ? (
            <View style={styles.emptyState}>
              <Ionicons name="people-outline" size={32} color={theme.colors.disabledText} />
              <Text style={styles.emptyStateText} fontType="regular">{t('manager.reports.selectWorkerToView')}</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.rightContent}>
              {/* Worker and month */}
              <View style={styles.workerHeaderRow}>
                <View style={styles.workerHeaderLeft}>
                  <UserAvatar avatarUrl={selectedWorker?.avatar_url} size={44} />
                  <View style={styles.flexShrink}>
                    <Text style={styles.workerHeaderName} fontType="bold" numberOfLines={1}>{selectedWorker?.full_name}</Text>
                    {selectedWorker?.employee_number ? (
                      <Text style={styles.workerHeaderSubtext} fontType="regular">#{selectedWorker.employee_number}</Text>
                    ) : null}
                  </View>
                </View>
                <View style={styles.monthNavigator}>
                  <TouchableOpacity style={styles.monthNavButton} onPress={handlePrevMonth}>
                    <Ionicons name="chevron-back" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                  <Text style={styles.monthText} fontType="bold">
                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                  </Text>
                  <TouchableOpacity style={styles.monthNavButton} onPress={handleNextMonth}>
                    <Ionicons name="chevron-forward" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Totals */}
              <View style={styles.statsRow}>
                {(loading || !timesheetData ? [0, 1, 2, 3, 4, 5] : stats).map((stat: any, i: number) => (
                  <View key={stat.key ?? i} style={[styles.statTile, stat.strong && styles.statTileStrong]}>
                    {loading || !timesheetData ? (
                      <SkeletonGroup>
                        <SkeletonBlock width={60} height={10} />
                        <SkeletonBlock width={50} height={18} style={{ marginTop: 8 }} />
                      </SkeletonGroup>
                    ) : (
                      <>
                        <Text style={styles.statLabel} numberOfLines={1}>{stat.label}</Text>
                        <Text style={[styles.statValue, stat.color ? { color: stat.color } : null]} fontType="bold" numberOfLines={1}>{stat.value}</Text>
                      </>
                    )}
                  </View>
                ))}
              </View>

              {/* Sessions and paid time off, one table */}
              <Text style={styles.sectionTitle} fontType="medium">{t('manager.reports.monthDays')}</Text>
              <View style={styles.tableHeader}>
                <Text style={[styles.headerCell, styles.colDate]} fontType="bold">{t('manager.reports.date')}</Text>
                <Text style={[styles.headerCell, styles.colTime]} fontType="bold">{t('manager.reports.start')} – {t('manager.reports.end')}</Text>
                <Text style={[styles.headerCell, styles.colNum]} fontType="bold">{t('manager.reports.duration')}</Text>
                <Text style={[styles.headerCell, styles.colNum]} fontType="bold">{t('manager.reports.break')}</Text>
                <Text style={[styles.headerCell, styles.colNum]} fontType="bold">{t('manager.reports.correction')}</Text>
                <View style={styles.colAction} />
              </View>
              {loading ? (
                <SkeletonGroup>
                  {[0, 1, 2, 3].map(i => (
                    <View key={i} style={styles.tableRow}>
                      <View style={styles.colDate}><SkeletonBlock width={80} height={12} /></View>
                      <View style={styles.colTime}><SkeletonBlock width={90} height={12} /></View>
                      <View style={styles.colNum}><SkeletonBlock width={40} height={12} /></View>
                      <View style={styles.colNum}><SkeletonBlock width={30} height={12} /></View>
                      <View style={styles.colNum}><SkeletonBlock width={30} height={12} /></View>
                      <View style={styles.colAction} />
                    </View>
                  ))}
                </SkeletonGroup>
              ) : monthRows.length === 0 ? (
                <Text style={styles.noRowsText}>{t('manager.reports.noSessionsMonth')}</Text>
              ) : (
                monthRows.map(row => <React.Fragment key={row.key}>{row.render()}</React.Fragment>)
              )}
            </ScrollView>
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
  flexShrink: { flexShrink: 1 },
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
  rightContent: { padding: theme.spacing(2) },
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
  workerListContent: { paddingBottom: theme.spacing(2) },
  // Lists you pick from: plain rows, gray on hover, primaryMuted when selected.
  workerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.25),
    borderRadius: PANEL_INNER_RADIUS,
    marginBottom: theme.spacing(0.5),
    backgroundColor: 'transparent',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  workerItemHovered: { backgroundColor: theme.colors.pageBackground },
  selectedWorkerItem: { backgroundColor: theme.colors.primaryMuted },
  workerItemAvatar: { marginRight: theme.spacing(1.25) },
  workerInfo: { flex: 1, minWidth: 0 },
  workerName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  selectedWorkerText: { color: theme.colors.primary },
  workerSubtext: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: theme.spacing(1.5), padding: theme.spacing(4) },
  emptyStateText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center', maxWidth: 300 },
  // Header
  workerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  workerHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1.5), flexShrink: 1 },
  workerHeaderName: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
  workerHeaderSubtext: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: 2 },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: theme.spacing(0.5),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: PANEL_INNER_RADIUS,
  },
  monthNavButton: { padding: theme.spacing(1), borderRadius: theme.nestedRadius(PANEL_INNER_RADIUS, theme.spacing(0.5)) },
  monthText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText, width: 140, textAlign: 'center' },
  // Totals
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing(1), marginBottom: theme.spacing(3) },
  statTile: {
    flex: 1,
    minWidth: 110,
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1.5),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: PANEL_INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  statTileStrong: { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primaryMuted },
  statLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginTop: 4 },
  // Tables
  sectionTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(1) },
  sectionSpacing: { marginTop: theme.spacing(3) },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerCell: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  colDate: { flex: 1.3, paddingHorizontal: theme.spacing(1) },
  colTime: { flex: 1.6, paddingHorizontal: theme.spacing(1) },
  colNum: { flex: 1, paddingHorizontal: theme.spacing(1), alignItems: 'flex-start' },
  colType: { flex: 1.6, paddingHorizontal: theme.spacing(1), alignItems: 'flex-start' },
  colNote: { flex: 2.4, paddingHorizontal: theme.spacing(1) },
  colAction: { width: 48, alignItems: 'center' },
  timeLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cellText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  cellStrong: { color: theme.colors.headingText },
  cellEmpty: { color: theme.colors.disabledText },
  activeBadge: { backgroundColor: theme.statusColors.successBackground, paddingHorizontal: 8, paddingVertical: 2, borderRadius: theme.radius.pill },
  activeBadgeText: { color: theme.statusColors.successText, fontSize: theme.fontSizes.xs },
  correctionPill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: theme.radius.pill },
  correctionPlus: { backgroundColor: theme.statusColors.successBackground },
  correctionMinus: { backgroundColor: theme.colors.errorBackground },
  correctionPillText: { fontSize: theme.fontSizes.sm },
  typePill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: theme.radius.pill, backgroundColor: theme.statusColors.neutralBackground },
  typePillText: { fontSize: theme.fontSizes.sm, color: theme.statusColors.neutralText },
  iconButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  iconButtonHovered: { backgroundColor: theme.colors.pageBackground },
  timeOffRow: { backgroundColor: theme.colors.pageBackground },
  rowNote: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 4 },
  noRowsText: { textAlign: 'center', paddingVertical: theme.spacing(4), color: theme.colors.bodyText, fontSize: theme.fontSizes.md },
});

export default WorkerTimesheetReport;
