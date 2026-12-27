import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Platform, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import Toast from 'react-native-toast-message';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Text } from '~/components/Themed';
import AnimatedScreen from '~/components/AnimatedScreen';
import { Button } from '~/components/Button';
import UserAvatar from '~/components/UserAvatar';
import { SkeletonBlock, SkeletonGroup } from '~/components/Skeleton';
import { theme } from '~/theme';
import { useSession } from '~/context/AuthContext';
import { EmployeesContext } from '~/context/EmployeesContext';
import { AuditLogEntry, fetchAuditLog } from '~/services/privacySettings';

const PAGE_SIZE = 50;
const EXPORT_LIMIT = 5000;

// Concentric corners: the card is radius.lg with spacing(2) padding, so controls get 24 - 16 = 8.
const CARD_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

type ActionFilter = 'all' | 'route_replay.viewed' | 'settings.route_replay_changed';

/**
 * Owner-only page: who looked at or changed what. Entries are written by the database,
 * cannot be edited or deleted, and are kept for 12 months.
 */
export default function AccessLogPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const { userRole } = useSession()!;
  const { employees } = useContext(EmployeesContext)!;
  const isOwner = userRole === 'owner';

  const [month, setMonth] = useState(moment().startOf('month'));
  const [action, setAction] = useState<ActionFilter>('all');
  // Set by clicking a name in the table; shown as a removable chip in the toolbar.
  const [personId, setPersonId] = useState<string | null>(null);
  const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);

  const query = useMemo(() => ({
    from: month.clone().startOf('month').toISOString(),
    to: month.clone().add(1, 'month').startOf('month').toISOString(),
    action: action === 'all' ? null : action,
    workerId: personId,
  }), [month, action, personId]);

  const load = useCallback(async () => {
    if (!isOwner) return;
    setEntries(null);
    try {
      const rows = await fetchAuditLog({ ...query, offset: 0, limit: PAGE_SIZE });
      setEntries(rows);
      setHasMore(rows.length === PAGE_SIZE);
    } catch {
      setEntries([]);
      Toast.show({ type: 'error', text1: t('manager.privacySettings.loadFailed') });
    }
  }, [query, isOwner, t]);

  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    if (!entries || loadingMore) return;
    setLoadingMore(true);
    try {
      const rows = await fetchAuditLog({ ...query, offset: entries.length, limit: PAGE_SIZE });
      setEntries([...entries, ...rows]);
      setHasMore(rows.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  };

  const nameOf = (id: string | null) =>
    (id && employees.find(e => e.id === id)?.full_name) || t('manager.privacySettings.unknownPerson');
  const avatarOf = (id: string | null) => (id && employees.find(e => e.id === id)?.avatar_url) || null;

  const describe = (entry: AuditLogEntry) => {
    switch (entry.action) {
      case 'route_replay.viewed':
        return t('manager.accessLog.routeViewed', {
          date: entry.details?.date ? moment(entry.details.date).format('D MMM YYYY') : '',
        });
      case 'settings.route_replay_changed':
        return entry.details?.enabled ? t('manager.privacySettings.actionReplayOn') : t('manager.privacySettings.actionReplayOff');
      default:
        return entry.action;
    }
  };

  // CSV of everything matching the filters (web only; the manager app runs in the browser).
  const exportCsv = async () => {
    if (Platform.OS !== 'web') return;
    setExporting(true);
    try {
      const rows = await fetchAuditLog({ ...query, offset: 0, limit: EXPORT_LIMIT });
      const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
      const lines = [
        [t('manager.accessLog.colTime'), t('manager.accessLog.colWho'), t('manager.accessLog.colWhat'), t('manager.accessLog.colWorker')].map(cell).join(','),
        ...rows.map(r => [
          moment(r.created_at).format('YYYY-MM-DD HH:mm:ss'),
          nameOf(r.actor_id),
          describe(r),
          r.target_worker_id ? nameOf(r.target_worker_id) : '',
        ].map(cell).join(',')),
      ];
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `access-log-${month.format('YYYY-MM')}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      Toast.show({ type: 'error', text1: t('manager.privacySettings.loadFailed') });
    } finally {
      setExporting(false);
    }
  };

  // A name in the table; clicking it shows only entries where this person acted or was looked at.
  const personLink = (id: string) => (
    <Pressable
      onPress={() => setPersonId(id)}
      style={(state: any) => [styles.personCell, styles.personLink, state.hovered && styles.personLinkHovered]}
    >
      <UserAvatar avatarUrl={avatarOf(id)} size={28} />
      <Text style={styles.cellText} numberOfLines={1}>{nameOf(id)}</Text>
    </Pressable>
  );

  const actionOptions: { value: ActionFilter; label: string }[] = [
    { value: 'all', label: t('manager.accessLog.filterAll') },
    { value: 'route_replay.viewed', label: t('manager.accessLog.filterRouteViews') },
    { value: 'settings.route_replay_changed', label: t('manager.accessLog.filterSettings') },
  ];

  const header = (
    <View style={styles.pageHeader}>
      <Pressable onPress={() => router.push('/(manager)/account')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
        <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
        <Text style={styles.backLinkText} fontType="medium">{t('manager.accessLog.backToAccount')}</Text>
      </Pressable>
      <Text style={styles.pageTitle} fontType="bold">{t('manager.privacySettings.accessLogTitle')}</Text>
      <Text style={styles.pageSubtitle}>{t('manager.accessLog.subtitle')}</Text>
    </View>
  );

  if (!isOwner) {
    return (
      <AnimatedScreen>
        {header}
        <View style={[styles.card, styles.centered]}>
          <Ionicons name="lock-closed-outline" size={32} color={theme.colors.disabledText} />
          <Text style={styles.emptyText}>{t('manager.accessLog.ownerOnly')}</Text>
        </View>
      </AnimatedScreen>
    );
  }

  return (
    <AnimatedScreen>
      {header}
      <View style={styles.card}>
        <View style={styles.toolbar}>
          <View style={styles.filters}>
            <View style={styles.monthNavigator}>
              <TouchableOpacity style={styles.monthNavButton} onPress={() => setMonth(m => m.clone().subtract(1, 'month'))}>
                <Ionicons name="chevron-back" size={18} color={theme.colors.headingText} />
              </TouchableOpacity>
              <Text style={styles.monthText} fontType="bold">{month.format('MMMM YYYY')}</Text>
              <TouchableOpacity
                style={styles.monthNavButton}
                onPress={() => setMonth(m => m.clone().add(1, 'month'))}
                disabled={month.isSame(moment(), 'month')}
              >
                <Ionicons name="chevron-forward" size={18} color={month.isSame(moment(), 'month') ? theme.colors.disabledText : theme.colors.headingText} />
              </TouchableOpacity>
            </View>
            <View style={styles.segmented}>
              {actionOptions.map(option => {
                const isActive = option.value === action;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => setAction(option.value)}
                    style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
                  >
                    <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">{option.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            {personId ? (
              <View style={styles.personChip}>
                <UserAvatar avatarUrl={avatarOf(personId)} size={22} />
                <Text style={styles.personChipText} fontType="medium" numberOfLines={1}>{nameOf(personId)}</Text>
                <TouchableOpacity onPress={() => setPersonId(null)} hitSlop={8} accessibilityLabel={t('manager.accessLog.clearPerson')}>
                  <Ionicons name="close" size={16} color={theme.colors.primary} />
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.filterHint}>{t('manager.accessLog.clickNameHint')}</Text>
            )}
          </View>
          {Platform.OS === 'web' && (
            <Button
              type="outline"
              title={t('manager.accessLog.exportCsv')}
              onPress={exportCsv}
              loading={exporting}
              disabled={exporting || !entries || entries.length === 0}
              icon={<Ionicons name="download-outline" size={16} color={theme.colors.headingText} />}
            />
          )}
        </View>

        <View style={styles.tableHeader}>
          <Text style={[styles.headerCell, styles.colTime]} fontType="bold">{t('manager.accessLog.colTime')}</Text>
          <Text style={[styles.headerCell, styles.colPerson]} fontType="bold">{t('manager.accessLog.colWho')}</Text>
          <Text style={[styles.headerCell, styles.colWhat]} fontType="bold">{t('manager.accessLog.colWhat')}</Text>
          <Text style={[styles.headerCell, styles.colPerson]} fontType="bold">{t('manager.accessLog.colWorker')}</Text>
        </View>

        {entries === null ? (
          <SkeletonGroup>
            {[0, 1, 2, 3, 4, 5].map(i => (
              <View key={i} style={styles.row}>
                <View style={styles.colTime}><SkeletonBlock width={110} height={12} /></View>
                <View style={styles.colPerson}><SkeletonBlock width={120} height={12} /></View>
                <View style={styles.colWhat}><SkeletonBlock width={180} height={12} /></View>
                <View style={styles.colPerson}><SkeletonBlock width={120} height={12} /></View>
              </View>
            ))}
          </SkeletonGroup>
        ) : entries.length === 0 ? (
          <View style={styles.centered}>
            <Text style={styles.emptyText}>{t('manager.accessLog.noEntriesMonth')}</Text>
          </View>
        ) : (
          <ScrollView style={styles.flex}>
            {entries.map(entry => (
              <View key={entry.id} style={styles.row}>
                <Text style={[styles.cellText, styles.colTime]}>{moment(entry.created_at).format('D MMM, HH:mm')}</Text>
                <View style={styles.colPerson}>
                  {entry.actor_id ? personLink(entry.actor_id) : <Text style={[styles.cellText, styles.cellEmpty]}>{nameOf(null)}</Text>}
                </View>
                <Text style={[styles.cellText, styles.colWhat]} numberOfLines={2}>{describe(entry)}</Text>
                <View style={styles.colPerson}>
                  {entry.target_worker_id ? personLink(entry.target_worker_id) : <Text style={[styles.cellText, styles.cellEmpty]}>—</Text>}
                </View>
              </View>
            ))}
            {hasMore && (
              <View style={styles.loadMore}>
                <Button type="outline" size="sm" title={t('manager.accessLog.loadMore')} onPress={loadMore} loading={loadingMore} />
              </View>
            )}
          </ScrollView>
        )}
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  // One white card with toolbar and table, like the employees page.
  card: {
    flex: 1,
    marginHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
    padding: theme.spacing(2),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: theme.spacing(1.5), padding: theme.spacing(4) },
  emptyText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    zIndex: 10,
  },
  filters: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing(1.5), zIndex: 10 },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: theme.spacing(0.5),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: CARD_INNER_RADIUS,
  },
  monthNavButton: { padding: theme.spacing(1), borderRadius: theme.nestedRadius(CARD_INNER_RADIUS, theme.spacing(0.5)) },
  monthText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText, width: 140, textAlign: 'center' },
  segmented: {
    flexDirection: 'row',
    height: 40,
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: CARD_INNER_RADIUS,
  },
  segment: {
    paddingHorizontal: theme.spacing(1.5),
    justifyContent: 'center',
    borderRadius: theme.nestedRadius(CARD_INNER_RADIUS, 3),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
  personChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    height: 40,
    paddingLeft: 6,
    paddingRight: theme.spacing(1.5),
    maxWidth: 260,
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: CARD_INNER_RADIUS,
  },
  personChipText: { fontSize: theme.fontSizes.sm, color: theme.colors.primary, flexShrink: 1 },
  filterHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText },
  personLink: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingVertical: 2,
    paddingLeft: 2,
    paddingRight: theme.spacing(1),
    marginLeft: -2,
    borderRadius: theme.radius.pill,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  personLinkHovered: { backgroundColor: theme.colors.pageBackground },
  tableHeader: {
    flexDirection: 'row',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerCell: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: theme.spacing(1),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  colTime: { width: 130, paddingHorizontal: theme.spacing(1) },
  colPerson: { flex: 1.2, paddingHorizontal: theme.spacing(1) },
  colWhat: { flex: 2, paddingHorizontal: theme.spacing(1) },
  personCell: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  cellText: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText, flexShrink: 1 },
  cellEmpty: { color: theme.colors.disabledText },
  loadMore: { alignItems: 'center', paddingVertical: theme.spacing(2) },
});
