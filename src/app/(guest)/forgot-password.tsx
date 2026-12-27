import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, useWindowDimensions, Platform } from 'react-native';
import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/Themed';
import { TextInput } from '../../components/Input';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import AnimatedScreen from '../../components/AnimatedScreen';
import { GuestHeader } from '../../components/GuestHeader';
import { theme } from '../../theme';
import { supabase } from '../../utils/supabase';

const COOLDOWN_SECONDS = 60;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Where the reset link points. Must be listed in the Supabase "Redirect URLs" allow list;
 * Supabase refuses any other target, so a link can never send the token to someone else's site.
 */
function resetRedirectUrl() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.origin}/auth/reset-password`;
  return 'https://koordinate.app/auth/reset-password';
}

/**
 * Step 1 of a password reset. Always shows the same message, whether or not an account
 * exists for the address, so the page cannot be used to find out who has an account.
 */
export default function ForgotPassword() {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isMobile = width < 640;

  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  const startCooldown = () => {
    setCooldown(COOLDOWN_SECONDS);
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      setCooldown(prev => {
        if (prev <= 1 && timer.current) clearInterval(timer.current);
        return Math.max(0, prev - 1);
      });
    }, 1000);
  };

  const send = async () => {
    const address = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(address)) {
      setError(t('forgotPassword.invalidEmail'));
      return;
    }
    if (sending || cooldown > 0) return;
    setError('');
    setSending(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: resetRedirectUrl() });
      // Only a rate limit is worth telling the user about; anything else gets the neutral message.
      if (resetError && /rate|limit|seconds/i.test(resetError.message)) {
        setError(t('forgotPassword.rateLimited'));
        return;
      }
      setSentTo(address);
      startCooldown();
    } catch {
      setSentTo(address);
      startCooldown();
    } finally {
      setSending(false);
    }
  };

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="auth" authAction="signup" />
        <ScrollView contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]} keyboardShouldPersistTaps="handled">
          <Card style={isMobile ? [styles.card, styles.mobileCard] : styles.card}>
            <View style={styles.iconWrap}>
              <Ionicons name={sentTo ? 'mail-outline' : 'key-outline'} size={26} color={theme.colors.bodyText} />
            </View>

            {sentTo ? (
              <>
                <Text style={styles.title} fontType="bold">{t('forgotPassword.sentTitle')}</Text>
                <Text style={styles.description}>{t('forgotPassword.sentText', { email: sentTo })}</Text>
                <View style={styles.hintBox}>
                  <Text style={styles.hintText}>{t('forgotPassword.sentHint')}</Text>
                </View>
                <Button
                  type="outline"
                  size="lg"
                  title={cooldown > 0 ? t('forgotPassword.resendIn', { seconds: cooldown }) : t('forgotPassword.resend')}
                  onPress={send}
                  disabled={cooldown > 0 || sending}
                  loading={sending}
                  style={styles.fullWidth}
                />
              </>
            ) : (
              <>
                <Text style={styles.title} fontType="bold">{t('forgotPassword.title')}</Text>
                <Text style={styles.description}>{t('forgotPassword.description')}</Text>

                {!!error && (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle-outline" size={15} color={theme.colors.errorText} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                <Text style={styles.label} fontType="medium">{t('login.emailPlaceholder')}</Text>
                <TextInput
                  style={styles.input}
                  placeholder="email@example.com"
                  value={email}
                  onChangeText={setEmail}
                  onSubmitEditing={send}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  spellCheck={false}
                  placeholderTextColor={theme.colors.disabledText}
                />
                <Button size="lg" title={t('forgotPassword.sendLink')} onPress={send} loading={sending} disabled={sending} style={styles.submit} />
              </>
            )}

            <Link href="/(guest)/login" asChild>
              <Text style={styles.backLink} fontType="regular">{t('forgotPassword.backToLogin')}</Text>
            </Link>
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
  // Same card as the login page.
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
  input: {
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    backgroundColor: theme.colors.pageBackground,
    color: theme.colors.headingText,
  },
  submit: { marginTop: theme.spacing(3) },
  fullWidth: { width: '100%' },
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
  hintBox: { padding: theme.spacing(1.5), marginBottom: theme.spacing(3), borderRadius: theme.radius.md, backgroundColor: theme.colors.pageBackground },
  hintText: { fontSize: 13, color: theme.colors.bodyText, lineHeight: 19, textAlign: 'center' },
  backLink: { marginTop: theme.spacing(3), textAlign: 'center', fontSize: 14, color: theme.colors.bodyText, textDecorationLine: 'underline' },
});
