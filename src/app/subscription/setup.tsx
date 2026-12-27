import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, Platform, Dimensions, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Button } from '../../components/Button';
import { theme } from '../../theme';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../context/AuthContext';
import { setStorageItemAsync } from '../../hooks/useStorageState';
import { supabase } from '../../utils/supabase';
import AnimatedScreen from '../../components/AnimatedScreen';
import { GuestHeader } from '~/components/GuestHeader';
import { SkeletonGroup, SkeletonBlock } from '../../components/Skeleton';
import { OnboardingLayout } from '../../components/OnboardingSteps';

const { width } = Dimensions.get('window');
const isLargeScreen = width > 900;

// Define pricing constants from pricing page
const BASE_MONTHLY_FEE = 10; // EUR
const PRICE_PER_WORKER = 6; // EUR
const MAX_WORKERS = 500; // same limit as the manage-subscription page

// Card: radius.xl with spacing(3) padding, so the fields, boxes and button get the nested radius (16).
const CARD_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, CARD_PADDING);

export default function SubscriptionSetupPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, userCompanyId, isCompanyIdLoading, signOut } = useSession();
  const localSearchParams = useLocalSearchParams();
  const localCompanyId = localSearchParams.companyId as string | undefined;

  const currentCompanyId = localCompanyId || userCompanyId;
  const isResolvingCompanyContext = !!user && (!currentCompanyId || isCompanyIdLoading);
  
  const [numWorkers, setNumWorkers] = useState('1');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const estimatedCost = BASE_MONTHLY_FEE + (parseInt(numWorkers || '0') * PRICE_PER_WORKER);

  const handleDecrementWorkers = () => {
    setNumWorkers(prev => {
      const current = parseInt(prev || '0');
      return Math.max(1, current - 1).toString();
    });
  };

  const handleIncrementWorkers = () => {
    setNumWorkers(prev => Math.min(MAX_WORKERS, parseInt(prev || '0') + 1).toString());
  };

  const handleCancel = async () => {
    setIsSubmitting(true);
    try {
      // Call the cleanup Edge Function to delete the user and company
      const { error: cleanupError } = await supabase.functions.invoke('cleanup-user-on-cancel');
      if (cleanupError) {
        console.error('cleanup-user-on-cancel failed:', cleanupError);
      }
    } catch (err) {
      console.error('cleanup-user-on-cancel threw unexpectedly:', err);
    } finally {
      await setStorageItemAsync('pendingSubscription', null);
      signOut();
      setIsSubmitting(false);
    }
  };

  const handleContinue = async () => {
    setError(null);
    setIsSubmitting(true);

    try {
      if (!user) {
        Alert.alert(t('errors.authRequired'), t('errors.authRequiredMessage'));
        router.push('/auth/signup');
        return;
      }
      const userId = user.id;

      if (!userId) {
        Alert.alert(t('errors.authError'), t('errors.userIdMissing'));
        router.push('/auth/signup');
        return;
      }

      if (isCompanyIdLoading || !currentCompanyId) {
        Alert.alert(t('errors.companyError'), t('errors.companyIdMissing'));
        setIsSubmitting(false);
        return;
      }

      await setStorageItemAsync('pendingSubscription', JSON.stringify({ workerCount: parseInt(numWorkers), calculatedPrice: estimatedCost }));

      const { data, error: funcError } = await supabase.functions.invoke('create-checkout-session', {
        body: {
          userId,
          workerCount: parseInt(numWorkers),
          currency: 'EUR',
          billingCycle: 'monthly',
          intendedRole: 'owner',
          companyId: currentCompanyId,
        },
      });

      if (funcError) {
        console.warn('create-checkout-session failed:', funcError);
        throw funcError;
      }

      const parsedData = typeof data === 'string' ? JSON.parse(data) : data;

      if (parsedData?.error) {
        throw new Error(parsedData.error);
      }

      const checkoutUrl = typeof parsedData?.checkoutUrl === 'string' ? parsedData.checkoutUrl : null;
      if (checkoutUrl) {
        if (Platform.OS === 'web') {
          window.location.assign(checkoutUrl);
        } else {
          Alert.alert(t('common.redirectToStripe'), `${t('common.paymentUrl')}: ${checkoutUrl}`);
          console.log("Stripe Checkout URL:", checkoutUrl);
        }
      } else {
        throw new Error('Checkout session did not return a payment URL.');
      }
    } catch (err: any) {
      // Details stay in the console; the customer always sees the same plain message.
      console.warn('create-checkout-session threw unexpectedly:', err);
      setError(t('subscriptionSetup.checkoutFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // While the new company is being created: the page's own header and a gray outline of the
  // title and pricing card, so the page doesn't jump from a spinner to the real layout.
  if (isResolvingCompanyContext) {
    return (
      <View style={styles.container}>
        <GuestHeader variant="content" noMenu />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <SkeletonGroup>
            <OnboardingLayout step="plan">
            <View style={styles.mainContent}>
              <SkeletonBlock width={280} height={isLargeScreen ? 36 : 28} radius={theme.radius.sm} style={styles.skeletonTitle} />
              <SkeletonBlock width={340} height={16} style={styles.skeletonLine} />
              <SkeletonBlock width={260} height={16} style={styles.skeletonDescriptionEnd} />
              <View style={[styles.pricingCard, styles.skeletonCard]}>
                <SkeletonBlock width={160} height={20} />
                <SkeletonBlock width={140} height={40} style={styles.skeletonGap} />
                <SkeletonBlock width={180} height={14} style={styles.skeletonGap} />
                <SkeletonBlock width="100%" height={1} style={styles.skeletonDivider} />
                <SkeletonBlock width={200} height={14} />
                <SkeletonBlock width={220} height={44} radius={theme.radius.pill} style={styles.skeletonGap} />
                <SkeletonBlock width="100%" height={18} style={styles.skeletonGapLarge} />
                <SkeletonBlock width="100%" height={52} radius={theme.radius.pill} style={styles.skeletonGapLarge} />
              </View>
            </View>
            </OnboardingLayout>
          </SkeletonGroup>
        </ScrollView>
      </View>
    );
  }

  if (!currentCompanyId) {
    return (
        <View style={styles.fullscreenLoading}>
          <Text style={styles.loadingText}>{t('errors.companyNotFound')}</Text>
        </View>
    )
  }

  const workerCount = parseInt(numWorkers || '0');

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="content" noMenu />

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <OnboardingLayout step="plan">
          <View style={styles.mainContent}>
            <Text style={styles.title} fontType="bold">{t('subscriptionSetup.title', 'Confirm Your Plan')}</Text>
            <Text style={styles.description}>
              {t('subscriptionSetup.description', 'Review your subscription details before proceeding to payment.')}
            </Text>

            <View style={styles.pricingCard}>
              <Text style={styles.pricingCardTitle} fontType="bold">{t('pricing.singlePlanTitle')}</Text>

              <View style={styles.feeContainer}>
                <Text style={styles.pricingCardBaseFee} fontType="bold">{BASE_MONTHLY_FEE} {t('common.currency')}</Text>
                <Text style={styles.perMonth}>/ {t('common.month')}</Text>
              </View>
              <Text style={styles.pricingCardPerWorker}>
                + {PRICE_PER_WORKER} {t('common.currency')} / {t('pricing.workerPerMonth')}
              </Text>

              <View style={styles.divider} />

              <Text style={styles.calculatorLabel} fontType="bold">{t('pricing.howManyWorkers')}</Text>
              <View style={styles.workerInputGroup}>
                <TouchableOpacity
                  onPress={handleDecrementWorkers}
                  disabled={workerCount <= 1}
                  style={[styles.workerButton, workerCount <= 1 && styles.workerButtonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="-"
                >
                  <Ionicons name="remove" size={20} color={theme.colors.headingText} />
                </TouchableOpacity>
                <View style={styles.calculatorBox}>
                  <TextInput
                    style={styles.calculatorInput}
                    keyboardType="number-pad"
                    value={numWorkers}
                    onChangeText={(text) => {
                      const digits = text.replace(/[^0-9]/g, '');
                      setNumWorkers(digits === '' ? '' : Math.min(MAX_WORKERS, parseInt(digits)).toString());
                    }}
                    onBlur={() => { if (!numWorkers || workerCount < 1) setNumWorkers('1'); }}
                    maxLength={3}
                    selectTextOnFocus
                    accessibilityLabel={t('pricing.howManyWorkers')}
                  />
                </View>
                <TouchableOpacity
                  onPress={handleIncrementWorkers}
                  disabled={workerCount >= MAX_WORKERS}
                  style={[styles.workerButton, workerCount >= MAX_WORKERS && styles.workerButtonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="+"
                >
                  <Ionicons name="add" size={20} color={theme.colors.headingText} />
                </TouchableOpacity>
              </View>

              <View style={styles.costDivider} />
              <View style={styles.costBreakdown}>
                <Text style={styles.estimatedCostLabel}>{t('pricing.estimatedMonthlyCost')}</Text>
                <View style={styles.costValueColumn}>
                  <Text style={styles.estimatedCostValue} fontType="bold">{estimatedCost} {t('common.currency')}</Text>
                  <Text style={styles.vatShort}>{t('subscriptionSetup.exclVat')}</Text>
                </View>
              </View>
              {/* Same rule as the pricing FAQ: net prices, VAT added at checkout where it applies. */}
              <Text style={styles.vatNote}>{t('subscriptionSetup.vatNote')}</Text>

              {error ? (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              <Button
                size="lg"
                title={t('subscriptionSetup.proceedToPayment', 'Proceed to Payment')}
                onPress={handleContinue}
                loading={isSubmitting}
                disabled={isSubmitting || workerCount < 1}
                radius={INNER_RADIUS}
                style={styles.ctaButton}
              />

              <TouchableOpacity onPress={handleCancel} disabled={isSubmitting} style={styles.cancelButton}>
                <Text style={styles.cancelButtonText}>{t('common.cancel', 'Cancel')}</Text>
              </TouchableOpacity>
            </View>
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
    paddingBottom: theme.spacing(10),
  },
  mainContent: {
    alignItems: 'center',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
  },
  // Loading outline: same sizes as the real title, text and pricing card.
  skeletonTitle: { marginBottom: theme.spacing(2) },
  skeletonLine: { marginBottom: theme.spacing(1) },
  skeletonDescriptionEnd: { marginBottom: theme.spacing(4) },
  skeletonCard: { gap: 0 },
  skeletonGap: { marginTop: theme.spacing(1.5) },
  skeletonGapLarge: { marginTop: theme.spacing(3) },
  skeletonDivider: { marginVertical: theme.spacing(3) },
  title: {
    fontSize: isLargeScreen ? 32 : 26,
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(1),
  },
  description: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: theme.spacing(4),
    maxWidth: 420,
  },
  // White card with the light outline, like the other onboarding pages.
  pricingCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    padding: CARD_PADDING,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
  },
  // Small section label, the same as in the dialogs.
  pricingCardTitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
  feeContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  pricingCardBaseFee: {
    fontSize: 44,
    color: theme.colors.headingText,
  },
  perMonth: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.bodyText,
    marginLeft: 4,
  },
  pricingCardPerWorker: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(0.5),
  },
  divider: {
    width: '100%',
    height: 1,
    backgroundColor: theme.colors.divider,
    marginVertical: theme.spacing(3),
  },
  calculatorLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1.5),
  },
  workerInputGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2.5),
  },
  // Same stepper as manage-subscription: rounded white buttons with the outline.
  workerButton: {
    width: 44,
    height: 44,
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  workerButtonDisabled: {
    opacity: 0.4,
  },
  calculatorBox: {
    minWidth: 64,
    alignItems: 'center',
  },
  // Borderless, so the Input component keeps the size and font set here.
  calculatorInput: {
    width: 72,
    height: 44,
    fontSize: 28,
    fontFamily: theme.font.bold,
    color: theme.colors.headingText,
    textAlign: 'center',
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  costDivider: {
    width: '100%',
    height: 1,
    backgroundColor: theme.colors.divider,
    marginBottom: theme.spacing(2.5),
  },
  costBreakdown: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing(2),
    marginBottom: theme.spacing(3),
  },
  estimatedCostLabel: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    flexShrink: 1,
  },
  estimatedCostValue: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
  },
  costValueColumn: {
    alignItems: 'flex-end',
  },
  vatShort: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  vatNote: {
    width: '100%',
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    lineHeight: 17,
    marginTop: -theme.spacing(1.5),
    marginBottom: theme.spacing(3),
  },
  errorBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.errorBackground,
    borderRadius: INNER_RADIUS,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  errorText: {
    flex: 1,
    color: theme.colors.errorText,
    fontSize: theme.fontSizes.sm,
    lineHeight: 18,
  },
  ctaButton: {
    width: '100%',
  },
  cancelButton: {
    marginTop: theme.spacing(1.5),
    padding: theme.spacing(1),
  },
  cancelButtonText: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.sm,
    textDecorationLine: 'underline',
  },
  fullscreenLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
  },
  loadingText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(2),
  },
});
