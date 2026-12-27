import React, { useState, useEffect } from 'react';
import { OnboardingLayout } from '../../../components/OnboardingSteps';
import { View, StyleSheet, ActivityIndicator, ScrollView, Platform, Dimensions, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../../utils/supabase';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { theme } from '../../../theme';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { useSession } from '../../../context/AuthContext';
import { Text } from '../../../components/Themed';
import { useTranslation } from 'react-i18next';
import { GuestHeader } from '~/components/GuestHeader';
import { Ionicons } from '@expo/vector-icons';

const { width } = Dimensions.get('window');

export default function PaymentSuccess() {
  const { session_id } = useLocalSearchParams();
  const router = useRouter();
  const { refreshUser, user, userRole, userCompanyId } = useSession();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isMobile = width < 640;

  const [status, setStatus] = useState('verifying');
  const [isUpdate, setIsUpdate] = useState(false);
  const [error, setError] = useState('');
  const [isReadyToRedirect, setIsReadyToRedirect] = useState(false);

  useEffect(() => {
    const checkInitialSession = async () => {
      // Check if session exists in storage immediately on load
      const { data: { session: storageSession } } = await supabase.auth.getSession();
      
      // If no session, try to refresh
      if (!storageSession) {
        await supabase.auth.refreshSession();
      }
    };
    
    checkInitialSession();
    
    if (session_id) {
      verifyPayment();
    } else {
      setStatus('failed');
      setError(t('payment.noSessionId', 'No session ID provided.'));
    }
  }, [session_id]);

  // Wait for user context to be populated before redirecting
  useEffect(() => {
    if (isReadyToRedirect && user && status === 'success') {
      const targetRoute = isUpdate ? '/(manager)/account' : '/(manager)/company-setup';
      
      setTimeout(() => {
        router.push(targetRoute);
      }, 2000);
    }
  }, [isReadyToRedirect, user, userRole, status, isUpdate]);

  const verifyPayment = async () => {
    setStatus('verifying');
    try {
      const { data, error: funcError } = await supabase.functions.invoke('verify-checkout-session', {
        body: { session_id },
      });

      if (funcError) {
        const genericErrorMessage = t('payment.genericVerificationError', 'Payment verification failed due to an internal error. Please try again or contact support.');
        if (funcError.message.includes('Edge Function returned a non-2xx status code') || funcError.message.includes('Function threw an error')) {
            throw new Error(genericErrorMessage);
        }
        throw funcError;
      }

      if (data.status === 'success') {
        setIsUpdate(data.type === 'seat_increase');
        setStatus('success');

        if (Platform.OS === 'web') {
          localStorage.removeItem('pendingSubscription');
        }
        
        // Refresh to get updated subscription status
        await refreshUser();
        
        // Verify session was refreshed
        const { data: { user: finalUser } } = await supabase.auth.getUser();
        
        if (!finalUser) {
          setError(t('payment.sessionLost', 'Session refresh failed. Please log in again.'));
          return;
        }

        // Signal that we're ready to redirect once context updates
        setIsReadyToRedirect(true);
      } else {
        setStatus('failed');
        setError(data.message || t('payment.verificationFailed', 'Payment verification failed.'));
      }
    } catch (err: any) {
      console.error("Verification Error:", err);
      setStatus('failed');
      const errorMessage = err.message || t('payment.verificationError', 'An unexpected error occurred during verification.');
      
      const genericErrorMessage = t('payment.genericVerificationError', 'Payment verification failed due to an internal error. Please try again or contact support.');
      if (errorMessage.includes('Edge Function returned a non-2xx status code') || errorMessage.includes('Function threw an error')) {
        setError(genericErrorMessage);
      } else {
        setError(errorMessage);
      }
    }
  };

  const renderContent = () => {
    switch (status) {
      case 'verifying':
        return (
          <>
            <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginBottom: theme.spacing(3) }}/>
            <Text style={styles.statusText} fontType='medium'>{t('payment.verifying', 'Verifying your payment...')}</Text>
          </>
        );
      case 'success':
        // Check if payment succeeded but session was lost (new tab scenario)
        const needsLogin = !user;
        
        return (
          <>
            <View style={styles.iconCircle}>
              <Ionicons name="checkmark" size={40} color={theme.statusColors.successText} />
            </View>
            <Text style={styles.title} fontType='bold'>
                {isUpdate ? t('payment.capacityUpdatedTitle') : t('payment.successTitle')}
            </Text>
            <Text style={styles.description} fontType='regular'>
                {needsLogin 
                  ? t('payment.successDescriptionNeedsLogin', 'Your payment was successful! Please log in to continue setting up your company.')
                  : isUpdate
                    ? t('payment.capacityUpdatedDescription')
                    : t('payment.successDescription')
                }
            </Text>
            {!needsLogin && (
              <Text style={[styles.description, { fontSize: 14, color: theme.colors.disabledText, marginTop: -theme.spacing(2) }]} fontType='regular'>
                  {t('payment.redirecting', 'Redirecting in 2 seconds...')}
              </Text>
            )}
            <Button size="lg"
              title={needsLogin 
                ? t('payment.loginToContinue', 'Log In to Continue')
                : isUpdate ? t('payment.backToAccount') : t('payment.continueToSetup')
              }
              onPress={() => router.replace(needsLogin 
                ? '/(guest)/login' 
                : isUpdate ? '/(manager)/account' : '/(manager)/company-setup'
              )}
              style={styles.ctaButton}
            />
          </>
        );
      case 'failed':
        return (
          <>
            <View style={[styles.iconCircle, { backgroundColor: theme.colors.errorBackground }]}>
              <Ionicons name="close" size={40} color={theme.colors.errorText} />
            </View>
            <Text style={styles.title} fontType='bold'>{t('payment.failedTitle', 'Payment Failed')}</Text>
            <View style={styles.errorContainer}>
                <Text style={styles.errorText} fontType='regular'>{error}</Text>
            </View>
            <Button size="lg"
              title={t('payment.tryAgain', 'Try Again')}
              onPress={() => router.replace(isUpdate ? '/(manager)/account' : '/subscription/setup')}
              style={styles.ctaButton}
            />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="content" noMenu />

        <ScrollView contentContainerStyle={styles.scrollContent}>
          <OnboardingLayout step="plan" completed>
            <View style={styles.mainContent}>
              <Card style={isMobile ? [styles.statusCard, styles.mobileCard] : styles.statusCard}>
                  {renderContent()}
              </Card>
            </View>
          </OnboardingLayout>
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
    padding: theme.spacing(3),
    paddingBottom: theme.spacing(8),
  },
  mainContent: {
    alignItems: 'center',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  statusCard: {
    width: '100%',
    maxWidth: 450,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    padding: theme.spacing(5),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
    ...Platform.select({
        web: {
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: 0.05,
            shadowRadius: 20,
        },
        native: {
            elevation: 10,
        },
    }),
  },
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
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: theme.statusColors.successBackground,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing(3),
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
    lineHeight: 24,
  },
  statusText: {
    fontSize: 18,
    color: theme.colors.bodyText,
    textAlign: 'center',
  },
  errorContainer: {
    backgroundColor: theme.colors.errorBackground,
    borderRadius: theme.radius.md,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.errorText,
    width: '100%',
  },
  errorText: {
    color: theme.colors.errorText,
    textAlign: 'center',
    fontSize: 14,
  },
  ctaButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    width: '100%',
    height: 52,
    justifyContent: 'center',
  },
});
