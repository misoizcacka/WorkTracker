import React from 'react';
import { View, StyleSheet, ScrollView, Pressable, useWindowDimensions, Platform } from 'react-native';
import { Text } from '~/components/Themed';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { theme } from '../../../theme';
import { useTranslation } from 'react-i18next';

export default function ReportsHub() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // Two columns on tablets, four on wide screens (one row for the four reports).
  const columns = width >= 1280 ? 4 : width >= 768 ? 2 : 1;
  const { t } = useTranslation();

  const reports = [
    {
      title: t('manager.reports.payrollSummaryTitle'),
      description: t('manager.reports.payrollSummaryDesc'),
      icon: 'cash-outline',
      path: 'payroll-report',
      comingSoon: false,
    },
    {
      title: t('manager.reports.projectLaborTitle'),
      description: t('manager.reports.projectLaborDesc'),
      icon: 'briefcase-outline',
      path: 'project-labor-report',
      comingSoon: false,
    },
    {
      title: t('manager.reports.dailyDetailedTitle'),
      description: t('manager.reports.dailyDetailedDesc'),
      icon: 'analytics-outline',
      path: 'daily-detailed-report',
      comingSoon: false,
    },
    {
      title: t('manager.reports.workerTimesheetTitle'),
      description: t('manager.reports.workerTimesheetDesc'),
      icon: 'person-outline',
      path: 'worker-timesheet',
      comingSoon: false,
    },
  ];

  const handlePress = (path: string) => {
    router.push(`/reports/${path}`);
  };

  return (
    <AnimatedScreen>
      <View style={styles.pageHeader}>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.title')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.reports.subtitle')}</Text>
      </View>
      {/* Report cards sit directly on the gray page, like the project cards. */}
      <ScrollView style={styles.page} contentContainerStyle={styles.pageContent} showsVerticalScrollIndicator={false}>
        <View style={[styles.grid, { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } as any]}>
          {reports.map((report) => (
            <View key={report.path} style={Platform.OS !== 'web' ? { width: `${100 / columns}%` as any, padding: theme.spacing(1) } : undefined}>
              <Pressable
                onPress={() => !report.comingSoon && handlePress(report.path)}
                disabled={report.comingSoon}
                style={(state: any) => [
                  styles.reportCard,
                  state.hovered && !report.comingSoon && styles.reportCardHovered,
                  report.comingSoon && styles.reportCardDisabled,
                ]}
              >
                <View style={styles.cardTop}>
                  <View style={styles.iconTile}>
                    <Ionicons name={report.icon as any} size={22} color={report.comingSoon ? theme.colors.disabledText : theme.colors.primary} />
                  </View>
                  {report.comingSoon ? (
                    <View style={styles.comingSoonBadge}>
                      <Text style={styles.comingSoonText} fontType="medium">{t('manager.reports.comingSoon')}</Text>
                    </View>
                  ) : (
                    <Ionicons name="chevron-forward" size={18} color={theme.colors.disabledText} />
                  )}
                </View>
                <Text style={[styles.cardTitle, report.comingSoon && styles.cardTitleDisabled]} fontType="bold">{report.title}</Text>
                <Text style={styles.cardDescription}>{report.description}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>
    </AnimatedScreen>
  );
}

// Concentric corners: cards are radius.lg with spacing(2) padding, so the icon tile in the corner gets 24 - 16 = 8.
const ICON_TILE_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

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
  page: { flex: 1 },
  pageContent: { paddingHorizontal: theme.spacing(2), paddingBottom: theme.spacing(2) },
  grid: {
    ...Platform.select({
      web: { display: 'grid', gap: theme.spacing(2) } as any,
      native: { flexDirection: 'row', flexWrap: 'wrap', margin: -theme.spacing(1) },
    }),
  },
  reportCard: {
    height: '100%',
    padding: theme.spacing(2),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    ...Platform.select({
      web: { cursor: 'pointer', transition: 'border-color 0.15s ease, box-shadow 0.15s ease' } as any,
    }),
  },
  reportCardHovered: {
    borderColor: theme.colors.borderColor,
    ...Platform.select({ web: { boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)' } as any }),
  },
  reportCardDisabled: {
    opacity: 0.6,
    ...Platform.select({ web: { cursor: 'default' } as any }),
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(2),
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: ICON_TILE_RADIUS,
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  comingSoonBadge: {
    backgroundColor: theme.statusColors.neutralBackground,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  comingSoonText: { fontSize: theme.fontSizes.xs, color: theme.statusColors.neutralText },
  cardTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  cardTitleDisabled: { color: theme.colors.disabledText },
  cardDescription: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
});
