import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, useWindowDimensions, Platform, ActivityIndicator, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons, Feather } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Toast from 'react-native-toast-message';
import { Text } from '../../components/Themed';
import { TextInput } from '../../components/Input';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import AnimatedScreen from '../../components/AnimatedScreen';
import { GuestHeader } from '../../components/GuestHeader';
import { theme } from '../../theme';
import { supabase, openedFromRecoveryLink } from '../../utils/supabase';

const MIN_LENGTH = 10; // same as the Supabase password_min_length setting
// Give up waiting for the link to be processed after this long and show "link invalid".
const LINK_TIMEOUT_MS = 10_000;
// A reset session counts only if the emailed link was opened within this time.
const RECENT_LINK_SECONDS = 15 * 60;

type LinkState = 'checking' | 'ready' | 'invalid';

/**
 * True only for a session created from a password reset link. The access token says how the
 * user signed in ("amr"): a reset link gives "otp" (or "recovery"), a normal login "password".
 * Together with the type=recovery link check, this keeps someone who merely sits at an
 * unlocked, logged-in browser from setting a new password through this page.
 */
function isRecoverySession(accessToken?: string | null): boolean {
  if (!accessToken) return false;
  try {
    let payload = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    payload += '='.repeat((4 - (payload.length % 4)) % 4);
    const json = JSON.parse(typeof atob === 'function' ? atob(payload) : Buffer.from(payload, 'base64').toString('utf8'));
    // The link must have been used just now: an older email-link session (e.g. from confirming
    // the address weeks ago) must not be able to set a new password.
    const nowSeconds = Date.now() / 1000;
    return Array.isArray(json.amr) && json.amr.some((m: any) =>
      (m?.method === 'recovery' || m?.method === 'otp')
      && typeof m?.timestamp === 'number'
      && nowSeconds - m.timestamp < RECENT_LINK_SECONDS
    );
  } catch {
    return false;
  }
}

/**
 * Step 2 of a password reset, opened from the emailed link.
 *
 * Supabase turns the one-time link (valid 1 hour, usable once) into a short "recovery"
 * session. Only that session can set a new password here. After saving, every session of
 * the account is signed out everywhere, so anyone who was logged in with the old password
 * is thrown out, and the user signs in again with the new one.
 */
export default function ResetPassword() {
  const router = useRouter();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isMobile = width < 640;

  const [linkState, setLinkState] = useState<LinkState>('checking');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Errors from Supabase (expired or used link) arrive in the URL.
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.hash.replace(/^#/, '') + '&' + window.location.search.replace(/^\?/, ''));
      if (params.get('error') || params.get('error_code')) {
        setLinkState('invalid');
        return;
      }
    }

    // Without a reset link (type=recovery) this page never lets anyone set a password.
    if (!openedFromRecoveryLink) {
      setLinkState('invalid');
      return;
    }

    let settled = false;
    const settle = (state: LinkState) => {
      if (settled) return;
      settled = true;
      setLinkState(state);
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN') && isRecoverySession(session?.access_token)) {
        settle('ready');
      }
    });

    // The link may already have been processed before this screen subscribed.
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (isRecoverySession(data.session?.access_token)) settle('ready');
    };
    const first = setTimeout(check, 1500);
    const second = setTimeout(check, 4000);
    // Never spin forever: a link that hasn't turned into a recovery session by now is invalid.
    const giveUp = setTimeout(() => settle('invalid'), LINK_TIMEOUT_MS);

    return () => {
      sub.subscription.unsubscribe();
      clearTimeout(first);
      clearTimeout(second);
      clearTimeout(giveUp);
    };
  }, []);

  const save = async () => {
    if (password.length < MIN_LENGTH) {
      setError(t('resetPassword.tooShort', { min: MIN_LENGTH }));
      return;
    }
    if (password !== confirm) {
      setError(t('resetPassword.noMatch'));
      return;
    }
    setError('');
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(/same|different/i.test(updateError.message) ? t('resetPassword.samePassword') : updateError.message);
        return;
      }
      // End every session of this account, on every device.
      await supabase.auth.signOut({ scope: 'global' });
      Toast.show({ type: 'success', text1: t('resetPassword.successTitle'), text2: t('resetPassword.successText') });
      router.replace('/(guest)/login');
    } catch (err: any) {
      setError(err?.message || t('resetPassword.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="content" noMenu />
        <ScrollView contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]} keyboardShouldPersistTaps="handled">
          <Card style={isMobile ? [styles.card, styles.mobileCard] : styles.card}>
            {linkState === 'checking' ? (
              <ActivityIndicator color={theme.colors.primary} style={{ marginVertical: theme.spacing(4) }} />
            ) : linkState === 'invalid' ? (
              <>
                <View style={styles.iconWrap}>
                  <Ionicons name="time-outline" size={26} color={theme.colors.bodyText} />
                </View>
                <Text style={styles.title} fontType="bold">{t('resetPassword.invalidTitle')}</Text>
                <Text style={styles.description}>{t('resetPassword.invalidText')}</Text>
                <Button size="lg" title={t('resetPassword.requestNew')} onPress={() => router.replace('/(guest)/forgot-password')} style={styles.fullWidth} />
              </>
            ) : (
              <>
                <View style={styles.iconWrap}>
                  <Ionicons name="lock-closed-outline" size={26} color={theme.colors.bodyText} />
                </View>
                <Text style={styles.title} fontType="bold">{t('resetPassword.title')}</Text>
                <Text style={styles.description}>{t('resetPassword.description', { min: MIN_LENGTH })}</Text>

                {!!error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={15} color={theme.colors.errorText} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                <Text style={styles.label} fontType="medium">{t('resetPassword.newPassword')}</Text>
                <View style={styles.passwordRow}>
                  <TextInput
                    style={styles.passwordInput}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry={!visible}
                    autoComplete="new-password"
                    placeholderTextColor={theme.colors.disabledText}
                  />
                  <Pressable onPress={() => setVisible(v => !v)} style={styles.eye} accessibilityLabel={t('resetPassword.showPassword')}>
                    <Feather name={visible ? 'eye' : 'eye-off'} size={18} color={theme.colors.iconColor} />
                  </Pressable>
                </View>

                <Text style={[styles.label, styles.labelSpaced]} fontType="medium">{t('resetPassword.confirmPassword')}</Text>
                <TextInput
                  style={styles.input}
                  value={confirm}
                  onChangeText={setConfirm}
                  onSubmitEditing={save}
                  secureTextEntry={!visible}
                  autoComplete="new-password"
                  placeholderTextColor={theme.colors.disabledText}
                />

                <Button size="lg" title={t('resetPassword.save')} onPress={save} loading={saving} disabled={saving} style={styles.submit} />
                <Text style={styles.note}>{t('resetPassword.signOutNote')}</Text>
              </>
            )}
          </Card>
        </ScrollView>
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.pageBackground },
  scrollContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing(3) },
  scrollContentMobile: { padding: 0, paddingTop: theme.spacing(2), justifyContent: 'flex-start' },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    padding: theme.spacing(5),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  mobileCard: { borderWidth: 0, borderRadius: 0, backgroundColor: theme.colors.pageBackground, maxWidth: '100%', padding: theme.spacing(3) },
  iconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    marginBottom: theme.spacing(3),
  },
  title: { fontSize: Platform.OS === 'web' ? 26 : 22, color: theme.colors.headingText, textAlign: 'center', marginBottom: theme.spacing(1) },
  description: { fontSize: 15, color: theme.colors.bodyText, textAlign: 'center', lineHeight: 22, marginBottom: theme.spacing(3) },
  label: { fontSize: 14, color: theme.colors.headingText, marginBottom: theme.spacing(1), marginLeft: 4 },
  labelSpaced: { marginTop: theme.spacing(2) },
  input: { borderColor: theme.colors.cardBorder, borderWidth: 1, backgroundColor: theme.colors.pageBackground, color: theme.colors.headingText },
  passwordRow: { position: 'relative', justifyContent: 'center' },
  passwordInput: {
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    backgroundColor: theme.colors.pageBackground,
    color: theme.colors.headingText,
    paddingRight: theme.spacing(6),
  },
  eye: { position: 'absolute', right: theme.spacing(1.5), padding: 6 },
  submit: { marginTop: theme.spacing(3) },
  fullWidth: { width: '100%' },
  note: { marginTop: theme.spacing(2), fontSize: 12, color: theme.colors.disabledText, textAlign: 'center', lineHeight: 18 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.errorBackground,
  },
  errorText: { flex: 1, fontSize: 13, color: theme.colors.errorText },
});
