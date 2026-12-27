import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, Platform, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { Text } from './Themed';
import { Card } from './Card';
import { Button } from './Button';
import { theme } from '../theme';
import { fetchRouteReplayEnabled, setRouteReplayEnabled } from '../services/privacySettings';

// Section cards on the account page are radius.xl with spacing(3) padding: 40 - 24 = 16.
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));

interface Props {
  companyId: string | null | undefined;
  isOwner: boolean;
}

/**
 * Account page section: the route replay switch (owner only) and a link to the access log page.
 * Managers see the current state but cannot change it.
 */
export function PrivacySettingsCard({ companyId, isOwner }: Props) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!companyId) return;
    fetchRouteReplayEnabled(companyId).then(setEnabled).catch(() => setEnabled(false));
  }, [companyId]);

  const change = async (next: boolean) => {
    if (!isOwner || saving || next === enabled) return;
    setSaving(true);
    try {
      setEnabled(await setRouteReplayEnabled(next));
      Toast.show({ type: 'success', text1: next ? t('manager.privacySettings.replayTurnedOn') : t('manager.privacySettings.replayTurnedOff') });
    } catch {
      Toast.show({ type: 'error', text1: t('manager.privacySettings.updateFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card style={styles.card}>
      <Text style={styles.title} fontType="bold">{t('manager.privacySettings.title')}</Text>

      <View style={styles.settingHeader}>
        <Text style={styles.settingTitle} fontType="medium">{t('manager.privacySettings.routeReplayTitle')}</Text>
        {enabled === null ? (
          <ActivityIndicator size="small" color={theme.colors.primary} />
        ) : (
          <View style={[styles.segmented, !isOwner && styles.segmentedReadOnly]}>
            {[false, true].map(value => {
              const isActive = enabled === value;
              return (
                <Pressable
                  key={String(value)}
                  disabled={!isOwner || saving}
                  onPress={() => change(value)}
                  style={(state: any) => [styles.segment, state.hovered && !isActive && isOwner && styles.segmentHovered, isActive && styles.segmentActive]}
                >
                  <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">
                    {value ? t('manager.privacySettings.on') : t('manager.privacySettings.off')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
      <Text style={styles.description}>{t('manager.privacySettings.routeReplayDesc')}</Text>
      {!isOwner && <Text style={styles.ownerOnly}>{t('manager.privacySettings.ownerOnly')}</Text>}

      {isOwner && (
        <>
          <View style={styles.divider} />
          <Text style={styles.settingTitle} fontType="medium">{t('manager.privacySettings.accessLogTitle')}</Text>
          <Text style={styles.description}>{t('manager.privacySettings.accessLogDesc')}</Text>
          <Button
            type="outline"
            title={t('manager.privacySettings.openAccessLog')}
            onPress={() => router.push('/(manager)/access-log')}
            radius={INNER_RADIUS}
            style={styles.logButton}
            icon={<Ionicons name="list-outline" size={16} color={theme.colors.headingText} />}
          />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Same look as the other section cards on the account page.
  card: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  title: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(2) },
  settingHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.spacing(2) },
  settingTitle: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  description: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, lineHeight: 20, marginTop: theme.spacing(1) },
  ownerOnly: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: theme.spacing(1) },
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
  segmentedReadOnly: { opacity: 0.6 },
  segment: {
    paddingHorizontal: theme.spacing(2),
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
  divider: { height: 1, backgroundColor: theme.colors.divider, marginVertical: theme.spacing(2.5) },
  logButton: { alignSelf: 'flex-start', marginTop: theme.spacing(2) },
});
