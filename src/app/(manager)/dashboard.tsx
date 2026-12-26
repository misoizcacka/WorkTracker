import React, { useState, useEffect, useContext, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Platform, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useSession } from '../../context/AuthContext';
import { supabase } from '../../utils/supabase';
import { theme } from '../../theme';
import AnimatedScreen from '../../components/AnimatedScreen';
import { Card } from '../../components/Card';
import { SkeletonBlock, SkeletonGroup } from '../../components/Skeleton';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../components/Themed';
import { Button } from '../../components/Button';
import { EmployeesContext } from '../../context/EmployeesContext';
import moment from 'moment';
import { useTranslation } from 'react-i18next';
import { getCurrencySymbol } from '../../utils/currency';
import QuickPickModal, { QuickPickItem } from '../../components/QuickPickModal';
import HourlyRateModal from '../../components/HourlyRateModal';

interface DashboardStats {
  totalWorkers: number;
  workersOnline: number;
  totalHoursToday: number;
  activeSessions: any[];
  monthToDateHours: number;
  activeProjectsCount: number;
  totalProjectsCount: number;
  plannedProjectsCount: number;
  plannedProjects: { id: string, name: string, address?: string }[];
  allProjects: Record<string, string>; // ID to Name map
  allLocations: Record<string, string>; // ID to Name map
  topWorkers: { name: string, hours: number }[];
  currentMonthYear: string;
  unassignedCount: number;
  monthToDatePay: number | null; // null if no rates set at all
  missingRatesCount: number;     // workers with no rate set this month
  missingRateWorkerIds: string[];
}

/** An open session older than this is shown as a probably forgotten check-out. */
const FORGOTTEN_CHECKOUT_HOURS = 14;
/** In the first days of a month, "Run payroll" opens the month before. */
const PAYROLL_PREVIOUS_MONTH_UNTIL_DAY = 5;

type QuickPick = 'checkouts' | 'rates' | null;

interface ActivityEvent {
  id: string;
  type: 'work_session' | 'location_event' | 'message';
  event: string;
  time: string;
  timestamp: Date;
  projectName?: string;
}

export default function NewManagerDashboard() {
  const router = useRouter();
  const { user, userCompanyId, userCompanyName, userCompanyCountry, userRole, isLoading: isAuthLoading } = useSession();
  const employeesContext = useContext(EmployeesContext);
  const { t } = useTranslation();

  const [stats, setStats] = useState<DashboardStats>({
    totalWorkers: 0,
    workersOnline: 0,
    totalHoursToday: 0,
    activeSessions: [],
    monthToDateHours: 0,
    activeProjectsCount: 0,
    totalProjectsCount: 0,
    plannedProjectsCount: 0,
    plannedProjects: [],
    allProjects: {},
    allLocations: {},
    topWorkers: [],
    currentMonthYear: moment().format('MMMM YYYY'),
    unassignedCount: 0,
    monthToDatePay: null,
    missingRatesCount: 0,
    missingRateWorkerIds: [],
  });
  
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  // Bumped to fetch the dashboard again, e.g. after setting an hourly rate here.
  const [reloadKey, setReloadKey] = useState(0);
  const [quickPick, setQuickPick] = useState<QuickPick>(null);
  const [rateWorker, setRateWorker] = useState<{ id: string; name: string } | null>(null);

  const employees = employeesContext?.employees || [];
  const workers = useMemo(() => employees.filter(e => e.role === 'worker' && e.status === 'active'), [employees]);
  const totalWorkersCount = workers.length;

  useEffect(() => {
    if (!userCompanyId) return;

    const fetchDashboardData = async () => {
      setIsLoadingStats(true);
      try {
        const todayStr = moment().format('YYYY-MM-DD');
        const today = moment().startOf('day').toISOString();
        const startOfMonth = moment().startOf('month').toISOString();
        const visibleWorkerIds = new Set(workers.map(worker => worker.id));

        // 1. Fetch active sessions
        const { data: activeSessions, error: activeError } = await supabase
          .from('work_sessions')
          .select('*, employees(full_name), worker_assignments(ref_id, ref_type)')
          .eq('company_id', userCompanyId)
          .is('end_time', null);

        if (activeError) throw activeError;
        const visibleActiveSessions = (activeSessions || []).filter(session => visibleWorkerIds.has(session.worker_id));

        // 2. Fetch today's and month's sessions for hours calculation
        const { data: monthSessions, error: sessionsError } = await supabase
          .from('work_sessions')
          .select('start_time, end_time, worker_id')
          .eq('company_id', userCompanyId)
          .gte('start_time', startOfMonth)
          .not('end_time', 'is', null);

        if (sessionsError) throw sessionsError;
        const visibleMonthSessions = (monthSessions || []).filter(session => visibleWorkerIds.has(session.worker_id));

        const calculateMinutes = (start: string, end: string) => {
          return moment(end).diff(moment(start), 'minutes');
        };

        const totalMinutesToday = visibleMonthSessions
          ?.filter(s => moment(s.start_time).isSameOrAfter(today))
          .reduce((acc, s) => acc + calculateMinutes(s.start_time, s.end_time!), 0) || 0;

        const totalMinutesMonth = visibleMonthSessions.reduce((acc, s) => acc + calculateMinutes(s.start_time, s.end_time!), 0) || 0;

        // 3. Top Workers this month
        const monthlyWorkersMap: Record<string, number> = {};
        visibleMonthSessions.forEach(s => {
          const mins = calculateMinutes(s.start_time, s.end_time!);
          monthlyWorkersMap[s.worker_id] = (monthlyWorkersMap[s.worker_id] || 0) + mins;
        });

        const topWorkers = Object.entries(monthlyWorkersMap)
          .map(([id, mins]) => ({
            name: workers.find(w => w.id === id)?.full_name || t('manager.dashboard.workerFallback'),
            hours: Math.round((mins / 60) * 10) / 10
          }))
          .sort((a, b) => b.hours - a.hours)
          .slice(0, 5); // Show top 5 for monthly overview

        // 4. Idle Workers (not clocked in)
        const onlineWorkerIds = new Set(visibleActiveSessions.map(s => s.worker_id));
        const idleWorkers = workers
          .filter(w => !onlineWorkerIds.has(w.id))
          .map(w => w.full_name)
          .slice(0, 5);

        // 5. Unassigned workers for today (based on assignments table)
        const { data: todayAssignments, error: assignmentsError } = await supabase
          .from('worker_assignments')
          .select('worker_id, ref_id, ref_type')
          .eq('company_id', userCompanyId)
          .eq('assigned_date', todayStr);
        
        if (assignmentsError) console.error('Assignments Error:', assignmentsError);
        const visibleTodayAssignments = (todayAssignments || []).filter(assignment => visibleWorkerIds.has(assignment.worker_id));

        const assignedWorkerIds = new Set(visibleTodayAssignments.map(a => a.worker_id));
        const unassignedCount = workers.filter(w => !assignedWorkerIds.has(w.id)).length;

        const plannedProjectIds = new Set(
          visibleTodayAssignments
            ?.filter(a => a.ref_type === 'project')
            .map(a => a.ref_id)
        );

        // 6. Fetch today's context data
        const [locationsRes, projectsRes, commonLocationsRes, payrollRes] = await Promise.all([
          supabase
            .from('location_events')
            .select(`
              id, 
              type, 
              created_at, 
              worker_id, 
              employees!location_events_worker_id_fkey(full_name),
              worker_assignments!location_events_assignment_id_fkey(
                ref_id,
                ref_type
              )
            `)
            .eq('company_id', userCompanyId)
            .gte('created_at', today)
            .in('type', ['enter_geofence', 'exit_geofence'])
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('projects')
            .select('id, name, address')
            .eq('company_id', userCompanyId),
          supabase
            .from('common_locations')
            .select('id, name, address')
            .eq('company_id', userCompanyId),
          // Real MTD payroll using rate-aware RPC
          supabase.rpc('get_monthly_payroll_report', {
            report_year: moment().year(),
            report_month: moment().month() + 1,
          }),
        ]);

        if (locationsRes.error) console.error('Locations Query Error:', locationsRes.error);
        if (projectsRes.error) console.error('Projects Query Error:', projectsRes.error);
        if (commonLocationsRes.error) console.error('Common Locations Query Error:', commonLocationsRes.error);
        if (payrollRes.error) console.warn('Payroll MTD error:', payrollRes.error);

        // Sum total_pay across all visible workers — null if no rates set
        const payrollRows = (payrollRes.data || []).filter((r: any) => visibleWorkerIds.has(r.worker_id));
        const ratedRows = payrollRows.filter((r: any) => r.total_pay !== null);
        const missingRatesCount = payrollRows.length - ratedRows.length;
        const missingRateWorkerIds = payrollRows.filter((r: any) => r.total_pay === null).map((r: any) => r.worker_id as string);
        // Sum only workers who have rates — partial total is still useful
        const monthToDatePay = ratedRows.length > 0
          ? ratedRows.reduce((sum: number, r: any) => sum + Number(r.total_pay), 0)
          : null;

        const totalProjectsCount = projectsRes.data?.length || 0;
        const projectsMap = new Map((projectsRes.data || []).map(p => [p.id, p.name]));
        const locationsMap = new Map((commonLocationsRes.data || []).map(l => [l.id, l.name]));

        const plannedProjects = (projectsRes.data || [])
          .filter(p => plannedProjectIds.has(p.id))
          .map(p => ({ id: p.id, name: p.name, address: p.address }));

        // Calculate unique active project IDs from sessions
        const activeProjectIds = new Set();
        visibleActiveSessions.forEach(s => {
          const assignment = Array.isArray(s.worker_assignments) ? s.worker_assignments[0] : s.worker_assignments;
          if (assignment?.ref_type === 'project') {
            activeProjectIds.add(assignment.ref_id);
          }
        });

        const allProjects = Object.fromEntries((projectsRes.data || []).map(p => [p.id, p.name]));
        const allLocations = Object.fromEntries((commonLocationsRes.data || []).map(l => [l.id, l.name]));

        setStats({
          totalWorkers: totalWorkersCount,
          workersOnline: visibleActiveSessions.length,
          totalHoursToday: Math.round((totalMinutesToday / 60) * 10) / 10,
          activeSessions: visibleActiveSessions,
          monthToDateHours: Math.round((totalMinutesMonth / 60) * 10) / 10,
          activeProjectsCount: activeProjectIds.size,
          totalProjectsCount,
          plannedProjectsCount: plannedProjectIds.size,
          plannedProjects,
          allProjects,
          allLocations,
          topWorkers,
          currentMonthYear: moment().format('MMMM YYYY'),
          unassignedCount,
          monthToDatePay,
          missingRatesCount,
          missingRateWorkerIds,
        });

        const locationActivities: ActivityEvent[] = (locationsRes.data || [])
          .filter(l => visibleWorkerIds.has(l.worker_id))
          .map(l => {
          const assignment = (l as any).worker_assignments;
          const firstAssignment = Array.isArray(assignment) ? assignment[0] : assignment;
          
          let siteName = t('manager.dashboard.siteFallback');
          if (firstAssignment) {
            if (firstAssignment.ref_type === 'project') {
              siteName = projectsMap.get(firstAssignment.ref_id) || t('manager.dashboard.projectFallback');
            } else if (firstAssignment.ref_type === 'common_location') {
              siteName = locationsMap.get(firstAssignment.ref_id) || t('manager.dashboard.locationFallback');
            }
          }

          const action = l.type === 'enter_geofence' ? t('manager.dashboard.entered') : t('manager.dashboard.exited');
          const employeeData = (l as any).employees;
          const workerName = (Array.isArray(employeeData) ? employeeData[0] : employeeData)?.full_name || t('manager.dashboard.workerFallback');

          return {
            id: l.id,
            type: 'location_event' as const,
            event: `${workerName} ${action} ${siteName}`,
            time: moment(l.created_at).format('hh:mm A'),
            timestamp: new Date(l.created_at),
          };
        });

        // Add check-in / check-out events from today's sessions
        const sessionActivities: ActivityEvent[] = [
          ...visibleActiveSessions.map(s => ({
            id: `checkin-${s.id}`,
            type: 'work_session' as const,
            event: `${(s.employees as any)?.full_name || t('manager.dashboard.workerFallback')} ${t('manager.dashboard.checkedIn')}`,
            time: moment(s.start_time).format('hh:mm A'),
            timestamp: new Date(s.start_time),
          })),
          ...visibleMonthSessions
            .filter(s => s.end_time && moment(s.end_time).isSameOrAfter(today))
            .map(s => ({
              id: `checkout-${s.worker_id}-${s.end_time}`,
              type: 'work_session' as const,
              event: `${workers.find(w => w.id === s.worker_id)?.full_name || t('manager.dashboard.workerFallback')} ${t('manager.dashboard.checkedOut')}`,
              time: moment(s.end_time!).format('hh:mm A'),
              timestamp: new Date(s.end_time!),
            })),
        ];

        // Merge, sort newest first, take top 5
        const allActivities = [...locationActivities, ...sessionActivities]
          .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
          .slice(0, 5);

        setActivities(allActivities);

      } catch (error) {
        console.error('Error fetching dashboard data:', error);
      } finally {
        setIsLoadingStats(false);
      }
    };

    fetchDashboardData();

    // Set up real-time subscriptions
    const sessionsChannel = supabase
      .channel('dashboard-sessions')
      .on('postgres_changes', { 
        event: '*', 
        schema: 'public', 
        table: 'work_sessions',
        filter: `company_id=eq.${userCompanyId}`
      }, () => fetchDashboardData())
      .subscribe();

    const locationsChannel = supabase
      .channel('dashboard-locations')
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'location_events',
        filter: `company_id=eq.${userCompanyId}`
      }, () => fetchDashboardData())
      .subscribe();

    return () => {
      supabase.removeChannel(sessionsChannel);
      supabase.removeChannel(locationsChannel);
    };
  }, [userCompanyId, totalWorkersCount, workers, reloadKey]);

  const currency = getCurrencySymbol(userCompanyCountry);
  const isOwner = userRole === 'owner';

  // Open sessions running much longer than a shift: the worker probably forgot to check out.
  const forgottenCheckouts = useMemo(
    () => stats.activeSessions
      .filter(s => moment().diff(moment(s.start_time), 'hours') >= FORGOTTEN_CHECKOUT_HOURS)
      .sort((a, b) => moment(a.start_time).valueOf() - moment(b.start_time).valueOf()),
    [stats.activeSessions]
  );
  // Only owners can set hourly rates.
  const missingRateWorkers = useMemo(
    () => (isOwner ? workers.filter(w => stats.missingRateWorkerIds.includes(w.id)) : []),
    [isOwner, workers, stats.missingRateWorkerIds]
  );

  const tomorrow = moment().add(1, 'day');
  const payrollMonth = moment().date() <= PAYROLL_PREVIOUS_MONTH_UNTIL_DAY
    ? moment().subtract(1, 'month')
    : moment();

  const openCorrection = (session: any) => {
    setQuickPick(null);
    router.push({
      pathname: '/(manager)/corrections',
      params: {
        workerId: session.worker_id,
        sessionId: session.id,
        date: moment(session.start_time).format('YYYY-MM-DD'),
      },
    });
  };

  const handleForgottenCheckouts = () => {
    if (forgottenCheckouts.length === 1) openCorrection(forgottenCheckouts[0]);
    else setQuickPick('checkouts');
  };

  const handleMissingRates = () => {
    if (missingRateWorkers.length === 1) {
      setRateWorker({ id: missingRateWorkers[0].id, name: missingRateWorkers[0].full_name });
    } else {
      setQuickPick('rates');
    }
  };

  const pickItems: QuickPickItem[] = quickPick === 'checkouts'
    ? forgottenCheckouts.map(s => {
        const worker = workers.find(w => w.id === s.worker_id);
        const hours = moment().diff(moment(s.start_time), 'hours');
        return {
          id: s.id,
          title: worker?.full_name || (s.employees as any)?.full_name || t('manager.dashboard.workerFallback'),
          subtitle: `${moment(s.start_time).format('ddd D MMM, HH:mm')} · ${hours}h`,
          avatarUrl: worker?.avatar_url,
        };
      })
    : missingRateWorkers.map(w => ({
        id: w.id,
        title: w.full_name,
        subtitle: w.employee_number ? `#${w.employee_number}` : undefined,
        avatarUrl: w.avatar_url,
      }));

  const handlePick = (id: string) => {
    if (quickPick === 'checkouts') {
      const session = forgottenCheckouts.find(s => s.id === id);
      if (session) openCorrection(session);
      return;
    }
    const worker = workers.find(w => w.id === id);
    if (!worker) return;
    setQuickPick(null);
    setRateWorker({ id: worker.id, name: worker.full_name });
  };

  const attentionItems = [
    forgottenCheckouts.length > 0 && {
      key: 'checkouts',
      icon: 'alarm-outline' as const,
      title: t('manager.dashboard.qaOpenSessions'),
      subtitle: t('manager.dashboard.qaOpenSessionsSub', { hours: FORGOTTEN_CHECKOUT_HOURS }),
      count: forgottenCheckouts.length,
      onPress: handleForgottenCheckouts,
    },
    missingRateWorkers.length > 0 && {
      key: 'rates',
      icon: 'cash-outline' as const,
      title: t('manager.dashboard.qaMissingRates'),
      subtitle: t('manager.dashboard.qaMissingRatesSub'),
      count: missingRateWorkers.length,
      onPress: handleMissingRates,
    },
  ].filter(Boolean) as { key: string; icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; count: number; onPress: () => void }[];

  const actionTiles: { key: string; icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; onPress: () => void }[] = [
    {
      key: 'plan',
      icon: 'calendar-outline',
      title: t('manager.dashboard.qaPlanTomorrow'),
      subtitle: tomorrow.format('dddd, D MMM'),
      onPress: () => router.push({ pathname: '/(manager)/worker-assignments', params: { date: tomorrow.format('YYYY-MM-DD') } }),
    },
    {
      key: 'timeOff',
      icon: 'medkit-outline',
      title: t('manager.dashboard.qaTimeOff'),
      subtitle: t('manager.dashboard.qaTimeOffSub'),
      onPress: () => router.push('/(manager)/time-off'),
    },
    {
      key: 'payroll',
      icon: 'wallet-outline',
      title: t('manager.dashboard.qaPayroll'),
      subtitle: payrollMonth.format('MMMM YYYY'),
      onPress: () => router.push({
        pathname: '/(manager)/reports/payroll-report',
        params: { year: String(payrollMonth.year()), month: String(payrollMonth.month() + 1) },
      }),
    },
    {
      key: 'invite',
      icon: 'person-add-outline',
      title: t('manager.dashboard.qaInvite'),
      subtitle: t('manager.dashboard.qaInviteSub'),
      onPress: () => router.push({ pathname: '/(manager)/employees', params: { invite: '1' } }),
    },
  ];

  if (isAuthLoading || isLoadingStats) {
    // The real layout with gray placeholders, so the page appears at once instead of a spinner.
    const rows = (count: number, withAvatar = false) =>
      Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.skeletonRow}>
          {withAvatar && <SkeletonBlock width={32} height={32} radius={16} />}
          <View style={{ flex: 1, gap: 6 }}>
            <SkeletonBlock width={i % 2 === 0 ? '60%' : '45%'} height={13} />
            <SkeletonBlock width={i % 2 === 0 ? '35%' : '50%'} height={11} />
          </View>
        </View>
      ));
    const sectionCard = (titleKey: string, body: React.ReactNode) => (
      <Card style={styles.sectionCard}>
        <Text style={styles.sectionTitle} fontType="bold">{t(titleKey)}</Text>
        {body}
      </Card>
    );

    return (
      <AnimatedScreen>
        <SkeletonGroup>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.pageHeader}>
              <Text style={styles.pageTitle} fontType="bold">{t('manager.dashboard.title')}</Text>
              {userCompanyName
                ? <Text style={styles.pageSubtitle}>{userCompanyName}</Text>
                : <SkeletonBlock width={160} height={18} />}
            </View>

            {sectionCard('manager.dashboard.quickActions', (
              <View style={styles.quickActionsGrid}>
                {[0, 1, 2, 3].map(i => (
                  <View key={i} style={[styles.quickActionTile, { gap: 8 }]}>
                    <SkeletonBlock width={36} height={36} radius={theme.radius.md} />
                    <SkeletonBlock width="70%" height={13} />
                    <SkeletonBlock width="50%" height={11} />
                  </View>
                ))}
              </View>
            ))}

            <View style={styles.dashboardContent}>
              <View style={styles.column}>
                {sectionCard('manager.dashboard.overview', (
                  <View style={styles.summaryCardsContainer}>
                    {[0, 1, 2].map(i => (
                      <View key={i} style={[styles.summaryCard, { gap: 8 }]}>
                        <SkeletonBlock width={40} height={22} />
                        <SkeletonBlock width="70%" height={11} />
                      </View>
                    ))}
                  </View>
                ))}
                {sectionCard('manager.dashboard.todaySchedule', rows(3))}
                {sectionCard('manager.dashboard.workersCurrentlyOnline', rows(4, true))}
                {sectionCard('manager.dashboard.financialTitle', (
                  <View style={styles.financialRow}>
                    <View style={{ flex: 1, gap: 8 }}>
                      <SkeletonBlock width="50%" height={11} />
                      <SkeletonBlock width="40%" height={22} />
                    </View>
                    <View style={{ flex: 1, gap: 8, alignItems: 'flex-end' }}>
                      <SkeletonBlock width="50%" height={11} />
                      <SkeletonBlock width="40%" height={22} />
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.column}>
                {sectionCard('manager.dashboard.notYetClockedIn', (
                  <View style={styles.idleWorkersList}>
                    {[90, 120, 80, 110].map((w, i) => <SkeletonBlock key={i} width={w} height={28} radius={theme.radius.pill} />)}
                  </View>
                ))}
                {sectionCard('manager.dashboard.liveActivityFeed', rows(5, true))}
                {sectionCard('manager.dashboard.topWorkers', rows(3))}
              </View>
            </View>
          </ScrollView>
        </SkeletonGroup>
      </AnimatedScreen>
    );
  }

  return (
    <AnimatedScreen>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} fontType="bold">{t('manager.dashboard.title')}</Text>
          <Text style={styles.pageSubtitle}>{userCompanyName}</Text>
        </View>

        {/* Quick actions: things that need fixing first, then the everyday tasks */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.quickActions')}</Text>

          {attentionItems.length > 0 && (
            <View style={styles.attentionList}>
              {attentionItems.map(item => (
                <Pressable
                  key={item.key}
                  onPress={item.onPress}
                  style={(state: any) => [
                    styles.attentionRow,
                    state.hovered && styles.attentionRowHovered,
                    state.pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.attentionIcon}>
                    <Ionicons name={item.icon} size={20} color={theme.colors.primary} />
                  </View>
                  <View style={styles.attentionText}>
                    <Text style={styles.attentionTitle} fontType="bold">{item.title}</Text>
                    <Text style={styles.attentionSubtitle} numberOfLines={2}>{item.subtitle}</Text>
                  </View>
                  <View style={styles.countPill}>
                    <Text style={styles.countPillText} fontType="bold">{item.count}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.colors.disabledText} />
                </Pressable>
              ))}
            </View>
          )}

          <View style={styles.quickActionsGrid}>
            {actionTiles.map(tile => (
              <Pressable
                key={tile.key}
                onPress={tile.onPress}
                style={(state: any) => [
                  styles.quickActionTile,
                  state.hovered && styles.quickActionTileHovered,
                  state.pressed && styles.pressed,
                ]}
              >
                <View style={styles.quickActionIcon}>
                  <Ionicons name={tile.icon} size={20} color={theme.colors.primary} />
                </View>
                <Text style={styles.quickActionTitle} fontType="bold" numberOfLines={1}>{tile.title}</Text>
                <Text style={styles.quickActionSubtitle} numberOfLines={1}>{tile.subtitle}</Text>
              </Pressable>
            ))}
          </View>
        </Card>

        <View style={styles.dashboardContent}>
          <View style={styles.column}>
            {/* 1. Overview Cards */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.overview')}</Text>
              <View style={styles.summaryCardsContainer}>
                <Card style={styles.summaryCard}>
                  <Text style={styles.summaryValue} fontType="bold">{totalWorkersCount}</Text>
                  <Text style={styles.summaryLabel}>{t('manager.dashboard.totalWorkers')}</Text>
                </Card>
                <Card style={styles.summaryCard}>
                  <Text style={styles.summaryValue} fontType="bold">{stats.workersOnline}</Text>
                  <Text style={styles.summaryLabel}>{t('manager.dashboard.workersOnline')}</Text>
                </Card>
                <Card style={styles.summaryCard}>
                  <Text style={styles.summaryValue} fontType="bold">{stats.totalHoursToday}h</Text>
                  <Text style={styles.summaryLabel}>{t('manager.dashboard.hoursToday')}</Text>
                </Card>
              </View>
            </Card>

            {/* 2. Today's Project Schedule */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.todaySchedule')}</Text>
              <View style={styles.statsGrid}>
                <View style={styles.statBox}>
                  <Text style={styles.statValue} fontType="bold">{stats.plannedProjectsCount} / {stats.totalProjectsCount}</Text>
                  <Text style={styles.statLabel}>{t('manager.dashboard.projectsPlanned')}</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statValue} fontType="bold">{stats.unassignedCount}</Text>
                  <Text style={styles.statLabel}>{t('manager.dashboard.unassignedWorkers')}</Text>
                </View>
              </View>

              {stats.plannedProjects.length > 0 && (
                <View style={styles.projectListContainer}>
                  <Text style={styles.projectListTitle} fontType="bold">{t('manager.dashboard.scheduledProjects')}</Text>
                  {stats.plannedProjects.map(project => (
                    <TouchableOpacity 
                      key={project.id} 
                      style={styles.projectListItem}
                      onPress={() => router.push(`/(manager)/projects/${project.id}`)}
                    >
                      <View style={styles.projectListIcon}>
                        <Ionicons name="business-outline" size={18} color={theme.colors.primary} />
                      </View>
                      <View style={styles.projectListInfo}>
                        <Text style={styles.projectListName} fontType="medium">{project.name}</Text>
                        {project.address && (
                          <Text style={styles.projectListAddress} numberOfLines={1}>{project.address}</Text>
                        )}
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={theme.colors.disabledText} />
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Button
                title={t('manager.dashboard.manageAssignments')}
                onPress={() => router.push('/(manager)/worker-assignments')}
                type="outline"
                style={styles.outlineButton}
              />
            </Card>

            {/* 3. Active Workers List */}
            <Card style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.workersCurrentlyOnline')}</Text>
                <Ionicons name="radio-button-on" size={16} color={theme.colors.success} />
              </View>
              {stats.activeSessions.length === 0 ? (
                <Text style={styles.emptyText}>{t('manager.dashboard.noWorkersOnline')}</Text>
              ) : (
                stats.activeSessions.map(session => (
                  <View key={session.id} style={styles.workerItem}>
                    <View style={styles.workerInfo}>
                      <Text style={styles.workerName} fontType="medium">
                        {(session.employees as any)?.full_name || t('manager.dashboard.workerFallback')}
                      </Text>
                      <Text style={styles.workerStatus}>
                        {(() => {
                          const assignment = Array.isArray(session.worker_assignments) ? session.worker_assignments[0] : session.worker_assignments;
                          const projectName = assignment?.ref_type === 'project'
                            ? (stats.allProjects[assignment.ref_id] || null)
                            : assignment?.ref_type === 'common_location'
                            ? (stats.allLocations[assignment.ref_id] || null)
                            : null;
                          const elapsed = moment().diff(moment(session.start_time), 'minutes');
                          const elapsedStr = elapsed >= 60 ? `${Math.floor(elapsed/60)}h ${elapsed%60}m` : `${elapsed}m`;
                          return projectName ? `${projectName} · ${elapsedStr}` : `${moment(session.start_time).format('HH:mm')} · ${elapsedStr}`;
                        })()}
                      </Text>
                    </View>
                    <TouchableOpacity 
                      onPress={() => router.push({ pathname: '/(manager)/map-overview', params: { workerId: session.worker_id } })}
                      style={styles.iconButton}
                    >
                      <Ionicons name="locate-outline" size={20} color={theme.colors.primary} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </Card>

            {/* 4. Financial Snapshot */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.financialTitle')}</Text>
              <View style={styles.financialRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.financialLabel}>{t('manager.dashboard.totalPayableHours')}</Text>
                  <Text style={styles.financialValue} fontType="bold">{stats.monthToDateHours}h</Text>
                </View>
                {/* Pay is owner-only; managers see hours. */}
                {isOwner && (
                <View style={{ flex: 1, alignItems: 'flex-end' }}>
                  <Text style={styles.financialLabel}>{t('manager.dashboard.estPayroll')}</Text>
                  {stats.monthToDatePay !== null ? (
                    <Text style={[styles.financialValue, { color: theme.colors.success }]} fontType="bold">
                      {currency}{stats.monthToDatePay.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                  ) : (
                    <Text style={[styles.financialValue, { color: theme.colors.disabledText, fontSize: theme.fontSizes.md, textAlign: 'right' }]} fontType="regular">
                      {t('manager.dashboard.setRatesHint')}
                    </Text>
                  )}
                </View>
                )}
              </View>
              {isOwner && stats.monthToDatePay === null && (
                <Text style={styles.financialNote}>
                  {t('manager.dashboard.setRatesNote')}
                </Text>
              )}
            </Card>
          </View>

          <View style={styles.column}>
            {/* 5. Workers Not Yet Clocked In */}
            <Card style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.notYetClockedIn')}</Text>
                <TouchableOpacity onPress={() => router.push('/(manager)/worker-assignments')}>
                  <Text style={{ fontSize: theme.fontSizes.sm, color: theme.colors.primary }}>{t('manager.dashboard.viewSchedule')}</Text>
                </TouchableOpacity>
              </View>
              {(() => {
                const onlineIds = new Set(stats.activeSessions.map((s: any) => s.worker_id));
                const notClockedIn = workers.filter(w => !onlineIds.has(w.id));
                if (notClockedIn.length === 0) {
                  return <Text style={styles.emptyText}>{t('manager.dashboard.allClockedIn')}</Text>;
                }
                return (
                  <View>
                    {notClockedIn.slice(0, 8).map(w => (
                      <View key={w.id} style={styles.workerItem}>
                        <View style={styles.workerInfo}>
                          <Text style={styles.workerName} fontType="medium">{w.full_name}</Text>
                        </View>
                        <Ionicons name="time-outline" size={16} color={theme.colors.disabledText} />
                      </View>
                    ))}
                    {notClockedIn.length > 8 && (
                      <Text style={{ fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 4 }}>
                        {t('manager.dashboard.moreWorkers', { count: notClockedIn.length - 8 })}
                      </Text>
                    )}
                  </View>
                );
              })()}
            </Card>

            {/* 6. Real-time Activity Feed */}
            <Card style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.liveActivityFeed')}</Text>
                <View style={styles.todayBadge}>
                  <Text style={styles.todayBadgeText}>{t('manager.dashboard.today')}</Text>
                </View>
              </View>
              {activities.length === 0 ? (
                <Text style={styles.emptyText}>{t('manager.dashboard.noActivityToday')}</Text>
              ) : (
                activities.map(activity => {
                  const isCheckIn = activity.type === 'work_session' && activity.event.includes(t('manager.dashboard.checkedIn'));
                  const isCheckOut = activity.type === 'work_session' && activity.event.includes(t('manager.dashboard.checkedOut'));
                  const isEntered = activity.type === 'location_event' && activity.event.includes(t('manager.dashboard.entered'));
                  const isExited = activity.type === 'location_event' && activity.event.includes(t('manager.dashboard.exited'));
                  
                  return (
                    <View key={activity.id} style={styles.activityItem}>
                      <View style={styles.activityIconContainer}>
                        <Ionicons
                          name={
                            isCheckIn ? 'time' :
                            isCheckOut ? 'time-outline' :
                            isEntered ? 'enter-outline' :
                            isExited ? 'exit-outline' :
                            'location-outline'
                          }
                          size={18}
                          color={
                            isCheckIn ? theme.colors.primary :
                            isCheckOut ? theme.colors.primary :
                            isEntered ? theme.colors.success :
                            isExited ? theme.colors.danger :
                            theme.colors.primary
                          }
                        />
                      </View>
                      <View style={styles.activityContent}>
                        <Text style={styles.activityText}>{activity.event}</Text>
                        <Text style={styles.activityTime}>{activity.time}</Text>
                      </View>
                    </View>
                  );
                })
              )}
            </Card>

            {/* 7. Worker Utilization - Monthly */}
            <Card style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.dashboard.topWorkers')} ({stats.currentMonthYear})</Text>
                <Ionicons name="trophy-outline" size={18} color={theme.colors.secondary} />
              </View>
              {stats.topWorkers.length === 0 ? (
                <Text style={styles.emptyText}>{t('manager.dashboard.noHoursThisMonth')}</Text>
              ) : (
                stats.topWorkers.map((worker, index) => (
                  <View key={index} style={styles.utilizationRow}>
                    <View style={styles.utilizationInfo}>
                      <Text style={styles.workerName} fontType="medium">{worker.name}</Text>
                      <View style={styles.utilizationBarBg}>
                        <View style={[styles.utilizationBarFill, { width: `${Math.min((worker.hours / 160) * 100, 100)}%` }]} />
                      </View>
                    </View>
                    <Text style={styles.utilizationValue} fontType="bold">{worker.hours}h</Text>
                  </View>
                ))
              )}
            </Card>
          </View>
        </View>
      </ScrollView>

      <QuickPickModal
        visible={quickPick !== null}
        title={quickPick === 'checkouts' ? t('manager.dashboard.qaOpenSessions') : t('manager.dashboard.qaPickWorker')}
        subtitle={
          quickPick === 'checkouts' ? t('manager.dashboard.qaOpenSessionsSub', { hours: FORGOTTEN_CHECKOUT_HOURS })
          : quickPick === 'rates' ? t('manager.dashboard.qaMissingRatesSub')
          : undefined
        }
        items={pickItems}
        onSelect={handlePick}
        onClose={() => setQuickPick(null)}
        searchPlaceholder={t('manager.dashboard.qaSearchWorkers')}
        emptyText={workers.length === 0 ? t('manager.dashboard.noWorkers') : t('manager.dashboard.qaNoResults')}
      />

      {rateWorker && userCompanyId && (
        <HourlyRateModal
          visible
          onClose={() => { setRateWorker(null); setReloadKey(k => k + 1); }}
          employeeId={rateWorker.id}
          companyId={userCompanyId}
          employeeName={rateWorker.name}
        />
      )}
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: theme.spacing(4),
    ...Platform.select({
      web: {
        maxWidth: 1400,
        alignSelf: 'center',
        paddingHorizontal: theme.spacing(4),
      },
    }),
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  pageHeader: {
    paddingVertical: theme.spacing(4),
    paddingHorizontal: theme.spacing(2),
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
  dashboardContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: -theme.spacing(2),
  },
  column: {
    width: '100%',
    paddingHorizontal: theme.spacing(2),
    ...Platform.select({
      web: {
        width: '50%',
      },
    }),
  },
  sectionCard: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  sectionTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(2),
  },
  summaryCardsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
  },
  summaryCard: {
    flex: 1,
    padding: theme.spacing(2),
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.background,
  },
  summaryValue: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.primary,
  },
  summaryLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textAlign: 'center',
    marginTop: 4,
  },
  workerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    justifyContent: 'space-between',
  },
  workerInfo: {
    flex: 1,
  },
  workerName: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  workerStatus: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  iconButton: {
    padding: theme.spacing(1),
  },
  activityItem: {
    flexDirection: 'row',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  activityIconContainer: {
    width: 32,
    alignItems: 'center',
    paddingTop: 2,
  },
  activityContent: {
    flex: 1,
    marginLeft: theme.spacing(1),
  },
  activityText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  activityTime: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
    marginTop: 2,
  },
  emptyText: {
    textAlign: 'center',
    color: theme.colors.disabledText,
    paddingVertical: theme.spacing(2),
  },
  billingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1),
  },
  billingLabel: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  billingValue: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: 4,
    marginBottom: theme.spacing(2),
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  manageSubscriptionButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    height: 48,
  },
  manageSubscriptionButtonText: {
    color: 'white',
  },
  outlineButton: {
    marginTop: theme.spacing(2),
  },
  quickActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
  },
  quickActionTile: {
    flexGrow: 1,
    flexBasis: 140,
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: theme.spacing(2),
    alignItems: 'flex-start',
  },
  quickActionTileHovered: {
    borderColor: theme.colors.borderColor,
  },
  quickActionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing(1.5),
  },
  quickActionTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  quickActionSubtitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  pressed: {
    opacity: 0.7,
  },
  attentionList: {
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  attentionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.lg,
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
  },
  attentionRowHovered: {
    borderColor: theme.colors.borderColor,
  },
  attentionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  attentionText: {
    flex: 1,
  },
  attentionTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  attentionSubtitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  countPill: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: theme.spacing(1),
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  countPillText: {
    fontSize: theme.fontSizes.sm,
    color: '#FFFFFF',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: theme.spacing(2),
  },
  statBox: {
    flex: 1,
    backgroundColor: theme.colors.background,
    padding: theme.spacing(2),
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  statValue: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.primary,
  },
  statLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  financialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  financialLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: 4,
  },
  financialValue: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
  },
  financialNote: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
    marginTop: theme.spacing(1),
    paddingRight: theme.spacing(1),
    fontStyle: 'italic',
  },
  mapPreviewPlaceholder: {
    height: 150,
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  mapOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.3)',
    zIndex: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapOverlayText: {
    color: 'white',
    fontSize: theme.fontSizes.sm,
    fontWeight: 'bold',
    marginTop: 4,
  },
  mapGridLines: {
    flex: 1,
    padding: 10,
  },
  gridLineH: {
    height: 1,
    backgroundColor: 'rgba(0,0,0,0.05)',
    marginVertical: 25,
  },
  gridLineV: {
    position: 'absolute',
    width: 1,
    backgroundColor: 'rgba(0,0,0,0.05)',
    top: 0,
    bottom: 0,
    left: 0, // This is just a base, we use a loop in JSX
  },
  mapDot: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: 'white',
  },
  utilizationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing(1.5),
  },
  utilizationInfo: {
    flex: 1,
    marginRight: theme.spacing(2),
  },
  utilizationBarBg: {
    height: 6,
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: 3,
    marginTop: 4,
    overflow: 'hidden',
  },
  utilizationBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  utilizationValue: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  idleWorkersList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  },
  idleBadge: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.5),
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  idleBadgeText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
  },
  projectListContainer: {
    marginTop: theme.spacing(2),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    paddingTop: theme.spacing(2),
  },
  projectListTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1.5),
  },
  projectListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1),
    marginBottom: theme.spacing(0.5),
  },
  projectListIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing(1.5),
  },
  projectListInfo: {
    flex: 1,
  },
  projectListName: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
  },
  projectListAddress: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
    marginTop: 2,
  },
  todayBadge: {
    backgroundColor: theme.colors.primary + '15',
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.5),
    borderRadius: theme.radius.pill,
  },
  todayBadgeText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
});
