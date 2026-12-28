import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator, Alert, ScrollView, Platform, Dimensions, Image, Pressable, TouchableOpacity, useWindowDimensions } from 'react-native';
import { useControlScale } from '../../components/controlScale';
import { TextInput } from '../../components/Input';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useRouter, Link } from 'expo-router';
import { useSession } from '../../context/AuthContext';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import AnimatedScreen from '../../components/AnimatedScreen';
import { Logo } from '~/components/Logo';
import { GuestHeader } from '~/components/GuestHeader';
import { supabase } from '../../utils/supabase';
import { useTranslation } from 'react-i18next';
import { logConsent } from '../../services/consent';
import {
  isRateLimitError,
  isUserAlreadyExistsError,
  isWeakPasswordError,
  isInvalidEmailError,
} from '../../utils/authErrors';

const BREAKPOINT = 900;

export default function Signup() {
  const router = useRouter();
  const { refreshUser, user, userRole } = useSession();
  const { t } = useTranslation();
  // Password boxes draw their own frame, so they take the same height and corners as other inputs.
  const controlScale = useControlScale();
  const passwordBoxSize = { height: controlScale.md.height, minHeight: controlScale.md.height, borderRadius: controlScale.radius };
  const { width } = useWindowDimensions();
  const isLargeScreen = width > BREAKPOINT;
  const isMobile = width < 640;

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ fullName?: string; email?: string; password?: string; general?: string }>({});

  // Redirect if already logged in
  useEffect(() => {
    if (user) {
      // User is already logged in, redirect them to appropriate page
      if (userRole === 'owner') {
        router.replace('/(manager)/dashboard');
      } else if (userRole === 'worker') {
        router.replace('/(worker)/home');
      } else {
        // Unknown role, redirect to home
        router.replace('/');
      }
    }
  }, [user, userRole, router]);

  const handleSignup = async () => {
    if (!accepted || isSubmitting) return;
    const newErrors: { fullName?: string; email?: string; password?: string; } = {};
    if (!fullName) newErrors.fullName = t('signup.errors.fullNameRequired');
    if (!email) {
      newErrors.email = t('signup.errors.emailRequired');
    } else if (!/\S+@\S+\.\S+/.test(email)) {
      newErrors.email = t('signup.errors.emailInvalid');
    }
    if (!password) {
      newErrors.password = t('signup.errors.passwordRequired');
    } else if (password.length < 10) {
      newErrors.password = t('signup.errors.passwordLength');
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            role: 'owner',
          },
        },
      });

      if (error) {
        // Handle specific error cases using proper error codes (not fragile string matching)
        let friendlyError = error.message;
        
        if (isRateLimitError(error)) {
          friendlyError = t('signup.errors.tooManyAttempts');
        } else if (isUserAlreadyExistsError(error)) {
          // User exists but might be unconfirmed - redirect to verify-email screen
          // They can use the "Resend email" button there
          router.replace({
            pathname: '/auth/verify-email',
            params: { email: email }
          });
          return;
        } else if (isInvalidEmailError(error)) {
          friendlyError = t('signup.errors.emailInvalid');
        } else if (isWeakPasswordError(error)) {
          friendlyError = t('signup.errors.passwordWeak');
        }
        
        setErrors({ general: friendlyError });
        return;
      }

      if (data.user) {
        // Check if email verification is required
        if (!data.user.email_confirmed_at) {
          // Email verification required - redirect to verify screen
          // create-owner-and-company will run AFTER email is verified
          router.replace({
            pathname: '/auth/verify-email',
            params: { email: email }
          });
          return;
        }

        // Email already confirmed (e.g. confirmations disabled) - run setup immediately
        await Promise.all([
          logConsent({ userId: data.user.id, consentType: 'terms' }),
          logConsent({ userId: data.user.id, consentType: 'privacy' }),
          logConsent({ userId: data.user.id, consentType: 'dpa' }),
        ]);

        const { data: edgeFunctionData, error: edgeFunctionError } = await supabase.functions.invoke('create-owner-and-company', {
          body: {
            userId: data.user.id,
            fullName: fullName,
            email: email,
            companyName: "New Company",
          }
        });

        if (edgeFunctionError) {
          setErrors({ general: t('signup.failedToFinalizeSetup') });
          return;
        }

        const { company } = edgeFunctionData;
        router.replace({ pathname: '/subscription/setup', params: { companyId: company.id } });
        refreshUser().catch((refreshError) => {
          console.error('Failed to refresh user after signup:', refreshError);
        });
      } else {
        setErrors({ general: t('signup.checkEmailConfirmation') });
      }
    } catch (error: any) {
      setErrors({ general: error.message || t('signup.unexpectedError') });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="auth" authAction="signin" />

        <ScrollView contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]}>
          <View style={styles.mainLayout}>
            {/* Left Column: Reassurance (Desktop Only) */}
            {isLargeScreen && (
              <View style={styles.marketingColumn}>
                <View style={styles.reassurancePanel}>
                  <Text style={styles.reassuranceTitle} fontType="bold">
                    {t('signup.reassuranceTitle')}
                  </Text>
                  <Text style={styles.reassuranceSubtitle} fontType="regular">
                    {t('signup.reassuranceSubtitle')}
                  </Text>

                  <View style={styles.trustList}>
                    {[
                      { icon: 'checkmark-circle-outline', key: 'signup.trustSetupTime' },
                      { icon: 'phone-portrait-outline', key: 'signup.trustInviteWorkers' },
                      { icon: 'shield-checkmark-outline', key: 'signup.trustGdpr' },
                      { icon: 'close-circle-outline', key: 'signup.trustNoLockIn' },
                    ].map((item, i) => (
                      <View key={i} style={styles.trustItem}>
                        <Ionicons name={item.icon as any} size={20} color={theme.colors.primary} />
                        <Text style={styles.trustText} fontType="regular">{t(item.key)}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            )}

            {/* Right Column: Sign Up Form */}
            <View style={styles.formColumn}>
              <Card style={isMobile ? [styles.signupCard, styles.mobileCard] : styles.signupCard}>
                <Text style={styles.title} fontType="bold">{t('signup.createYourAccount')}</Text>
                <Text style={styles.description} fontType="regular">{t('signup.registerManagerAccount')}</Text>

                {errors.general && (
                  <View style={styles.errorContainer}>
                    <Text style={styles.errorText} fontType="regular">{errors.general}</Text>
                  </View>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="medium">{t('signup.fullNamePlaceholder')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="John Doe"
                    value={fullName}
                    onChangeText={setFullName}
                    autoCapitalize="words"
                    autoComplete="name"
                    placeholderTextColor={theme.colors.disabledText}
                    accessibilityLabel="Full name"
                  />
                  {errors.fullName && <Text style={styles.fieldError} fontType="regular">{errors.fullName}</Text>}
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="medium">{t('signup.emailAddressPlaceholder')}</Text>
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
                  <Text style={styles.label} fontType="medium">{t('signup.passwordPlaceholder')}</Text>
                  <View style={[styles.passwordInputContainer, passwordBoxSize]}>
                    <TextInput
                      style={styles.passwordInput}
                      placeholder="••••••••"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry={!passwordVisible}
                      autoComplete="new-password"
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

                <Text style={styles.legalConsent} fontType="regular">
                  {/* Terms and DPA are agreed to; the Privacy Policy is information (Art. 13 GDPR), not something to accept. */}
                  {t('signup.legalAgreePrefix')}{' '}
                  <Link href="/(guest)/terms" asChild>
                    <Text style={styles.legalLink} fontType="regular">{t('signup.termsOfService')}</Text>
                  </Link>
                  {' '}{t('signup.legalAgreeAnd')}{/[’']$/.test(t('signup.legalAgreeAnd')) ? '' : ' '}
                  <Link href="/(guest)/dpa" asChild>
                    <Text style={styles.legalLink} fontType="regular">{t('signup.dataProcessingAgreement')}</Text>
                  </Link>
                  {t('signup.legalAgreeSuffix')}{' '}
                  {t('signup.legalPrivacyPrefix')}{' '}
                  <Link href="/(guest)/privacy" asChild>
                    <Text style={styles.legalLink} fontType="regular">{t('signup.privacyPolicy')}</Text>
                  </Link>
                  {t('signup.legalPrivacySuffix')}
                </Text>

                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: accepted }}
                  accessibilityLabel={t('signup.legalConfirmation')}
                  disabled={isSubmitting}
                  onPress={() => setAccepted(value => !value)}
                  style={styles.confirmation}
                >
                  <Feather name={accepted ? 'check-square' : 'square'} size={20} color={theme.colors.primary} />
                  <Text style={styles.confirmationText} fontType="regular">{t('signup.legalConfirmation')}</Text>
                </Pressable>

                <Button size="lg"
                  onPress={handleSignup}
                  disabled={!accepted || isSubmitting}
                  style={styles.signupButton}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.signupButtonText} fontType="regular">{t('signup.continueButton')}</Text>
                  )}
                </Button>

                <View style={styles.signInLinkContainer}>
                  <Text style={styles.signInText} fontType="regular">{t('signup.alreadyHaveAccount')}</Text>
                  <Link href="/(guest)/login" asChild>
                    <TouchableOpacity>
                      <Text style={styles.signInLink} fontType="regular">{t('signup.signInLink')}</Text>
                    </TouchableOpacity>
                  </Link>
                </View>
              </Card>
            </View>
          </View>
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
    padding: theme.spacing(3),
    justifyContent: 'center',
  },
  mainLayout: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
    gap: theme.spacing(8),
  },
  marketingColumn: {
    flex: 1,
    maxWidth: 500,
  },
  reassurancePanel: {
    flex: 1,
    borderRadius: theme.radius.xl,
    padding: theme.spacing(5),
    gap: theme.spacing(4),
    justifyContent: 'center',
  },
  reassuranceTitle: {
    fontSize: 30,
    lineHeight: 40,
    color: theme.colors.headingText,
  },
  reassuranceSubtitle: {
    fontSize: 15,
    lineHeight: 26,
    color: theme.colors.bodyText,
  },
  trustList: {
    gap: theme.spacing(2.5),
    marginTop: theme.spacing(1),
  },
  trustItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1.5),
  },
  trustText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 22,
    color: theme.colors.bodyText,
  },
  formColumn: {
    flex: 1,
    maxWidth: 450,
    width: '100%',
  },
  signupCard: {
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
      },
      native: {
        elevation: 10,
      }
    }),
  },
  // On narrow screens: no card chrome — form sits directly on the page background
  mobileCard: {
    borderWidth: 0,
    borderRadius: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    elevation: 0,
    backgroundColor: theme.colors.pageBackground,
    padding: theme.spacing(3),
  },
  scrollContentMobile: {
    padding: 0,
    paddingTop: theme.spacing(1),
  },
  title: {
    fontSize: 28,
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(1),
  },
  description: {
    fontSize: 16,
    color: theme.colors.bodyText,
    textAlign: 'center',
    marginBottom: theme.spacing(4),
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
  inputGroup: {
    marginBottom: theme.spacing(2),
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
    height: '100%',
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
  signupButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    height: 52,
    marginTop: theme.spacing(2),
    justifyContent: 'center',
  },
  signupButtonText: {
    color: 'white',
    fontSize: 16,
  },
  signInLinkContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: theme.spacing(3),
    gap: 4,
  },
  signInText: {
    fontSize: 14,
    color: theme.colors.bodyText,
  },
  signInLink: {
    fontSize: 14,
    color: theme.colors.primary,
  },
  confirmation: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    marginVertical: theme.spacing(1),
  },
  confirmationText: {
    flex: 1,
    marginLeft: theme.spacing(1),
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.iconColor,
  },
  legalConsent: {
    fontSize: 12,
    color: theme.colors.disabledText,
    textAlign: 'center',
    marginTop: theme.spacing(2),
    lineHeight: 18,
  },
  legalLink: {
    fontSize: 12,
    color: theme.colors.primary,
  },
});
