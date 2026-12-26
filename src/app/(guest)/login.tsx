import React, { useState, useEffect, useContext } from 'react';
import { View, StyleSheet, ActivityIndicator, ScrollView, Platform, Dimensions, Image, Pressable, TouchableOpacity, Linking, useWindowDimensions } from 'react-native';
import { TextInput } from '../../components/Input';
import { Feather } from '@expo/vector-icons';
import { useRouter, Link } from 'expo-router';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import AnimatedScreen from '../../components/AnimatedScreen';
import { Logo } from '~/components/Logo';
import { GuestHeader } from '~/components/GuestHeader';
import { supabase } from '../../utils/supabase';
import { useSession } from '../../context/AuthContext';
import { useTranslation } from 'react-i18next';
import { InvitesContext } from '../../context/InvitesContext';
import { normalizeInviteCode } from '../../utils/invites';
import { isEmailNotConfirmedError } from '../../utils/authErrors';

const { width } = Dimensions.get('window');

export default function Login() {
  const { refreshUser, user, userRole } = useSession()!;
  const router = useRouter();
  const { t } = useTranslation();
  const invitesContext = useContext(InvitesContext);
  const { width } = useWindowDimensions();
  const isMobile = width < 640;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; general?: string }>({});
  const [showPaymentSuccessMessage, setShowPaymentSuccessMessage] = useState(false);

  // Check if user just completed payment in a different tab
  useEffect(() => {
    if (Platform.OS === 'web') {
      const paymentCompleted = localStorage.getItem('paymentJustCompleted');
      if (paymentCompleted === 'true') {
        setShowPaymentSuccessMessage(true);
        localStorage.removeItem('paymentJustCompleted');
      }
    }
  }, []);

  useEffect(() => {
    if (user) {
      if (userRole === 'manager' || userRole === 'owner') {
        router.replace('/(manager)/dashboard');
      } else if (userRole === 'worker') {
        router.replace('/(worker)/home');
      }
    }
  }, [user, userRole, router]);

  const handleLogin = async () => {
    setErrors({});
    const newErrors: { email?: string; password?: string } = {};
    if (!email) newErrors.email = t('login.errors.emailRequired');
    if (!password) newErrors.password = t('login.errors.passwordRequired');

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        // Check for unconfirmed email using proper error code
        if (isEmailNotConfirmedError(error)) {
          // Redirect to verify-email screen so they can resend
          router.replace({
            pathname: '/auth/verify-email',
            params: { email: email }
          });
          return;
        }
        
        setErrors({ general: t('login.errors.invalidCredentials') });
        console.error('Login error:', error.message);
      } else {
        const signedInRole = data.user?.app_metadata?.role ?? data.user?.user_metadata?.role;

        if (Platform.OS === 'web' && signedInRole === 'worker') {
          router.replace('/mobile-only');
          return;
        }

        await refreshUser();
      }
    } catch (error: any) {
      setErrors({ general: error.message });
      console.error('Unexpected login error:', error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignUp = () => {
    if (Platform.OS === 'web') {
      router.push('/auth/signup');
    } else {
      // On mobile, redirect to browser signup page
      Linking.openURL('https://koordinate.app/auth/signup');
    }
  };

  const handleContinueWithCode = async () => {
    const normalizedCode = normalizeInviteCode(inviteCode);
    if (normalizedCode.length < 6 || normalizedCode.length > 8) {
      setErrors({ general: 'Enter the invite code from your manager (6–8 characters).' });
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const invite = await invitesContext?.getInviteByCode(normalizedCode);
      if (!invite?.token) {
        setErrors({ general: 'That invite code is invalid or has expired.' });
        return;
      }

      router.push(`/join/${invite.token}`);
    } catch (error: any) {
      setErrors({ general: error.message || 'Could not validate that invite code.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (Platform.OS !== 'web') {
    return (
      <AnimatedScreen>
        <View style={styles.container}>
          <View style={styles.header}>
            <Logo />
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent}>
            <Card style={[styles.loginCard, styles.mobileCard]}>
              <View style={styles.mobileIconShell}>
                <Feather name="key" size={26} color={theme.colors.primary} />
              </View>
              <Text style={styles.title} fontType="bold">Worker Access</Text>
              <Text style={styles.description} fontType="regular">
                Enter the invite code from your manager to continue.
              </Text>

              {errors.general && (
                <View style={styles.errorContainer}>
                  <Text style={styles.errorText} fontType="regular">{errors.general}</Text>
                </View>
              )}

              <TextInput
                style={styles.inviteCodeInput}
                value={inviteCode}
                onChangeText={(value) => setInviteCode(normalizeInviteCode(value))}
                placeholder="AB7K92"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={8}
                placeholderTextColor={theme.colors.disabledText}
              />

              <Button size="lg"
                onPress={handleContinueWithCode}
                disabled={isSubmitting}
                loading={isSubmitting}
                title="Continue with Code"
                style={styles.loginButton}
                textStyle={styles.loginButtonText}
              />
            </Card>
          </ScrollView>
        </View>
      </AnimatedScreen>
    );
  }

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="auth" authAction="signup" />

        <ScrollView contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]}>
          <Card style={isMobile ? [styles.loginCard, styles.mobileCard] : styles.loginCard}>
            <Text style={styles.title} fontType="bold">{t('login.loginHeading')}</Text>
            <Text style={styles.description} fontType="regular">{t('login.loginDescription')}</Text>

            {showPaymentSuccessMessage && (
              <View style={styles.successContainer}>
                <Text style={styles.successText} fontType="medium">
                  {t('payment.paymentSuccessful', 'Payment successful! Log in to continue.')}
                </Text>
              </View>
            )}

            {errors.general && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText} fontType="regular">{errors.general}</Text>
              </View>
            )}
            
            <View style={styles.inputGroup}>
              <Text style={styles.label} fontType="medium">{t('login.emailPlaceholder')}</Text>
              <TextInput
                style={styles.input}
                placeholder="email@example.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                spellCheck={false}
                placeholderTextColor={theme.colors.disabledText}
                accessibilityLabel="Email address"
              />
              {errors.email && <Text style={styles.fieldError} fontType="regular">{errors.email}</Text>}
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.label} fontType="medium">{t('login.passwordPlaceholder')}</Text>
              <View style={styles.passwordInputContainer}>
                <TextInput
                  style={styles.passwordInput}
                  placeholder="••••••••"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!passwordVisible}
                  autoComplete="current-password"
                  placeholderTextColor={theme.colors.disabledText}
                  accessibilityLabel="Password"
                />
                <Pressable onPress={() => setPasswordVisible(!passwordVisible)} style={styles.passwordToggle}>
                  <Feather
                    name={passwordVisible ? 'eye' : 'eye-off'}
                    size={20}
                    color={theme.colors.iconColor}
                  />
                </Pressable>
              </View>
              {errors.password && <Text style={styles.fieldError} fontType="regular">{errors.password}</Text>}
            </View>

            {Platform.OS === 'web' && (
              <View style={styles.forgotPasswordContainer}>
                <Link href="/(guest)/forgot-password" asChild>
                  <TouchableOpacity>
                    <Text style={styles.forgotPasswordLink} fontType="regular">{t('login.forgotPassword')}</Text>
                  </TouchableOpacity>
                </Link>
              </View>
            )}

            <Button size="lg"
              onPress={handleLogin}
              disabled={isSubmitting}
              loading={isSubmitting}
              title={t('login.loginButton')}
              style={[styles.loginButton, Platform.OS !== 'web' ? { marginTop: theme.spacing(2) } : {}]}
              textStyle={styles.loginButtonText}
            />

            <Text style={styles.legalConsent} fontType="regular">
              By signing in you agree to our{' '}
              <Link href="/(guest)/terms" asChild>
                <Text style={styles.legalLink} fontType="regular">Terms of Service</Text>
              </Link>
              {' '}and{' '}
              <Link href="/(guest)/privacy" asChild>
                <Text style={styles.legalLink} fontType="regular">Privacy Policy</Text>
              </Link>
              .
            </Text>

            {Platform.OS !== 'web' && (
              <Button size="lg"
                title="Join With Invite"
                onPress={() => router.push('/join')}
                style={styles.joinButton}
                textStyle={styles.joinButtonText}
              />
            )}

            <View style={styles.separatorContainer}>
              <View style={styles.separatorLine} />
              <Text style={styles.separatorText} fontType="regular">{t('login.or')}</Text>
              <View style={styles.separatorLine} />
            </View>

            <Button size="lg"
              title={t('login.signUpButton')}
              onPress={handleSignUp}
              style={styles.signUpButton}
              textStyle={styles.signUpButtonText}
            />
          </Card>
        </ScrollView>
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
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(3),
  },
  loginCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    padding: theme.spacing(5),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    ...Platform.select({
      web: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.05,
        shadowRadius: 20,
      }
    }),
  },
  // On narrow screens (mobile / small browser): no card chrome — just the form on the background
  mobileCard: {
    borderWidth: 0,
    borderRadius: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0,
    backgroundColor: theme.colors.pageBackground,
    maxWidth: '100%',
    padding: theme.spacing(3),
  },
  scrollContentMobile: {
    padding: 0,
    paddingTop: theme.spacing(2),
  },
  title: {
    fontSize: Platform.OS === 'web' ? 28 : 24,
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(1),
  },
  description: {
    fontSize: Platform.OS === 'web' ? 16 : 15,
    color: theme.colors.bodyText,
    textAlign: 'center',
    marginBottom: theme.spacing(4),
  },
  header: {
    alignItems: 'center',
    paddingTop: theme.spacing(4),
    paddingBottom: theme.spacing(2),
    paddingHorizontal: theme.spacing(3),
  },
  mobileIconShell: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.primaryMuted,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing(2),
  },
  inviteCodeInput: {
    height: 54,
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing(2),
    fontSize: 22,
    color: theme.colors.headingText,
    backgroundColor: theme.colors.background,
    letterSpacing: 4,
    textAlign: 'center',
    marginBottom: theme.spacing(2),
  },
  errorContainer: {
    backgroundColor: theme.colors.errorBackground,
    borderRadius: theme.radius.md,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.errorText,
  },
  errorText: {
    color: theme.colors.errorText,
    textAlign: 'center',
    fontSize: 14,
  },
  successContainer: {
    backgroundColor: theme.statusColors.successBackground,
    borderRadius: theme.radius.md,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.success + '40',
  },
  successText: {
    color: theme.statusColors.successText,
    textAlign: 'center',
    fontSize: 14,
  },
  inputGroup: {
    marginBottom: theme.spacing(2.5),
  },
  label: {
    fontSize: 14,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
    marginLeft: 4,
  },
  input: {
    height: 52,
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing(2),
    fontSize: 16,
    color: theme.colors.headingText,
    backgroundColor: theme.colors.background,
  },
  passwordInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderColor: theme.colors.cardBorder,
    borderWidth: 1,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.background,
  },
  passwordInput: {
    flex: 1,
    height: 52,
    paddingHorizontal: theme.spacing(2),
    fontSize: 16,
    color: theme.colors.headingText,
  },
  passwordToggle: {
    padding: theme.spacing(1.5),
  },
  fieldError: {
    color: theme.colors.errorText,
    fontSize: 12,
    marginTop: 4,
    marginLeft: 4,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    marginBottom: theme.spacing(4),
  },
  forgotPasswordLink: {
    color: theme.colors.primary,
    fontSize: 14,
  },
  loginButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    height: 52,
    justifyContent: 'center',
    elevation: 0,
    shadowOpacity: 0,
  },
  loginButtonText: {
    color: 'white',
    fontSize: 16,
  },
  joinButton: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.lg,
    height: 52,
    justifyContent: 'center',
    marginTop: theme.spacing(2),
  },
  joinButtonText: {
    color: theme.colors.headingText,
    fontSize: 16,
  },
  separatorContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: theme.spacing(4),
  },
  separatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.divider,
  },
  separatorText: {
    marginHorizontal: theme.spacing(2),
    color: theme.colors.disabledText,
    fontSize: 14,
  },
  signUpButton: {
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    height: 52,
    justifyContent: 'center',
    elevation: 0,
    shadowOpacity: 0,
  },
  signUpButtonText: {
    color: theme.colors.primary,
    fontSize: 16,
  },
  legalConsent: {
    fontSize: 12,
    color: theme.colors.disabledText,
    textAlign: 'center',
    marginTop: theme.spacing(1.5),
    lineHeight: 18,
  },
  legalLink: {
    fontSize: 12,
    color: theme.colors.primary,
  },
});
