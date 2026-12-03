import React, { useState, useEffect, useMemo, useContext } from 'react';
import { View, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Platform, FlatList } from 'react-native';
import { TextInput } from '../../../components/Input';
import { Text } from '../../../components/Themed';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { Card } from '../../../components/Card';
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
import { SummaryStatsPanel, StatItem } from '../../../components/SummaryStatsPanel';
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
  const { userCompanyCountry } = useSession();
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
      <TouchableOpacity
        onPress={() => setSelectedWorkerId(item.id)}
        style={[styles.workerItem, isSelected && styles.selectedWorkerItem]}
      >
        <UserAvatar
          avatarUrl={item.avatar_url}
          size={36}
          style={styles.workerItemAvatar}
        />
        <View style={styles.workerInfo}>
          <Text
            style={[styles.workerName, isSelected && styles.selectedWorkerText]}
            fontType="medium"
            numberOfLines={1}
          >
            {item.full_name}
          </Text>
          {item.employee_number && (
            <Text style={styles.workerSubtext} fontType="regular">
              #{item.employee_number}
            </Text>
          )}
        </View>
        {isSelected && <Ionicons name="chevron-forward" size={16} color={theme.colors.primary} />}
      </TouchableOpacity>
    );
  };

  const renderSessionRow = (session: WorkSession) => {
    const isActive = !session.end_time;
    const duration = session.end_time
      ? (moment(session.end_time).diff(moment(session.start_time), 'minutes') - session.total_break_minutes) / 60
      : 0;

    return (
      <View key={session.id} style={styles.sessionRow}>
        <View style={styles.sessionDateCell}>
          <Text style={styles.sessionDateText} fontType="medium">
            {moment(session.start_time).format('MMM D')}
          </Text>
          <Text style={styles.sessionDayText} fontType="regular">
            {moment(session.start_time).format('ddd')}
          </Text>
        </View>
        <View style={styles.sessionTimeCell}>
          <Text style={styles.sessionTimeText} fontType="regular">
            {moment(session.start_time).format('HH:mm')}
          </Text>
        </View>
        <View style={styles.sessionTimeCell}>
          <Text style={styles.sessionTimeText} fontType="regular">
            {session.end_time ? moment(session.end_time).format('HH:mm') : '—'}
          </Text>
          {isActive && (
            <View style={styles.activeBadge}>
              <Text style={styles.activeBadgeText} fontType="bold">{t('manager.reports.active')}</Text>
            </View>
          )}
        </View>
        <View style={styles.sessionDurationCell}>
          <Text style={styles.sessionDurationText} fontType="medium">
            {session.end_time ? `${duration.toFixed(1)}h` : '—'}
          </Text>
        </View>
        <View style={styles.sessionBreakCell}>
          <Text style={styles.sessionBreakText} fontType="regular">
            {session.total_break_minutes}m
          </Text>
        </View>
        <View style={styles.sessionCorrectionCell}>
          <Text
            style={[
              styles.sessionCorrectionText,
              { color: session.correction_minutes >= 0 ? theme.colors.success : theme.colors.danger }
            ]}
            fontType="medium"
          >
            {session.correction_minutes >= 0 ? '+' : ''}{session.correction_minutes}m
          </Text>
        </View>
        <View style={styles.sessionActionsCell}>
          <TouchableOpacity
            style={styles.sessionActionButton}
            onPress={() => router.push({
              pathname: '/(manager)/location-replay',
              params: { workerId: selectedWorkerId, date: moment(session.start_time).format('YYYY-MM-DD') }
            })}
          >
            <Ionicons name="map-outline" size={16} color={theme.colors.primary} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderTimeOffRow = (record: TimeOffRecord) => {
    return (
      <View key={record.id} style={styles.timeOffRow}>
        <View style={styles.timeOffDateCell}>
          <Text style={styles.sessionDateText} fontType="medium">
            {moment(record.date).format('MMM D')}
          </Text>
          <Text style={styles.sessionDayText} fontType="regular">
            {moment(record.date).format('ddd')}
          </Text>
        </View>
        <View style={styles.timeOffTypeCell}>
          <View style={[styles.timeOffTypeBadge, { backgroundColor: theme.colors.primary + '20' }]}>
            <Text style={[styles.timeOffTypeText, { color: theme.colors.primary }]} fontType="medium">
              {t(`manager.timeOff.typeLabels.${record.time_off_type}`)}
            </Text>
          </View>
        </View>
        <View style={styles.timeOffHoursCell}>
          <Text style={styles.sessionDurationText} fontType="medium">
            {record.hours}h
          </Text>
        </View>
        <View style={styles.timeOffReasonCell}>
          <Text style={styles.timeOffReasonText} fontType="regular" numberOfLines={2}>
            {record.reason || '—'}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <AnimatedScreen>
      <View style={styles.pageHeader}>
        <TouchableOpacity onPress={() => router.push('/reports')} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.colors.headingText} />
        </TouchableOpacity>
        <View>
          <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.workerTimesheetPageTitle')}</Text>
          <Text style={styles.pageSubtitle}>{t('manager.reports.workerTimesheetPageSubtitle')}</Text>
        </View>
      </View>

      <View style={styles.mainContentCard}>
        <View style={styles.mainLayout}>
          {/* Left Panel: Worker Selection */}
          <View style={styles.leftPanel}>
            <Text style={styles.panelTitle} fontType="bold">{t('manager.reports.selectWorker')}</Text>
            <View style={styles.searchContainer}>
              <Ionicons name="search-outline" size={18} color={theme.colors.bodyText} style={styles.searchIcon} />
              <TextInput
                style={styles.searchInput}
                placeholder={t('manager.reports.searchWorkers')}
                value={searchTerm}
                onChangeText={setSearchTerm}
                placeholderTextColor={theme.colors.bodyText}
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

          {/* Right Panel: Timesheet Data */}
          <View style={styles.rightPanel}>
            {!selectedWorkerId ? (
              <Card style={styles.emptyStateCard}>
                <Ionicons name="people-outline" size={64} color={theme.colors.borderColor} />
                <Text style={styles.emptyStateText} fontType="medium">{t('manager.reports.selectWorkerToView')}</Text>
              </Card>
            ) : loading ? (
              <Card style={styles.emptyStateCard}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
                <Text style={styles.emptyStateText} fontType="medium">{t('manager.reports.loadingTimesheet')}</Text>
              </Card>
            ) : timesheetData ? (
              <>
                {/* Worker Info Header */}
                <Card style={styles.workerInfoCard}>
                  <View style={styles.workerHeaderRow}>
                    <View style={styles.workerHeaderLeft}>
                      <UserAvatar 
                        avatarUrl={selectedWorker?.avatar_url} 
                        size={56} 
                        style={styles.workerAvatar}
                      />
                      <View style={styles.workerHeaderTextContainer}>
                        <Text style={styles.workerHeaderName} fontType="bold">{timesheetData.worker_name}</Text>
                        {timesheetData.employee_number && (
                          <Text style={styles.workerHeaderSubtext} fontType="regular">
                            Employee #{timesheetData.employee_number}
                          </Text>
                        )}
                      </View>
                    </View>
                    <View style={styles.monthNavigator}>
                      <TouchableOpacity style={styles.monthNavButton} onPress={handlePrevMonth}>
                        <Ionicons name="chevron-back" size={20} color={theme.colors.primary} />
                      </TouchableOpacity>
                      <Text style={styles.monthText} fontType="bold">
                        {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                      </Text>
                      <TouchableOpacity style={styles.monthNavButton} onPress={handleNextMonth}>
                        <Ionicons name="chevron-forward" size={20} color={theme.colors.primary} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Summary Stats */}
                  <SummaryStatsPanel
                    stats={[
                      {
                        label: t('manager.reports.workedHours'),
                        value: `${(timesheetData.total_work_hours - (timesheetData.total_break_minutes / 60) + (timesheetData.total_correction_minutes / 60)).toFixed(1)}h`,
                      },
                      {
                        label: t('manager.reports.timeOffHours'),
                        value: `${timesheetData.total_time_off_hours.toFixed(1)}h`,
                      },
                      {
                        label: t('manager.reports.payableHours'),
                        value: `${timesheetData.payable_hours.toFixed(1)}h`,
                        highlight: true,
                        labelColor: theme.colors.primary,
                        valueColor: theme.colors.primary,
                      },
                      {
                        label: t('manager.reports.workerName').replace(' Name', 's'),
                        value: timesheetData.sessions.length.toString(),
                      },
                      {
                        label: t('manager.reports.break'),
                        value: `${timesheetData.total_break_minutes}m`,
                      },
                      {
                        label: t('manager.reports.correction'),
                        value: `${timesheetData.total_correction_minutes >= 0 ? '+' : ''}${timesheetData.total_correction_minutes}m`,
                        valueColor: timesheetData.total_correction_minutes >= 0 ? theme.colors.success : theme.colors.danger,
                      },
                      ...(timesheetData.total_pay !== null ? [{
                        label: t('manager.reports.totalPay'),
                        value: `${currency}${timesheetData.total_pay.toFixed(2)}`,
                        highlight: true,
                        labelColor: theme.colors.success,
                        valueColor: theme.colors.success,
                        valueFontSize: 24,
                      }] : []),
                    ]}
                  />
                </Card>

                {/* Sessions Table */}
                <Card style={styles.sessionsCard}>
                  <Text style={styles.sectionTitle} fontType="bold">{t('manager.reports.workSessions')}</Text>
                  {timesheetData.sessions.length === 0 ? (
                    <View style={styles.noSessionsContainer}>
                      <Ionicons name="calendar-outline" size={48} color={theme.colors.borderColor} />
                      <Text style={styles.noSessionsText} fontType="medium">{t('manager.reports.noSessionsMonth')}</Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.sessionsTableHeader}>
                        <View style={styles.sessionDateCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.date')}</Text>
                        </View>
                        <View style={styles.sessionTimeCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.start')}</Text>
                        </View>
                        <View style={styles.sessionTimeCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.end')}</Text>
                        </View>
                        <View style={styles.sessionDurationCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.duration')}</Text>
                        </View>
                        <View style={styles.sessionBreakCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.break')}</Text>
                        </View>
                        <View style={styles.sessionCorrectionCell}>
                          <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.correction')}</Text>
                        </View>
                        <View style={styles.sessionActionsCell}>
                          <Text style={styles.tableHeaderText} fontType="bold"></Text>
                        </View>
                      </View>
                      <ScrollView style={styles.sessionsScrollView} contentContainerStyle={styles.sessionsContent}>
                        {timesheetData.sessions.map(renderSessionRow)}
                      </ScrollView>
                    </>
                  )}
                </Card>

                {/* Time Off Table */}
                {timesheetData.timeOffRecords.length > 0 && (
                  <Card style={[styles.sessionsCard, styles.timeOffCard]}>
                    <Text style={styles.sectionTitle} fontType="bold">{t('manager.reports.paidTimeOff')}</Text>
                    <View style={styles.timeOffTableHeader}>
                      <View style={styles.timeOffDateCell}>
                        <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.date')}</Text>
                      </View>
                      <View style={styles.timeOffTypeCell}>
                        <Text style={styles.tableHeaderText} fontType="bold">{t('manager.timeOff.type')}</Text>
                      </View>
                      <View style={styles.timeOffHoursCell}>
                        <Text style={styles.tableHeaderText} fontType="bold">{t('manager.reports.hours')}</Text>
                      </View>
                      <View style={styles.timeOffReasonCell}>
                        <Text style={styles.tableHeaderText} fontType="bold">{t('manager.timeOff.reason')}</Text>
                      </View>
                    </View>
                    <ScrollView style={styles.timeOffScrollView} contentContainerStyle={styles.timeOffContent}>
                      {timesheetData.timeOffRecords.map(renderTimeOffRow)}
                    </ScrollView>
                  </Card>
                )}
              </>
            ) : null}
          </View>
        </View>
      </View>
    </AnimatedScreen>
  );
};

const styles = StyleSheet.create({
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: theme.spacing(4),
    paddingHorizontal: theme.spacing(2),
    backgroundColor: theme.colors.background,
    gap: theme.spacing(2),
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  pageTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  pageSubtitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  mainContentCard: {
    flex: 1,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    overflow: 'hidden',
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
    ...Platform.select({
      web: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 10,
      },
      native: { elevation: 6 },
    }),
  },
  mainLayout: {
    flex: 1,
    flexDirection: 'row',
  },
  leftPanel: {
    width: 280,
    backgroundColor: theme.colors.cardBackground,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.borderColor,
    padding: theme.spacing(2),
  },
  rightPanel: {
    flex: 1,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(2),
  },
  panelTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    paddingHorizontal: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    height: 40,
  },
  searchIcon: {
    marginRight: theme.spacing(1),
  },
  searchInput: {
    flex: 1,
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.sm,
  },
  workerListContent: {
    paddingBottom: theme.spacing(2),
  },
  workerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: theme.spacing(1.5),
    borderRadius: theme.radius.md,
    marginBottom: theme.spacing(1),
    backgroundColor: theme.colors.pageBackground,
  },
  selectedWorkerItem: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primary,
    borderWidth: 1,
  },
  workerItemAvatar: {
    marginRight: theme.spacing(1.5),
  },
  workerInfo: {
    flex: 1,
  },
  workerName: {
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.sm,
  },
  selectedWorkerText: {
    color: theme.colors.primary,
  },
  workerSubtext: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  emptyStateCard: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing(2),
  },
  emptyStateText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  workerInfoCard: {
    marginBottom: theme.spacing(2),
    padding: theme.spacing(3),
  },
  workerHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing(3),
  },
  workerHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(2),
  },
  workerAvatar: {
    borderWidth: 2,
    borderColor: theme.colors.borderColor,
  },
  workerHeaderTextContainer: {
    flex: 1,
  },
  workerHeaderName: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  workerHeaderSubtext: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.lg,
    paddingVertical: theme.spacing(0.5),
    paddingHorizontal: theme.spacing(1.5),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  monthNavButton: {
    padding: theme.spacing(0.5),
  },
  monthText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    marginHorizontal: theme.spacing(1.5),
    minWidth: 120,
    textAlign: 'center',
  },
  sessionsCard: {
    flex: 1,
    overflow: 'hidden',
  },
  sectionTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    padding: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  timeOffCard: {
    marginTop: theme.spacing(2),
    maxHeight: 300,
  },
  tableContainer: {
    flex: 1,
  },
  noSessionsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(4),
    gap: theme.spacing(2),
  },
  noSessionsText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  sessionsTableHeader: {
    flexDirection: 'row',
    backgroundColor: theme.colors.cardBackground,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
    paddingVertical: theme.spacing(2),
  },
  tableHeaderText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sessionsScrollView: {
    flex: 1,
  },
  sessionsContent: {
    paddingBottom: theme.spacing(2),
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
    paddingVertical: theme.spacing(2),
  },
  sessionDateCell: {
    flex: 1.5,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  sessionDateText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
  },
  sessionDayText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  sessionTimeCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  sessionTimeText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  activeBadge: {
    backgroundColor: theme.colors.success + '20',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
  },
  activeBadgeText: {
    color: theme.colors.success,
    fontSize: 9,
    letterSpacing: 0.5,
  },
  sessionDurationCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  sessionDurationText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
  },
  sessionBreakCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  sessionBreakText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  sessionCorrectionCell: {
    flex: 1.2,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  sessionCorrectionText: {
    fontSize: theme.fontSizes.sm,
  },
  sessionActionsCell: {
    flex: 0.6,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  sessionActionButton: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timeOffTableHeader: {
    flexDirection: 'row',
    backgroundColor: theme.colors.cardBackground,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
    paddingVertical: theme.spacing(2),
  },
  timeOffScrollView: {
    flex: 1,
  },
  timeOffContent: {
    paddingBottom: theme.spacing(2),
  },
  timeOffRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
    paddingVertical: theme.spacing(2),
  },
  timeOffDateCell: {
    flex: 1.5,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  timeOffTypeCell: {
    flex: 2,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  timeOffHoursCell: {
    flex: 1,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'center',
  },
  timeOffReasonCell: {
    flex: 3,
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  timeOffTypeBadge: {
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.5),
    borderRadius: theme.radius.sm,
  },
  timeOffTypeText: {
    fontSize: theme.fontSizes.xs,
    textTransform: 'capitalize',
  },
  timeOffReasonText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
});

export default WorkerTimesheetReport;
