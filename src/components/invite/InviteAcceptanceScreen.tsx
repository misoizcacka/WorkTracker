import React, { useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { TextInput } from '../Input';
import { Link, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { InvitesContext } from '~/context/InvitesContext';
import { Button } from '../Button';
import { Text } from '../Themed';
import { supabase } from '~/utils/supabase';
import { Invite } from '~/types';
import { theme } from '~/theme';
import AnimatedScreen from '../AnimatedScreen';
import { Logo } from '../Logo';
import { useSession } from '~/context/AuthContext';
import * as SecureStore from 'expo-secure-store';
import { INVITE_CARD_PADDING, INVITE_INNER_RADIUS } from './InviteCodeCard';

export const WORKER_CREDENTIALS_KEY = 'worker_auth_credentials';

const MIN_MANAGER_PASSWORD_LENGTH = 10;

interface InviteAcceptanceScreenProps {
  token?: string;
}

/** Status code of a failed edge function call (supabase-js puts the Response in `context`). */
function functionErrorStatus(error: unknown): number | null {
  const status = (error as any)?.context?.status;
  return typeof status === 'number' ? status : null;
}

export function InviteAcceptanceScreen({ token }: InviteAcceptanceScreenProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const invitesContext = useContext(InvitesContext);
  const { refreshUser } = useSession();

  // Set to false on unmount. Used to detect that the root layout already redirected us.
  const isMountedRef = useRef(true);
  useEffect(() => () => { isMountedRef.current = false; }, []);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);

  useEffect(() => {
    const verifyToken = async () => {
      if (!token) {
        setLoadError(t('invite.noToken'));
        setLoading(false);
        return;
      }

      try {
        const fetchedInvite = await invitesContext?.getInviteByToken(token);

        if (!fetchedInvite) {
          setLoadError(t('invite.invalid'));
          return;
        }
        if (fetchedInvite.used || fetchedInvite.status !== 'pending') {
          setLoadError(t('invite.used'));
          return;
        }
        if (fetchedInvite.expires_at && new Date(fetchedInvite.expires_at) <= new Date()) {
          setLoadError(t('invite.expired'));
          return;
        }

        setInvite(fetchedInvite);
      } catch (err) {
        console.error('Loading invite failed:', err);
        setLoadError(t('invite.loadFailed'));
      } finally {
        setLoading(false);
      }
    };

    verifyToken();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, invitesContext]);

  const isManager = invite?.role === 'manager';
  const company = invite?.company_name?.trim() || '';
  const employer = company || t('worker.privacy.employerFallback');
  const roleKey = invite?.role === 'manager' ? 'roleManager' : 'roleWorker';

  const handleJoin = async () => {
    if (!invite || !token) return;

    if (isManager && password.length < MIN_MANAGER_PASSWORD_LENGTH) {
      setFormError(t('invite.passwordTooShort'));
      return;
    }
    if (isManager && password !== confirmPassword) {
      setFormError(t('invite.passwordMismatch'));
      return;
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      const { data, error: acceptError } = await supabase.functions.invoke('accept-worker-invite', {
        body: {
          inviteToken: token,
          password: isManager ? password : undefined,
        },
      });

      if (acceptError) {
        console.error('accept-worker-invite failed:', acceptError);
        const status = functionErrorStatus(acceptError);
        // 400: the invite is used, expired or invalid. 409: a manager email already has an account.
        setFormError(
          status === 409 ? t('invite.accountExists')
            : status === 400 ? t('invite.inviteGone')
            : t('invite.joinFailed')
        );
        return;
      }

      const authEmail = (data as any)?.email as string | undefined;
      const authPassword = (data as any)?.password as string | undefined;

      if (!authEmail || !authPassword) {
        setFormError(t('invite.signInFailed'));
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: authPassword,
      });

      if (signInError) {
        console.error('Sign-in after invite failed:', signInError);
        setFormError(t('invite.signInFailed'));
        return;
      }

      // Persist credentials in SecureStore so the app can silently re-authenticate
      // if the session expires (e.g. after a device reboot or 60-day token expiry).
      // Only workers need this: managers know their own password.
      if (invite.role === 'worker' && Platform.OS !== 'web') {
        try {
          await SecureStore.setItemAsync(
            WORKER_CREDENTIALS_KEY,
            JSON.stringify({ email: authEmail, password: authPassword })
          );
        } catch (credErr) {
          console.warn('InviteAcceptanceScreen: failed to save worker credentials:', credErr);
        }
      }

      await refreshUser();

      if (invite.role === 'worker') {
        // The root layout already redirects a signed-in worker to the worker area as soon as
        // their role is known. A second router.replace creates a new route key, which remounts
        // the worker layout (the privacy notice flashes, goes blank, then appears again).
        // So only navigate here if that redirect has not already happened.
        if (isMountedRef.current) {
          router.replace('/(worker)/home');
        }
      } else {
        router.replace('/(manager)/account');
      }
    } catch (e: any) {
      console.error('Joining failed:', e);
      setFormError(t('invite.joinFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const openLegal = (page: 'terms' | 'privacy') => {
    if (Platform.OS === 'web') {
      router.push(page === 'terms' ? '/(guest)/terms' : '/(guest)/privacy');
    } else {
      Linking.openURL(`https://koordinate.app/${page}`);
    }
  };

  if (loading) {
    return (
      <AnimatedScreen>
        <View style={styles.stateScreen}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.stateText}>{t('invite.checking')}</Text>
        </View>
      </AnimatedScreen>
    );
  }

  if (loadError || !invite) {
    return (
      <AnimatedScreen>
        <View style={styles.stateScreen}>
          <View style={[styles.card, styles.stateCard]}>
            <View style={styles.stateIcon}>
              <Ionicons name="alert-circle-outline" size={26} color={theme.colors.danger} />
            </View>
            <Text style={styles.stateTitle} fontType="bold">{t('invite.unavailableTitle')}</Text>
            <Text style={styles.stateMessage}>{loadError || t('invite.invalid')}</Text>
            <Button
              size="lg"
              type="outline"
              title={Platform.OS === 'web' ? t('invite.returnHome') : t('invite.useInviteCode')}
              onPress={() => router.replace(Platform.OS === 'web' ? '/' : '/join')}
              radius={INVITE_INNER_RADIUS}
              style={styles.fullWidth}
            />
          </View>
        </View>
      </AnimatedScreen>
    );
  }

  const passwordInvalid = isManager && (password.length < MIN_MANAGER_PASSWORD_LENGTH || password !== confirmPassword);

  const renderPasswordField = (
    value: string,
    onChange: (value: string) => void,
    visible: boolean,
    toggle: () => void,
    placeholder: string,
  ) => (
    <View style={styles.passwordBox}>
      <TextInput
        style={styles.passwordInput}
        value={value}
        onChangeText={(text) => {
          onChange(text);
          if (formError) setFormError(null);
        }}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.disabledText}
        secureTextEntry={!visible}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
      />
      <Pressable
        onPress={toggle}
        style={styles.passwordToggle}
        accessibilityLabel={visible ? t('invite.hidePassword') : t('invite.showPassword')}
      >
        <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={20} color={theme.colors.iconColor} />
      </Pressable>
    </View>
  );

  return (
    <AnimatedScreen>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Link href={Platform.OS === 'web' ? '/' : '/join'} asChild>
            <TouchableOpacity activeOpacity={0.8}>
              <Logo />
            </TouchableOpacity>
          </Link>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.iconCircle}>
              <Ionicons name="briefcase-outline" size={22} color={theme.colors.headingText} />
            </View>
            <Text style={styles.title} fontType="bold">
              {company ? t('invite.title', { company }) : t('invite.accessTitle')}
            </Text>
            <Text style={styles.subtitle}>
              {isManager ? t('invite.subtitleManager') : t('invite.subtitleWorker')}
            </Text>

            {/* The invite's details, read-only */}
            <View style={styles.details}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>{t('invite.name')}</Text>
                <Text style={styles.detailValue} fontType="bold" numberOfLines={1}>{invite.full_name}</Text>
              </View>
              <View style={[styles.detailRow, styles.detailDivider]}>
                <Text style={styles.detailLabel}>{t('invite.role')}</Text>
                <Text style={styles.detailValue} fontType="bold">{t(`manager.employees.${roleKey}`)}</Text>
              </View>
              {isManager && invite.email ? (
                <View style={[styles.detailRow, styles.detailDivider]}>
                  <Text style={styles.detailLabel}>{t('invite.email')}</Text>
                  <Text style={styles.detailValue} fontType="bold" numberOfLines={1}>{invite.email}</Text>
                </View>
              ) : null}
            </View>

            {isManager ? (
              <View style={styles.passwordSection}>
                <Text style={styles.sectionLabel} fontType="bold">{t('invite.password')}</Text>
                {renderPasswordField(password, setPassword, passwordVisible, () => setPasswordVisible(v => !v), t('invite.passwordPlaceholder'))}
                <View style={styles.passwordGap} />
                {renderPasswordField(confirmPassword, setConfirmPassword, confirmPasswordVisible, () => setConfirmPasswordVisible(v => !v), t('invite.confirmPlaceholder'))}
                <Text style={styles.passwordHint}>{t('invite.passwordHint')}</Text>
              </View>
            ) : (
              // GDPR Art. 13: say up front that location is recorded. The full notice follows
              // right after joining, before anything is recorded.
              <View style={styles.notice}>
                <Ionicons name="location-outline" size={16} color={theme.colors.iconColor} />
                <Text style={styles.noticeText}>{t('invite.locationNotice', { company: employer })}</Text>
              </View>
            )}

            {formError ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            ) : null}

            <Button
              size="lg"
              title={t('invite.continue')}
              onPress={handleJoin}
              loading={isSubmitting}
              disabled={isSubmitting || passwordInvalid}
              radius={INVITE_INNER_RADIUS}
              style={styles.joinButton}
            />

            {/* Workers are not Koordinate's customers: they do not agree to the Terms. The
                employer is the controller; the Privacy Policy is information only. Managers
                act for the customer, so they accept the Terms on its behalf. */}
            <Text style={styles.legalText}>
              {isManager ? t('invite.managerLegal', { company: employer }) : t('invite.workerLegal', { company: employer })}
            </Text>
            <View style={styles.legalLinks}>
              {isManager ? (
                <>
                  <TouchableOpacity onPress={() => openLegal('terms')} hitSlop={8}>
                    <Text style={styles.legalLink}>{t('invite.termsLink')}</Text>
                  </TouchableOpacity>
                  <Text style={styles.legalDot}>·</Text>
                </>
              ) : null}
              <TouchableOpacity onPress={() => openLegal('privacy')} hitSlop={8}>
                <Text style={styles.legalLink}>{t('invite.privacyLink')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  header: {
    paddingTop: theme.spacing(6),
    paddingHorizontal: theme.spacing(3),
    paddingBottom: theme.spacing(2),
    alignItems: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: theme.spacing(3),
    paddingBottom: theme.spacing(6),
  },
  card: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: INVITE_CARD_PADDING,
  },
  fullWidth: {
    width: '100%',
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.pageBackground,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing(2),
  },
  title: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(3),
  },
  details: {
    backgroundColor: theme.colors.pageBackground,
    borderRadius: INVITE_INNER_RADIUS,
    paddingHorizontal: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    paddingVertical: theme.spacing(1.5),
  },
  detailDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  detailLabel: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  detailValue: {
    flexShrink: 1,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    textAlign: 'right',
  },
  // Small section labels, the same as in the dialogs.
  sectionLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1),
  },
  passwordSection: {
    marginBottom: theme.spacing(2),
  },
  // Inputs: light gray with the light outline. The box draws the frame, the field inside is borderless.
  passwordBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: INVITE_INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.pageBackground,
  },
  passwordGap: {
    height: theme.spacing(1),
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    paddingHorizontal: theme.spacing(2),
    color: theme.colors.headingText,
    fontSize: 15,
  },
  passwordToggle: {
    height: '100%',
    width: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  passwordHint: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.xs,
    marginTop: theme.spacing(0.75),
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.pageBackground,
    borderRadius: INVITE_INNER_RADIUS,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  noticeText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    lineHeight: 19,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.errorBackground,
    borderRadius: INVITE_INNER_RADIUS,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  errorText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.errorText,
    lineHeight: 18,
  },
  joinButton: {
    width: '100%',
  },
  legalText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: theme.spacing(2),
  },
  legalLinks: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginTop: theme.spacing(0.75),
  },
  legalLink: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.headingText,
    textDecorationLine: 'underline',
  },
  legalDot: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
  },
  stateScreen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(3),
    backgroundColor: theme.colors.pageBackground,
  },
  stateCard: {
    alignItems: 'center',
  },
  stateIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.errorBackground,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  stateText: {
    marginTop: theme.spacing(2),
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  stateTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
    textAlign: 'center',
  },
  stateMessage: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: theme.spacing(3),
  },
});
