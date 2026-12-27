import React, { useRef, useState, useEffect, useCallback } from "react";
import { StyleSheet, View, ScrollView, TouchableOpacity, Linking, Alert, Platform } from 'react-native';
import { Image } from '../../components/SecureImage';
import { Text } from "../../components/Themed";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { Button } from "../../components/Button";
import { theme } from "../../theme";
import AnimatedScreen from "../../components/AnimatedScreen";
import { useSession } from "../../context/AuthContext";
import { Ionicons } from "@expo/vector-icons";
import { useEmployeeProfile } from "../../hooks/useEmployeeProfile";
import { useRouter, useFocusEffect } from "expo-router";
import { useTranslation } from "react-i18next";
import { LanguagePicker } from "../../components/LanguagePicker";
import { useAssignments } from "../../context/AssignmentsContext";
import AsyncStorage from '@react-native-async-storage/async-storage';
import AnimatedToggleSwitch from "../../components/AnimatedToggleSwitch";
import { supabase } from "../../utils/supabase";
import Toast from 'react-native-toast-message';
import ConfirmationModal from "../../components/ConfirmationModal";
import { AUTOMATION_CONSENT_VERSION } from "../../services/consent";
import {
  refreshAutoCheckIn,
  disableAutoCheckIn,
  disableAutoCheckOut,
  getAutoCheckInPermissions,
  prepareAutoCheckInEnable,
  AUTO_CHECKIN_STORAGE_KEY,
  AUTO_CHECKOUT_STORAGE_KEY,
} from "../../utils/autoCheckIn";

/** The two automatic settings on this screen. */
type Automation = 'checkIn' | 'checkOut';

export default function WorkerAccountScreen() {
  const { bottom: tabBarHeight } = useSafeAreaInsets();
  const { signOut, user, userRole, userCompanyName, userCompanyId, deviceToken, deviceSecret } = useSession()!;
  const { profile, refetch: refetchProfile } = useEmployeeProfile();
  const { activeWorkSession, syncLocalChanges } = useAssignments();
  const router = useRouter();
  const { t } = useTranslation();
  const [autoCheckinEnabled, setAutoCheckinEnabled] = useState(false);
  const [autoCheckoutEnabled, setAutoCheckoutEnabled] = useState(false);
  const [isLoadingAutoCheckin, setIsLoadingAutoCheckin] = useState(true);
  // Which setting the consent / permission dialog is for (null = closed)
  const [consentFor, setConsentFor] = useState<Automation | null>(null);
  const [permissionFor, setPermissionFor] = useState<Automation | null>(null);

  // Load the automatic check-in/out preferences on mount, and again whenever the screen is shown:
  // the app may have switched them off meanwhile (e.g. a permission was taken away).
  useEffect(() => {
    loadAutoCheckinPreference();
  }, [profile]);
  useFocusEffect(
    useCallback(() => {
      loadAutoCheckinPreference();
    }, [profile?.id])
  );

  const loadAutoCheckinPreference = async () => {
    if (!profile?.id) {
      setIsLoadingAutoCheckin(false);
      return;
    }

    try {
      // Load from database
      const { data, error } = await supabase
        .from('employees')
        .select('auto_checkin_enabled, auto_checkout_enabled')
        .eq('id', profile.id)
        .maybeSingle();

      if (error) {
        console.error('Error loading auto check-in preference:', error);
      } else if (data) {
        setAutoCheckinEnabled(data.auto_checkin_enabled || false);
        setAutoCheckoutEnabled(data.auto_checkout_enabled || false);
        // Also save to AsyncStorage for quick access
        await AsyncStorage.setItem(AUTO_CHECKIN_STORAGE_KEY, JSON.stringify(data.auto_checkin_enabled || false));
        await AsyncStorage.setItem(AUTO_CHECKOUT_STORAGE_KEY, JSON.stringify(data.auto_checkout_enabled || false));
      }
    } catch (err) {
      console.error('Failed to load auto check-in preference:', err);
    } finally {
      setIsLoadingAutoCheckin(false);
    }
  };

  const handleAutomationToggle = async (kind: Automation, newValue: boolean) => {
    if (!profile?.id) return;

    if (newValue) {
      // Location all the time and notifications are required. Ask for them first; if they're
      // still missing, explain and offer the settings instead of switching it on.
      const permissions = await getAutoCheckInPermissions(true);
      if (!permissions.location || !permissions.notifications) {
        setPermissionFor(kind);
        return;
      }
      // Show custom consent modal when enabling
      setConsentFor(kind);
    } else {
      // No consent dialog needed when disabling
      await saveAutomationPreference(kind, newValue);
    }
  };

  const saveAutomationPreference = async (kind: Automation, enabled: boolean) => {
    if (!profile?.id) return;
    const isCheckIn = kind === 'checkIn';

    try {
      // Update database
      const { error: updateError } = await supabase
        .from('employees')
        .update(isCheckIn ? { auto_checkin_enabled: enabled } : { auto_checkout_enabled: enabled })
        .eq('id', profile.id);

      if (updateError) {
        throw updateError;
      }

      // Log the worker's decision (switching on and off) for GDPR records
      {
        const { error: consentError } = await supabase
          .from('consent_logs')
          .insert({
            user_id: profile.id,
            consent_type: isCheckIn
              ? (enabled ? 'auto_checkin' : 'auto_checkin_withdrawn')
              : (enabled ? 'auto_checkout' : 'auto_checkout_withdrawn'),
            document_version: AUTOMATION_CONSENT_VERSION,
            company_id: profile.company_id,
            company_name: userCompanyName,
          });

        if (consentError) {
          console.error('Failed to log consent:', consentError);
          // Don't block the toggle if consent logging fails
        }
      }

      // Update local state and AsyncStorage
      if (isCheckIn) setAutoCheckinEnabled(enabled);
      else setAutoCheckoutEnabled(enabled);
      await AsyncStorage.setItem(isCheckIn ? AUTO_CHECKIN_STORAGE_KEY : AUTO_CHECKOUT_STORAGE_KEY, JSON.stringify(enabled));

      // Native code does the check-in and check-out (works with the app closed). If the worker is
      // already on site, it checks in within about a minute of switching this on.
      if (enabled) {
        // The worker agreed again: an earlier switch-off for missing permissions no longer applies.
        await prepareAutoCheckInEnable();
      } else if (isCheckIn) {
        await disableAutoCheckIn();
      } else {
        await disableAutoCheckOut();
      }
      // Hand native code the current setup (the other setting stays as it is).
      if (user?.id && userCompanyId) {
        refreshAutoCheckIn({ workerId: user.id, companyId: userCompanyId, deviceToken, deviceSecret }, { force: true });
      }

      // Show toast on success (industry standard for settings changes)
      Toast.show({
        type: 'success',
        text1: isCheckIn
          ? (enabled ? t('worker.account.autoCheckinEnabled') : t('worker.account.autoCheckinDisabled'))
          : (enabled ? t('worker.account.autoCheckoutEnabled') : t('worker.account.autoCheckoutDisabled')),
      });

      // Refetch profile to ensure sync
      refetchProfile();
    } catch (err: any) {
      console.error('Failed to save auto check-in preference:', err);
      Toast.show({
        type: 'error',
        text1: t('common.error'),
        text2: t('common.somethingWentWrong'),
      });
    }
  };

  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (activeWorkSession) {
      Alert.alert(
        t('worker.account.cannotSignOut'),
        t('worker.account.checkOutFirst'),
        [{ text: t('common.ok'), style: 'cancel' }]
      );
      return;
    }
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      // Send hours, breaks and points still waiting on the phone; sign-out deletes the local copy.
      try {
        await syncLocalChanges();
      } catch (err) {
        console.warn('Sync before sign-out failed:', err);
      }
      const signedOut = await signOut();
      if (!signedOut) {
        Alert.alert(
          t('worker.account.unsentTitle'),
          t('worker.account.unsentMessage'),
          [{ text: t('common.ok'), style: 'cancel' }]
        );
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  // Hidden diagnostic entry — triple-tap the version text at the bottom
  const tapCount = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [diagnosticUnlocked, setDiagnosticUnlocked] = useState(false);

  const handleVersionTap = () => {
    tapCount.current += 1;
    if (tapTimer.current) clearTimeout(tapTimer.current);
    if (tapCount.current >= 3) {
      tapCount.current = 0;
      setDiagnosticUnlocked(true);
      router.push('/(worker)/diagnostics');
    } else {
      tapTimer.current = setTimeout(() => { tapCount.current = 0; }, 800);
    }
  };

  const fullName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || t('manager.dashboard.workerFallback');
  const roleKey = userRole === 'owner' ? 'roleOwner' : userRole === 'manager' ? 'roleManager' : 'roleWorker';
  const displayRole = t(`manager.employees.${roleKey}`);
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const links = [
    { key: 'privacy', icon: 'shield-checkmark-outline' as const, label: t('worker.account.privacyPolicy'), url: 'https://koordinate.app/privacy' },
    // Impressum, required by §5 DDG
    { key: 'legal', icon: 'business-outline' as const, label: t('worker.account.legalNotice'), url: 'https://koordinate.app/legal-notice' },
    { key: 'support', icon: 'help-circle-outline' as const, label: t('worker.account.support'), url: 'https://koordinate.app/support' },
    { key: 'data', icon: 'document-text-outline' as const, label: t('worker.account.dataRights'), url: 'mailto:info@koordinate.app?subject=Data%20Request' },
  ];

  const automations = [
    {
      kind: 'checkIn' as Automation,
      icon: 'enter-outline' as const,
      label: t('worker.account.autoCheckin'),
      description: t('worker.account.autoCheckinDescription'),
      enabled: autoCheckinEnabled,
      notice: autoCheckoutEnabled ? t('worker.account.autoCheckinNoticeWithCheckout') : t('worker.account.autoCheckinNotice'),
    },
    {
      kind: 'checkOut' as Automation,
      icon: 'exit-outline' as const,
      label: t('worker.account.autoCheckout'),
      description: t('worker.account.autoCheckoutDescription'),
      enabled: autoCheckoutEnabled,
      notice: t('worker.account.autoCheckoutNotice'),
    },
  ];

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: tabBarHeight + theme.spacing(4) }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.pageHeader}>
            <Text style={styles.title} fontType="bold">{t('worker.account.title')}</Text>
            <Text style={styles.subtitle}>{t('worker.account.subtitle')}</Text>
          </View>

          <View style={styles.content}>
            {/* Profile */}
            <View style={styles.card}>
              <View style={styles.profileHeader}>
                <View style={styles.avatarContainer}>
                  {profile?.public_avatar_url ? (
                    <Image source={{ uri: profile.public_avatar_url }} style={styles.avatarImage} />
                  ) : (
                    <Ionicons name="person" size={28} color={theme.colors.iconColor} />
                  )}
                </View>
                <View style={styles.profileInfo}>
                  <Text style={styles.userName} fontType="bold" numberOfLines={1}>{fullName}</Text>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeText} fontType="medium">{displayRole}</Text>
                  </View>
                </View>
              </View>

              {userCompanyName ? (
                <View style={[styles.row, styles.rowDivider]}>
                  <View style={styles.rowIcon}>
                    <Ionicons name="business-outline" size={18} color={theme.colors.iconColor} />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowLabel}>{t('worker.account.company')}</Text>
                    <Text style={styles.rowValue} fontType="bold">{userCompanyName}</Text>
                  </View>
                </View>
              ) : null}

              <View style={[styles.row, styles.rowDivider]}>
                <View style={styles.rowIcon}>
                  <Ionicons name="keypad-outline" size={18} color={theme.colors.iconColor} />
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowLabel}>{t('worker.account.access')}</Text>
                  <Text style={styles.rowValueSmall}>{t('worker.account.accessDescription')}</Text>
                </View>
              </View>
            </View>

            {/* Settings: language and the two automatic settings */}
            <View style={styles.card}>
              <View style={styles.row}>
                <View style={styles.rowIcon}>
                  <Ionicons name="language-outline" size={18} color={theme.colors.iconColor} />
                </View>
                <Text style={[styles.rowTitle, styles.flex]} fontType="bold">{t('worker.account.language')}</Text>
                <LanguagePicker />
              </View>

              {automations.map(item => (
                <View key={item.kind} style={[styles.row, styles.rowDivider, styles.rowColumn]}>
                  <View style={styles.rowInline}>
                    <View style={styles.rowIcon}>
                      <Ionicons name={item.icon} size={18} color={theme.colors.iconColor} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle} fontType="bold">{item.label}</Text>
                      <Text style={styles.rowValueSmall}>{item.description}</Text>
                    </View>
                    <AnimatedToggleSwitch
                      isOn={item.enabled}
                      onToggle={(value: boolean) => handleAutomationToggle(item.kind, value)}
                      disabled={isLoadingAutoCheckin}
                    />
                  </View>
                  {item.enabled && (
                    <View style={styles.notice}>
                      <Ionicons name="information-circle-outline" size={16} color={theme.colors.iconColor} />
                      <Text style={styles.noticeText}>{item.notice}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>

            {/* Legal and help links */}
            <View style={styles.card}>
              {links.map((link, index) => (
                <TouchableOpacity
                  key={link.key}
                  style={[styles.row, index > 0 && styles.rowDivider]}
                  onPress={() => Linking.openURL(link.url)}
                  activeOpacity={0.7}
                >
                  <View style={styles.rowIcon}>
                    <Ionicons name={link.icon} size={18} color={theme.colors.iconColor} />
                  </View>
                  <Text style={[styles.rowTitle, styles.flex]} numberOfLines={2}>{link.label}</Text>
                  <Ionicons name="open-outline" size={16} color={theme.colors.disabledText} />
                </TouchableOpacity>
              ))}
            </View>

            {/* Sign out: red text, like in the manager menu (red is for leaving / errors) */}
            <Button
              title={t('worker.account.logOut')}
              type="outline"
              size="lg"
              onPress={handleSignOut}
              loading={isSigningOut}
              style={styles.logoutButton}
              textStyle={styles.logoutButtonText}
              icon={<Ionicons name="log-out-outline" size={18} color={theme.colors.danger} />}
            />

            {/* Hidden diagnostic entry: triple-tap the version */}
            <TouchableOpacity onPress={handleVersionTap} activeOpacity={1} style={styles.versionTap}>
              <Text style={styles.versionText}>{t('worker.account.version', { version: appVersion })}</Text>
            </TouchableOpacity>

            {diagnosticUnlocked && (
              <TouchableOpacity
                style={styles.diagnosticsButton}
                onPress={() => router.push('/(worker)/diagnostics')}
              >
                <Ionicons name="pulse-outline" size={14} color={theme.colors.iconColor} />
                <Text style={styles.diagnosticsButtonText} fontType="medium">{t('worker.account.locationDiagnostics')}</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>

        {/* Automatic check-in / check-out consent */}
        <ConfirmationModal
          visible={consentFor !== null}
          onClose={() => setConsentFor(null)}
          onConfirm={async () => {
            const kind = consentFor;
            setConsentFor(null);
            if (kind) await saveAutomationPreference(kind, true);
          }}
          title={consentFor === 'checkOut' ? t('worker.account.autoCheckoutConsentTitle') : t('worker.account.autoCheckinConsentTitle')}
          message={consentFor === 'checkOut' ? t('worker.account.autoCheckoutConsentMessage') : t('worker.account.autoCheckinConsentMessage')}
          confirmText={t('worker.account.autoCheckinConsentAgree')}
          cancelText={t('worker.account.autoCheckinConsentCancel')}
          type="info"
        />

        {/* Both need location all the time and notifications */}
        <ConfirmationModal
          visible={permissionFor !== null}
          onClose={() => setPermissionFor(null)}
          onConfirm={() => {
            setPermissionFor(null);
            Linking.openSettings();
          }}
          title={t('worker.account.autoCheckinPermissionTitle')}
          message={permissionFor === 'checkOut' ? t('worker.account.autoCheckoutPermissionMessage') : t('worker.account.autoCheckinPermissionMessage')}
          confirmText={t('worker.account.autoCheckinOpenSettings')}
          cancelText={t('worker.account.autoCheckinPermissionCancel')}
          type="warning"
        />
      </View>
    </AnimatedScreen>
  );
}

// Cards are radius.lg with spacing(2) padding, so inner boxes get the nested radius (8).
const CARD_PADDING = theme.spacing(2);
const INNER_RADIUS = theme.nestedRadius(theme.radius.lg, CARD_PADDING);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  scrollContent: {
    paddingTop: theme.spacing(3),
  },
  pageHeader: {
    paddingHorizontal: theme.spacing(3),
    marginBottom: theme.spacing(3),
  },
  title: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
  },
  subtitle: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 4,
  },
  content: {
    paddingHorizontal: theme.spacing(3),
    gap: theme.spacing(2),
  },
  flex: {
    flex: 1,
  },
  card: {
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    paddingHorizontal: CARD_PADDING,
    paddingVertical: theme.spacing(0.5),
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.5),
  },
  avatarContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing(2),
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  profileInfo: {
    flex: 1,
  },
  userName: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  roleBadge: {
    backgroundColor: theme.colors.primaryMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  roleBadgeText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.headingText,
  },
  // One setting or link per row; rows inside a card are split by light lines.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1.5),
  },
  rowColumn: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 0,
  },
  rowInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: 2,
  },
  rowTitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  rowValue: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  rowValueSmall: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 18,
    marginTop: 2,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    marginTop: theme.spacing(1.5),
    padding: theme.spacing(1.5),
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.pageBackground,
  },
  noticeText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 18,
  },
  logoutButton: {
    width: '100%',
    marginTop: theme.spacing(1),
  },
  logoutButtonText: {
    color: theme.colors.danger,
  },
  versionTap: {
    alignItems: 'center',
    paddingVertical: theme.spacing(1),
  },
  versionText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
  },
  diagnosticsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  diagnosticsButtonText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
});
