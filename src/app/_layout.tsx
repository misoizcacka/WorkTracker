import 'react-native-get-random-values';
import 'react-native-gesture-handler';
import React, { useEffect, useState, useCallback, useRef } from 'react'; // Added useState, useCallback, useRef
import { Stack, useRouter, useSegments } from 'expo-router';
import { SessionProvider, useSession } from '../context/AuthContext';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmployeesProvider } from '../context/EmployeesContext';
import { ProjectsProvider } from '../context/ProjectsContext';
import { AssignmentsProvider } from '../context/AssignmentsContext';
import { InvitesProvider } from '../context/InvitesContext';
import { TimeOffProvider } from '../context/TimeOffContext';
import { Platform, View, Text, TouchableOpacity } from 'react-native';
import { StatusBar } from 'expo-status-bar';

// Conditionally import KeyboardProvider only for native
let KeyboardProvider: React.ComponentType<{ children: React.ReactNode }> | null = null;
if (Platform.OS !== 'web') {
  try {
    const { KeyboardProvider: NativeKeyboardProvider } = require('react-native-keyboard-controller');
    KeyboardProvider = NativeKeyboardProvider;
  } catch (e) {
    console.warn('KeyboardProvider not available:', e);
  }
}

import { I18nextProvider } from 'react-i18next';
import i18n, { loadPersistedLanguage } from '../i18n';
import { syncNativeStrings } from '../utils/autoCheckIn';
import { theme } from '../theme';

import Toast, { ToastConfig } from 'react-native-toast-message';

import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { Asset } from 'expo-asset';
import { Ionicons } from '@expo/vector-icons';

// Import specific font weights from @expo-google-fonts/work-sans
import {
  WorkSans_100Thin,
  WorkSans_300Light,
  WorkSans_400Regular,
  WorkSans_700Bold, // Re-add WorkSans_700Bold
} from '@expo-google-fonts/work-sans';

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

// iOS only: without a handler, iOS hides local notifications while the app is open. The native tracker posts
// the "Working at ..." notification at check-in (always with the app open), so it was never visible on iPhone.
// Android shows its own foreground-service notification and is not affected.
if (Platform.OS === 'ios') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

type ToastVariant = {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string; // icon colour
  tint: string; // icon circle background
};

const TOAST_VARIANTS: Record<'success' | 'error' | 'info', ToastVariant> = {
  success: { icon: 'checkmark-circle', color: '#16A34A', tint: 'rgba(22, 163, 74, 0.2)' },
  // Lighter red than before: #c00000 on the dark card is only ~2.7:1, #ef4444 is ~4.6:1.
  error: { icon: 'close-circle', color: '#ef4444', tint: 'rgba(239, 68, 68, 0.2)' },
  info: { icon: 'information-circle', color: '#3b82f6', tint: 'rgba(59, 130, 246, 0.2)' },
};

// Android draws the elevation shadow through translucent fills, so use an opaque fill there.
const TOAST_BACKGROUND = Platform.OS === 'android' ? '#1A1A1C' : 'rgba(26, 26, 28, 0.92)';

type GlassToastProps = {
  variant: keyof typeof TOAST_VARIANTS;
  text1?: string;
  text2?: string;
  onPress?: () => void;
  hide?: () => void;
};

function GlassToast({ variant, text1, text2, onPress, hide }: GlassToastProps) {
  const { icon, color, tint } = TOAST_VARIANTS[variant];

  return (
    <View style={{ paddingHorizontal: 16, alignItems: 'center' }}>
      <TouchableOpacity
        activeOpacity={0.9}
        // Custom renderers must wire onPress themselves. Tapping runs the caller's
        // action (if any) and then dismisses the toast.
        onPress={() => {
          onPress?.();
          hide?.();
        }}
        accessibilityRole="alert"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          width: '100%',
          maxWidth: 400,
          paddingVertical: 14,
          paddingHorizontal: 16,
          borderRadius: 16,
          backgroundColor: TOAST_BACKGROUND,
          gap: 12,
          ...Platform.select({
            ios: {
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.3,
              shadowRadius: 12,
            },
            android: {
              elevation: 8,
            },
            web: {
              boxShadow: '0 4px 24px rgba(0, 0, 0, 0.3)',
            },
          }),
          borderWidth: 1,
          borderColor: 'rgba(255, 255, 255, 0.12)',
        }}
      >
        <View style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tint,
        }}>
          <Ionicons name={icon} size={28} color={color} />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={{
            fontSize: 16,
            fontFamily: theme.font['bold'],
            color: '#ffffff',
            letterSpacing: -0.3,
            marginBottom: 2,
          }}>
            {text1}
          </Text>
          {text2 ? (
            <Text style={{
              fontSize: 14,
              fontFamily: theme.font['regular'],
              color: 'rgba(255, 255, 255, 0.85)',
              letterSpacing: -0.2,
              lineHeight: 20,
            }} numberOfLines={3}>
              {text2}
            </Text>
          ) : null}
        </View>
      </TouchableOpacity>
    </View>
  );
}

const toastConfig: ToastConfig = {
  success: (props) => <GlassToast variant="success" {...props} />,
  error: (props) => <GlassToast variant="error" {...props} />,
  info: (props) => <GlassToast variant="info" {...props} />,
};

// The library's default topOffset is a fixed 40 and ignores the notch / status bar.
// Must render inside SafeAreaProvider to read the insets.
function AppToast() {
  const insets = useSafeAreaInsets();
  return <Toast config={toastConfig} topOffset={Math.max(insets.top + 8, 40)} />;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    'WorkSans-Thin': WorkSans_100Thin,
    'WorkSans-Light': WorkSans_300Light,
    'WorkSans-Regular': WorkSans_400Regular,
    'WorkSans-Bold': WorkSans_700Bold, // Map 'WorkSans-Bold' to 700
    // Add other fonts if necessary
  });

  const [assetsLoaded, setAssetsLoaded] = useState(false);

  // Re-render the entire tree when language changes so hardcoded strings update
  const [langKey, setLangKey] = useState(i18n.language);
  useEffect(() => {
    const handler = (lng: string) => setLangKey(lng);
    i18n.on('languageChanged', handler);
    return () => { i18n.off('languageChanged', handler); };
  }, []);

  // Native notifications (tracking, automatic check-in) can't use i18next. Send them the texts
  // in the current language, at start and after every language change.
  useEffect(() => {
    syncNativeStrings(i18n.t.bind(i18n));
  }, [langKey]);

  // Preload images and icon fonts before showing the app
  useEffect(() => {
    async function preload() {
      try {
        await Promise.all([
          Asset.loadAsync([
            require('../../assets/koordinatelogo.png'),
            require('../../assets/koordinateappicon.png'),
          ]),
          Ionicons.loadFont(),
        ]);
      } catch (e) {
        console.warn('Asset preload error:', e);
      } finally {
        setAssetsLoaded(true);
      }
    }
    preload();
  }, []);

  useEffect(() => {
    if (fontsLoaded && assetsLoaded) {
      loadPersistedLanguage();
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, assetsLoaded]);

  useEffect(() => {
    if (fontError) {
      console.error('Error loading fonts:', fontError);
      SplashScreen.hideAsync();
    }
  }, [fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }


  return (
    <SafeAreaProvider>
      {KeyboardProvider ? (
        <KeyboardProvider>
          <SessionProvider>
            <I18nextProvider i18n={i18n} key={langKey}>
              <EmployeesProvider>
                <ProjectsProvider>
                  <AssignmentsProvider>
                    <InvitesProvider>
                      <TimeOffProvider>
                        <Main />
                      </TimeOffProvider>
                    </InvitesProvider>
                  </AssignmentsProvider>
                </ProjectsProvider>
              </EmployeesProvider>
            </I18nextProvider>
          </SessionProvider>
          <AppToast />
        </KeyboardProvider>
      ) : (
        <>
          <SessionProvider>
            <I18nextProvider i18n={i18n} key={langKey}>
              <EmployeesProvider>
                <ProjectsProvider>
                  <AssignmentsProvider>
                    <InvitesProvider>
                      <TimeOffProvider>
                        <Main />
                      </TimeOffProvider>
                    </InvitesProvider>
                  </AssignmentsProvider>
                </ProjectsProvider>
              </EmployeesProvider>
            </I18nextProvider>
          </SessionProvider>
          <AppToast />
        </>
      )}
    </SafeAreaProvider>
  );
}

  function Main() {
    const { user, isLoading, userCompanyId, isCompanyIdLoading, userRole, isCompanyDetailsComplete, refreshUser } = useSession()!;
    const segments = useSegments() as string[];
    const router = useRouter();
    const [isCreatingCompany, setIsCreatingCompany] = useState(false);

    // Handle post-verification company creation
    useEffect(() => {
      const setupCompanyAfterVerification = async () => {
        if (isCreatingCompany) return;
        if (!user || !user.email_confirmed_at) return;
        if (userRole !== 'owner') return;
        if (userCompanyId) return;
        if (isCompanyIdLoading) return;
        // The verify-email screen creates the company itself when the email is confirmed.
        if (segments[0] === 'auth' && segments[1] === 'verify-email') return;

        setIsCreatingCompany(true);
        
        try {
          const { supabase } = await import('../utils/supabase');
          const { logConsent } = await import('../services/consent');
          
          // Check if company already exists
          const { data: existingEmployee } = await supabase
            .from('employees')
            .select('company_id')
            .eq('id', user.id)
            .maybeSingle();

          if (existingEmployee?.company_id) {
            await refreshUser();
            router.replace('/subscription/setup');
            return;
          }

          // Log GDPR consent
          await Promise.all([
            logConsent({ userId: user.id, consentType: 'terms' }),
            logConsent({ userId: user.id, consentType: 'privacy' }),
            logConsent({ userId: user.id, consentType: 'dpa' }),
          ]);

          // Get current session to ensure JWT is fresh
          const { data: sessionData } = await supabase.auth.getSession();
          console.log('[Edge Function Call] Has session:', !!sessionData.session);
          console.log('[Edge Function Call] User email confirmed:', user.email_confirmed_at);

          const { data, error } = await supabase.functions.invoke('create-owner-and-company', {
            body: {
              userId: user.id,
              fullName: user.user_metadata?.full_name ?? '',
              email: user.email ?? '',
              companyName: 'New Company',
            },
          });

          if (error) {
            console.error('[Edge Function Call] Error:', error);
            await refreshUser();
            router.replace('/subscription/setup');
          } else {
            console.log('[Edge Function Call] Success:', data);
            await refreshUser();
            router.replace(data?.company?.id
              ? { pathname: '/subscription/setup', params: { companyId: data.company.id } }
              : '/subscription/setup'
            );
          }
        } catch (err) {
          await refreshUser();
          router.replace('/subscription/setup');
        } finally {
          setIsCreatingCompany(false);
        }
      };

      setupCompanyAfterVerification();
    }, [user, userCompanyId, isCompanyIdLoading, userRole, isCreatingCompany, segments]);

    const lastRouteCheckRef = useRef<string>('');
    
    useEffect(() => {
      if (isLoading || isCompanyIdLoading) return;

      const inAuthGroup = segments[0] === '(guest)' || segments[0] === 'auth' || segments[0] === 'onboarding' || segments[0] === 'join';
      const inPaymentFlow = segments[0] === '(guest)' && segments.includes('payment');
      const inPaymentSuccess = inPaymentFlow && segments.includes('success');
      const inSubscriptionFlow = segments[0] === 'subscription';
      const inManagerApp = segments[0] === '(manager)';
      const inWorkerApp = segments[0] === '(worker)';
      const inMobileOnly = segments[0] === 'mobile-only';
      const onDownloadPage = segments[0] === 'download';
      const onCompanySetup = inManagerApp && segments.length > 1 && segments[1] === 'company-setup';
      
      // Public guest pages that logged-in users can access
      const inGuestGroup = segments[0] === '(guest)';
      const onLoginPage = inGuestGroup && segments.includes('login');
      const onSignupPage = inGuestGroup && (segments.includes('signup') || segments.some(s => s === 'auth' && segments.includes('signup')));
      const onPublicGuestPage = inGuestGroup && !onLoginPage && !onSignupPage;
      
      // Create a fingerprint of the current state to prevent unnecessary re-runs
      const stateFingerprint = `${segments.join('/')}_${userRole}_${user?.app_metadata?.subscription_status}_${isCompanyDetailsComplete}_${!!user}`;
      if (lastRouteCheckRef.current === stateFingerprint) {
        return;
      }
      lastRouteCheckRef.current = stateFingerprint;

      // Allow public access to download page
      if (onDownloadPage) {
        return;
      }

      // The reset link signs the user in with a short recovery session; let them finish
      // setting the new password instead of sending them into the app (or to /mobile-only).
      if (segments[0] === 'auth' && segments[1] === 'reset-password') {
        return;
      }

      // 1. Not logged in → guest
      if (!user) {
        if (!inAuthGroup) {
          router.replace(Platform.OS !== 'web' ? '/(guest)/login' : '/(guest)/');
        }
        return;
      }

      // 1b. Logged in but email not verified → verify-email screen
      if (user && !user.email_confirmed_at) {
        const inVerifyEmail = segments[0] === 'auth' && segments.length > 1 && segments[1] === 'verify-email';
        if (!inVerifyEmail) {
          router.replace({
            pathname: '/auth/verify-email',
            params: { email: user.email ?? '' }
          });
        }
        return;
      }
      
      // 1c. Logged in users trying to access login/signup → redirect to their app
      if (user && (onLoginPage || onSignupPage)) {
        router.replace(userRole === 'worker' ? '/(worker)/home' : '/(manager)/dashboard');
        return;
      }
      
      // 1d. Logged in users on public guest pages → allow access (don't redirect)
      if (user && onPublicGuestPage) {
        return;
      }

      // 2. Worker on web → mobile-only
      if (Platform.OS === 'web' && userRole === 'worker' && !inMobileOnly) {
        router.replace('/mobile-only');
        return;
      }

      const subscriptionStatus = user.app_metadata?.subscription_status;
      const companySetupComplete = isCompanyDetailsComplete || !!user.user_metadata?.company_setup_complete;

      // 3. Owner without subscription → subscription setup
      if (userRole === 'owner' && subscriptionStatus !== 'active') {
        if (!inSubscriptionFlow && !inPaymentFlow) {
          router.replace('/subscription/setup');
        }
        return;
      }

      // 3b. On payment success page → don't redirect
      if (inPaymentSuccess) {
        return;
      }

      // 4. Owner with subscription but company not set up → company-setup
      if (userRole === 'owner' && subscriptionStatus === 'active' && !companySetupComplete) {
        if (!inManagerApp && !inPaymentFlow && !inSubscriptionFlow) {
          router.replace('/(manager)/company-setup');
        } else if (onCompanySetup) {
          // Already on company-setup, stay here
        }
        return;
      }

      // 5. Fully set up → send to app (unless already in app or on guest pages)
      if (user && userRole) {
        if (!inManagerApp && !inWorkerApp && !inMobileOnly && !onPublicGuestPage) {
          router.replace(userRole === 'worker' ? '/(worker)/home' : '/(manager)/dashboard');
        }
      }
    }, [user, segments, isLoading, isCompanyIdLoading, userRole, userCompanyId, isCompanyDetailsComplete]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.pageBackground }} edges={['top']}>
      <StatusBar style="dark" />
      <Stack screenOptions={{
        headerShown: false,
      }}>
        <Stack.Screen name="download" options={{ headerShown: false }} />
        <Stack.Screen name="(guest)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="join" options={{ headerShown: false }} />
        <Stack.Screen name="subscription" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(manager)" />
        <Stack.Screen name="(worker)" />
      </Stack>
    </SafeAreaView>
  );
}
