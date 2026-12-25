import React, { useRef, useState, useEffect, useCallback } from "react";
import { StyleSheet, View, ScrollView, TouchableOpacity, Linking, Alert, Platform } from 'react-native';
import { Image } from '../../components/SecureImage';
import { Text } from "../../components/Themed";
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card } from "../../components/Card";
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
  const { activeWorkSession } = useAssignments();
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
            document_version: 'v1.0',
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

  const handleSignOut = () => {
    if (activeWorkSession) {
      Alert.alert(
        t('worker.account.cannotSignOut'),
        t('worker.account.checkOutFirst'),
        [{ text: t('common.ok'), style: 'cancel' }]
      );
      return;
    }
    signOut();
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

  const fullName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Member';
  const displayRole = userRole ? userRole.charAt(0).toUpperCase() + userRole.slice(1) : 'Worker';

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
            {/* Profile Overview Card */}
            <Card style={styles.profileCard}>
              <View style={styles.profileHeader}>
                <View style={styles.avatarContainer}>
                  {profile?.public_avatar_url ? (
                    <Image source={{ uri: profile.public_avatar_url }} style={styles.avatarImage} />
                  ) : (
                    <Ionicons name="person" size={40} color="white" />
                  )}
                </View>
                <View style={styles.profileInfo}>
                  <Text style={styles.userName} fontType="bold">{fullName}</Text>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeText} fontType="bold">{displayRole.toUpperCase()}</Text>
                  </View>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>
                <View style={styles.detailIcon}>
                  <Ionicons name="keypad-outline" size={18} color={theme.colors.primary} />
                </View>
                <View style={styles.detailContent}>
                  <Text style={styles.detailLabel}>{t('worker.account.access')}</Text>
                  <Text style={styles.detailValue} fontType="medium">{t('worker.account.accessDescription')}</Text>
                </View>
              </View>

              {userCompanyName && (
                <View style={styles.detailRow}>
                  <View style={styles.detailIcon}>
                    <Ionicons name="business-outline" size={18} color={theme.colors.primary} />
                  </View>
                  <View style={styles.detailContent}>
                    <Text style={styles.detailLabel}>{t('worker.account.company')}</Text>
                    <Text style={styles.detailValue} fontType="medium">{userCompanyName}</Text>
                  </View>
                </View>
              )}
            </Card>

            {/* Language Picker */}
            <Card style={styles.settingsCard}>
              <View style={styles.settingsRow}>
                <View style={styles.settingsLeft}>
                  <Ionicons name="language-outline" size={18} color={theme.colors.primary} />
                  <Text style={styles.settingsLabel} fontType="medium">{t('worker.account.language')}</Text>
                </View>
                <LanguagePicker />
              </View>
            </Card>

            {/* Auto Check-In Toggle */}
            <Card style={styles.settingsCard}>
              <View style={styles.autoCheckinContainer}>
                <View style={styles.autoCheckinHeader}>
                  <View style={styles.autoCheckinLeft}>
                    <View style={styles.autoCheckinIcon}>
                      <Ionicons name="enter-outline" size={18} color={theme.colors.primary} />
                    </View>
                    <View style={styles.autoCheckinText}>
                      <Text style={styles.autoCheckinLabel} fontType="medium">
                        {t('worker.account.autoCheckin')}
                      </Text>
                      <Text style={styles.autoCheckinDescription}>
                        {t('worker.account.autoCheckinDescription')}
                      </Text>
                    </View>
                  </View>
                  <AnimatedToggleSwitch
                    isOn={autoCheckinEnabled}
                    onToggle={(value: boolean) => handleAutomationToggle('checkIn', value)}
                    disabled={isLoadingAutoCheckin}
                  />
                </View>
                {autoCheckinEnabled && (
                  <View style={styles.autoCheckinNotice}>
                    <Ionicons name="information-circle-outline" size={16} color={theme.colors.primary} />
                    <Text style={styles.autoCheckinNoticeText}>
                      {autoCheckoutEnabled ? t('worker.account.autoCheckinNoticeWithCheckout') : t('worker.account.autoCheckinNotice')}
                    </Text>
                  </View>
                )}
              </View>
            </Card>

            {/* Auto Check-Out Toggle */}
            <Card style={styles.settingsCard}>
              <View style={styles.autoCheckinContainer}>
                <View style={styles.autoCheckinHeader}>
                  <View style={styles.autoCheckinLeft}>
                    <View style={styles.autoCheckinIcon}>
                      <Ionicons name="exit-outline" size={18} color={theme.colors.primary} />
                    </View>
                    <View style={styles.autoCheckinText}>
                      <Text style={styles.autoCheckinLabel} fontType="medium">
                        {t('worker.account.autoCheckout')}
                      </Text>
                      <Text style={styles.autoCheckinDescription}>
                        {t('worker.account.autoCheckoutDescription')}
                      </Text>
                    </View>
                  </View>
                  <AnimatedToggleSwitch
                    isOn={autoCheckoutEnabled}
                    onToggle={(value: boolean) => handleAutomationToggle('checkOut', value)}
                    disabled={isLoadingAutoCheckin}
                  />
                </View>
                {autoCheckoutEnabled && (
                  <View style={styles.autoCheckinNotice}>
                    <Ionicons name="information-circle-outline" size={16} color={theme.colors.primary} />
                    <Text style={styles.autoCheckinNoticeText}>
                      {t('worker.account.autoCheckoutNotice')}
                    </Text>
                  </View>
                )}
              </View>
            </Card>

            {/* Privacy Policy link */}
            <TouchableOpacity
              style={styles.privacyRow}
              onPress={() => Linking.openURL('https://koordinate.app/privacy')}
              activeOpacity={0.7}
            >
              <Ionicons name="shield-checkmark-outline" size={16} color={theme.colors.primary} />
              <Text style={styles.privacyText} fontType="regular">{t('worker.account.privacyPolicy')}</Text>
              <Ionicons name="open-outline" size={14} color={theme.colors.disabledText} />
            </TouchableOpacity>

            {/* Legal Notice (Impressum, required by §5 DDG) */}
            <TouchableOpacity
              style={styles.privacyRow}
              onPress={() => Linking.openURL('https://koordinate.app/legal-notice')}
              activeOpacity={0.7}
            >
              <Ionicons name="business-outline" size={16} color={theme.colors.primary} />
              <Text style={styles.privacyText} fontType="regular">{t('worker.account.legalNotice')}</Text>
              <Ionicons name="open-outline" size={14} color={theme.colors.disabledText} />
            </TouchableOpacity>

            {/* Help and support */}
            <TouchableOpacity
              style={styles.privacyRow}
              onPress={() => Linking.openURL('https://koordinate.app/support')}
              activeOpacity={0.7}
            >
              <Ionicons name="help-circle-outline" size={16} color={theme.colors.primary} />
              <Text style={styles.privacyText} fontType="regular">{t('worker.account.support')}</Text>
              <Ionicons name="open-outline" size={14} color={theme.colors.disabledText} />
            </TouchableOpacity>

            {/* Data Rights */}
            <TouchableOpacity
              style={styles.privacyRow}
              onPress={() => Linking.openURL('mailto:info@koordinate.app?subject=Data Request')}
              activeOpacity={0.7}
            >
              <Ionicons name="document-text-outline" size={16} color={theme.colors.primary} />
              <Text style={styles.privacyText} fontType="regular">{t('worker.account.dataRights', { defaultValue: 'Your Data Rights (info@koordinate.app)' })}</Text>
              <Ionicons name="open-outline" size={14} color={theme.colors.disabledText} />
            </TouchableOpacity>

            {/* Logout */}
            <View style={styles.logoutContainer}>
              <Button
                title={t('worker.account.logOut')}
                onPress={handleSignOut}
                style={styles.logoutButton}
                textStyle={styles.logoutButtonText}
              />
            </View>

            {/* Hidden diagnostic entry — triple-tap to unlock */}
            <TouchableOpacity onPress={handleVersionTap} activeOpacity={1} style={styles.versionTap}>
              <Text style={styles.versionText}>{t('worker.account.version', { version: '1.0' })}</Text>
            </TouchableOpacity>

            {diagnosticUnlocked && (
              <TouchableOpacity
                style={styles.diagnosticsButton}
                onPress={() => router.push('/(worker)/diagnostics')}
              >
                <Ionicons name="pulse-outline" size={14} color={theme.colors.primary} />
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
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  content: {
    paddingHorizontal: theme.spacing(3),
  },
  profileCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing(3),
    marginBottom: theme.spacing(2),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  avatarContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.primary,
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
    fontSize: 20,
    color: theme.colors.headingText,
  },
  roleBadge: {
    backgroundColor: theme.colors.primary + '15',
    paddingHorizontal: theme.spacing(1),
    paddingVertical: 2,
    borderRadius: theme.radius.sm,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  roleBadgeText: {
    fontSize: 10,
    color: theme.colors.primary,
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.borderColor,
    marginVertical: theme.spacing(2),
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  detailIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing(1.5),
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 12,
    color: theme.colors.disabledText,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 14,
    color: theme.colors.headingText,
  },
  settingsCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing(0.5),
    paddingHorizontal: theme.spacing(1),
  },
  settingsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
  },
  settingsLabel: {
    fontSize: 14,
    color: theme.colors.headingText,
  },
  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  privacyText: {
    flex: 1,
    fontSize: 14,
    color: theme.colors.primary,
  },
  logoutContainer: {
    alignItems: 'center',
    marginTop: theme.spacing(2),
  },
  logoutButton: {
    width: '100%',
    height: 50,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.danger,
  },
  logoutButtonText: {
    color: 'white',
    fontSize: 15,
  },
  versionTap: {
    alignItems: 'center',
    paddingVertical: theme.spacing(2),
    marginTop: theme.spacing(1),
  },
  versionText: {
    fontSize: 11,
    color: theme.colors.disabledText,
  },
  diagnosticsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  diagnosticsButtonText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.primary,
  },
  autoCheckinContainer: {
    paddingVertical: theme.spacing(1),
    paddingHorizontal: theme.spacing(1),
  },
  autoCheckinHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  autoCheckinLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginRight: theme.spacing(2),
  },
  autoCheckinIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing(1.5),
  },
  autoCheckinText: {
    flex: 1,
  },
  autoCheckinLabel: {
    fontSize: 14,
    color: theme.colors.headingText,
    marginBottom: 2,
  },
  autoCheckinDescription: {
    fontSize: 12,
    color: theme.colors.disabledText,
    lineHeight: 16,
  },
  autoCheckinNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    paddingTop: theme.spacing(2),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  autoCheckinNoticeText: {
    flex: 1,
    fontSize: 12,
    color: theme.colors.bodyText,
    lineHeight: 16,
  },
});
