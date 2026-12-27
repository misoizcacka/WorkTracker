import React, { useState, useEffect, useMemo, useCallback } from "react";
import { View, StyleSheet, TouchableOpacity, ActivityIndicator, RefreshControl, ScrollView } from "react-native";
import { Text } from "../../components/Themed";
import AnimatedScreen from "../../components/AnimatedScreen";
import { theme } from "../../theme";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from '~/context/AuthContext';
import { useProjects } from '~/context/ProjectsContext';
import { useAssignments } from '~/context/AssignmentsContext';
import { fetchWorkSessionsByDateRange } from '../../services/workSessions';
import moment from 'moment';
import CustomMonthPicker from '../../components/time/CustomMonthPicker';

import { useTranslation } from 'react-i18next';

const FILTER_KEYS = ["filterYesterday", "filterLast7", "filterLast30", "filterThisMonth", "filterCustom"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

// Card radius.lg with spacing(2) padding: inner tiles follow the card's curve.
const CARD_PADDING = theme.spacing(2);
const INNER_RADIUS = theme.nestedRadius(theme.radius.lg, CARD_PADDING);

interface DailySummary {
  date: string;
  workedMinutes: number;
  breakMinutes: number;
  projects: string[];
  inProgress: boolean;
}

const formatHoursMinutes = (totalMinutes: number) => {
  const safe = Math.max(0, Math.round(totalMinutes));
  return `${Math.floor(safe / 60)}h ${safe % 60}m`;
};

export default function WorkerDashboardScreen() {
  const [selectedFilter, setSelectedFilter] = useState<FilterKey>("filterLast7");
  const { t } = useTranslation();
  const [dailySummaries, setDailySummaries] = useState<DailySummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [customDateRange, setCustomDateRange] = useState<{ startDate: Date; endDate: Date }>({
    startDate: moment().startOf('month').toDate(),
    endDate: moment().endOf('month').toDate(),
  });
  const [isMonthPickerVisible, setIsMonthPickerVisible] = useState(false);

  const { user, userCompanyName } = useSession()!;
  const { projects } = useProjects();
  const { commonLocations } = useAssignments();

  const range = useMemo(() => {
    const today = moment();
    switch (selectedFilter) {
      case "filterYesterday":
        return { start: today.clone().subtract(1, 'days').startOf('day'), end: today.clone().subtract(1, 'days').endOf('day') };
      case "filterLast7":
        return { start: today.clone().subtract(6, 'days').startOf('day'), end: today.clone().endOf('day') };
      case "filterLast30":
        return { start: today.clone().subtract(29, 'days').startOf('day'), end: today.clone().endOf('day') };
      case "filterThisMonth":
        return { start: today.clone().startOf('month'), end: today.clone().endOf('month') };
      case "filterCustom":
      default:
        return { start: moment(customDateRange.startDate), end: moment(customDateRange.endDate) };
    }
  }, [selectedFilter, customDateRange]);

  const fetchData = useCallback(async (isRefresh = false) => {
    if (!user?.id) return;

    if (isRefresh) setIsRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const sessions = await fetchWorkSessionsByDateRange(user.id, range.start.toISOString(), range.end.toISOString());

      // Same rules as the employer's timesheet: a session belongs to the day it started,
      // and worked time = duration - breaks + manager corrections.
      const byDate: Record<string, DailySummary> = {};
      sessions.forEach(session => {
        const start = moment(session.start_time);
        const inProgress = !session.end_time;
        const end = session.end_time ? moment(session.end_time) : moment();
        const breakMinutes = session.total_break_minutes || 0;
        const worked = end.diff(start, 'minutes') - breakMinutes + (session.correction_minutes || 0);

        let name = t('worker.projects.unnamedProject');
        const ref = session.worker_assignments;
        if (ref?.ref_type === 'project') {
          name = projects.find(p => p.id === ref.ref_id)?.name || name;
        } else if (ref?.ref_type === 'common_location') {
          name = commonLocations.find(l => l.id === ref.ref_id)?.name || t('worker.projects.unnamedLocation');
        }

        const date = start.format('YYYY-MM-DD');
        const day = byDate[date] || (byDate[date] = { date, workedMinutes: 0, breakMinutes: 0, projects: [], inProgress: false });
        day.workedMinutes += Math.max(0, worked);
        day.breakMinutes += breakMinutes;
        day.inProgress = day.inProgress || inProgress;
        if (!day.projects.includes(name)) day.projects.push(name);
      });

      setDailySummaries(Object.values(byDate).sort((a, b) => b.date.localeCompare(a.date)));
    } catch (err: any) {
      console.error("Error fetching work sessions:", err);
      setError(t('worker.dashboard.failedToLoad'));
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [range, user?.id, projects, commonLocations, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalMinutes = useMemo(() => dailySummaries.reduce((sum, day) => sum + day.workedMinutes, 0), [dailySummaries]);
  const avgMinutes = dailySummaries.length ? totalMinutes / dailySummaries.length : 0;

  const rangeText = range.start.isSame(range.end, 'day')
    ? range.start.format('ddd, D MMM YYYY')
    : `${range.start.format('D MMM')} – ${range.end.format('D MMM YYYY')}`;

  const filterLabel = (key: FilterKey) =>
    key === 'filterCustom' && selectedFilter === 'filterCustom'
      ? moment(customDateRange.startDate).format('MMMM YYYY')
      : t(`worker.dashboard.${key}`);

  const onFilterPress = (key: FilterKey) => {
    if (key === 'filterCustom') setIsMonthPickerVisible(true);
    else setSelectedFilter(key);
  };

  const handleMonthSelect = (startDate: Date, endDate: Date) => {
    setCustomDateRange({ startDate, endDate });
    setSelectedFilter('filterCustom');
  };

  const stats = [
    { key: 'total', value: formatHoursMinutes(totalMinutes), label: t('worker.dashboard.totalHours') },
    { key: 'avg', value: formatHoursMinutes(avgMinutes), label: t('worker.dashboard.avgDaily') },
    { key: 'days', value: String(dailySummaries.length), label: t('worker.dashboard.daysWorked') },
  ];

  return (
    <AnimatedScreen>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={() => fetchData(true)} colors={[theme.colors.primary]} />
        }
      >
        <View style={styles.header}>
          <Text style={styles.headerTitle} fontType="bold">{t('worker.dashboard.title')}</Text>
          {!!userCompanyName && <Text style={styles.headerSubtitle}>{userCompanyName}</Text>}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filterScroll}
          contentContainerStyle={styles.filterContent}
        >
          {FILTER_KEYS.map((key) => {
            const selected = selectedFilter === key;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.filterPill, selected && styles.filterPillActive]}
                onPress={() => onFilterPress(key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterLabel, selected && styles.filterLabelActive]} fontType={selected ? 'bold' : 'regular'}>
                  {filterLabel(key)}
                </Text>
                {key === 'filterCustom' && (
                  <Ionicons name="chevron-down" size={14} color={theme.colors.headingText} />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.card}>
          <Text style={styles.rangeText}>{rangeText}</Text>
          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color={theme.colors.errorText} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : (
            <View style={styles.statsRow}>
              {stats.map(stat => (
                <View key={stat.key} style={styles.statTile}>
                  <Text style={styles.statValue} fontType="bold" numberOfLines={1} adjustsFontSizeToFit>{stat.value}</Text>
                  <Text style={styles.statLabel} numberOfLines={2}>{stat.label}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={styles.note}>{t('worker.dashboard.hoursNote')}</Text>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} fontType="bold">{t('worker.dashboard.workHistory')}</Text>
          {loading && <ActivityIndicator size="small" color={theme.colors.primary} />}
        </View>

        {dailySummaries.length > 0 ? (
          <View style={styles.listCard}>
            {dailySummaries.map((day, index) => (
              <View key={day.date} style={[styles.dayRow, index > 0 && styles.dayRowDivider]}>
                <View style={styles.dayInfo}>
                  <Text style={styles.dayDate} fontType="bold">{moment(day.date).format('ddd, D MMM')}</Text>
                  <Text style={styles.dayProjects} numberOfLines={1}>{day.projects.join(', ')}</Text>
                </View>
                <View style={styles.dayRight}>
                  <Text style={styles.dayHours} fontType="bold">{formatHoursMinutes(day.workedMinutes)}</Text>
                  {day.inProgress ? (
                    <View style={styles.inProgressPill}>
                      <Text style={styles.inProgressText} fontType="medium">{t('worker.dashboard.inProgress')}</Text>
                    </View>
                  ) : day.breakMinutes > 0 ? (
                    <Text style={styles.dayBreak}>{t('worker.dashboard.breakValue', { value: day.breakMinutes })}</Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ) : !loading && !error ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconWrap}>
              <Ionicons name="document-text-outline" size={32} color={theme.colors.disabledText} />
            </View>
            <Text style={styles.emptyText}>{t('worker.dashboard.noHistory')}</Text>
          </View>
        ) : null}
      </ScrollView>

      <CustomMonthPicker
        isVisible={isMonthPickerVisible}
        onClose={() => setIsMonthPickerVisible(false)}
        initialDate={customDateRange.startDate}
        onMonthSelect={handleMonthSelect}
      />
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  scrollContent: {
    padding: theme.spacing(3),
  },
  header: {
    marginBottom: theme.spacing(2),
  },
  headerTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
  },
  headerSubtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 4,
  },
  filterScroll: {
    marginHorizontal: -theme.spacing(3),
    marginBottom: theme.spacing(2),
    flexGrow: 0,
  },
  filterContent: {
    paddingHorizontal: theme.spacing(3),
    gap: theme.spacing(1),
  },
  // Choice buttons: white with the outline; the selected one is primaryMuted.
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1),
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  filterPillActive: {
    backgroundColor: theme.colors.primaryMuted,
    borderColor: theme.colors.primaryMuted,
  },
  filterLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  filterLabelActive: {
    color: theme.colors.headingText,
  },
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: CARD_PADDING,
    marginBottom: theme.spacing(3),
  },
  rangeText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(1.5),
  },
  statsRow: {
    flexDirection: 'row',
    gap: theme.spacing(1),
  },
  statTile: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
    borderRadius: INNER_RADIUS,
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1),
  },
  statValue: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  statLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  note: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.iconColor,
    marginTop: theme.spacing(1.5),
    lineHeight: 16,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.errorBackground,
    borderRadius: INNER_RADIUS,
    padding: theme.spacing(1.5),
  },
  errorText: {
    flex: 1,
    color: theme.colors.errorText,
    fontSize: theme.fontSizes.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1.5),
  },
  sectionTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  // One white card with the days as rows, like the tables on the manager pages.
  listCard: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    paddingHorizontal: CARD_PADDING,
  },
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.75),
    gap: theme.spacing(2),
  },
  dayRowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  dayInfo: {
    flex: 1,
  },
  dayDate: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    textTransform: 'capitalize',
  },
  dayProjects: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  dayRight: {
    alignItems: 'flex-end',
  },
  dayHours: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  dayBreak: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.iconColor,
    marginTop: 2,
  },
  inProgressPill: {
    backgroundColor: theme.statusColors.successBackground,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.radius.pill,
    marginTop: 4,
  },
  inProgressText: {
    color: theme.statusColors.successText,
    fontSize: theme.fontSizes.xs,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: theme.spacing(4),
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  emptyText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    textAlign: 'center',
  },
});
