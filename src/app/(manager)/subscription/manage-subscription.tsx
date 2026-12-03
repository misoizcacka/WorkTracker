import React, { useState, useEffect, useContext } from 'react';
import { View, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, ScrollView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { Card } from '../../../components/Card';
import { theme } from '../../../theme';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Themed';
import { Button } from '../../../components/Button';
import { useSession } from '../../../context/AuthContext';
import { EmployeesContext, EmployeesContextType } from '../../../context/EmployeesContext';
import { supabase } from '../../../utils/supabase';
import moment from 'moment';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';

const BASE_MONTHLY_FEE = 10;
const PRICE_PER_WORKER = 6;

export default function ManageSubscriptionScreen() {
  const router = useRouter();
  const { userCompanyId, userCompanyName, userSubscriptionPeriodEnd, userRole, refreshUser } = useSession();
  const employeesContext = useContext(EmployeesContext) as EmployeesContextType;
  const { t } = useTranslation();

  const currentSeats = employeesContext?.seatLimit || 0;
  const seatsUsed = employeesContext?.seatsUsed || 0;
  const pendingInvites = employeesContext?.pendingWorkerInvites || 0;
  const activeWorkers = seatsUsed - pendingInvites; // Calculate actual active workers
  const scheduledSeats = employeesContext?.scheduledSeatLimit ?? null;
  const scheduledEffectiveAt = employeesContext?.scheduledSeatEffectiveAt || userSubscriptionPeriodEnd || null;
  const hasScheduledDowngrade = scheduledSeats !== null && scheduledSeats < currentSeats;
  const configuredSeats = hasScheduledDowngrade ? scheduledSeats : currentSeats;

  const [newSlotCount, setNewSlotCount] = useState(configuredSeats);
  const [isSaving, setIsSaving] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);

  useEffect(() => {
    if (userRole && userRole !== 'owner') {
      router.replace('/(manager)/account');
      return;
    }

    setNewSlotCount(configuredSeats);
    setIsInitialLoading(false);
  }, [configuredSeats, router, userRole]);

  const handleIncrement = () => setNewSlotCount(prev => prev + 1);
  const handleDecrement = () => {
    if (newSlotCount > seatsUsed) {
      setNewSlotCount(prev => prev - 1);
    } else {
      Toast.show({
        type: 'error',
        text1: t('manager.subscription.cannotDecrease'),
        text2: pendingInvites > 0 
          ? t('manager.subscription.cannotDecreaseWithPending', { used: seatsUsed, active: activeWorkers, pending: pendingInvites })
          : t('manager.subscription.cannotDecreaseNoPending', { used: seatsUsed }),
        autoHide: true,
        visibilityTime: 5000,
      });
    }
  };

  const hasChanges = newSlotCount !== configuredSeats;
  const isIncrease = newSlotCount > currentSeats;
  const isCancellation = hasScheduledDowngrade && newSlotCount === currentSeats;
  const nextCycleDate = scheduledEffectiveAt ? moment(scheduledEffectiveAt).format('MMMM D, YYYY') : null;

  const handleSaveChanges = async () => {
    if (!hasChanges || isSaving) return;

    setIsSaving(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('update-subscription-seats', {
        body: {
          companyId: userCompanyId,
          newWorkerCount: newSlotCount,
        }
      });

      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);

      const successMessage = data?.action === 'scheduled_decrease'
        ? `You will keep ${currentSeats} seat(s) until ${nextCycleDate || 'the next renewal'}, then move to ${newSlotCount}.`
        : data?.action === 'cancel_scheduled_decrease'
          ? 'Your scheduled downgrade has been canceled.'
          : 'Your subscription has been updated.';

      Toast.show({
        type: 'success',
        text1: data?.action === 'scheduled_decrease' ? 'Downgrade Scheduled' : 'Subscription Updated',
        text2: successMessage,
      });

      await refreshUser(); // Refresh user/company data
      router.push('/(manager)/dashboard');

    } catch (err: any) {
      console.error("Update Error:", err);
      const isPaymentError = err?.message?.toLowerCase().includes('payment') || err?.message?.toLowerCase().includes('card') || err?.message?.toLowerCase().includes('invoice');
      Toast.show({
        type: 'error',
        text1: isPaymentError ? 'Payment Failed' : 'Update Failed',
        text2: isPaymentError
          ? 'Your card was declined or could not be charged. Please update your payment method and try again.'
          : err?.message || 'We could not update your subscription. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelSubscription = () => {
    Alert.alert(
      t('manager.subscription.cancelTitle'),
      t('manager.subscription.cancelMessage', { date: nextCycleDate || moment(userSubscriptionPeriodEnd).format('MMMM D, YYYY') }),
      [
        {
          text: t('common.cancel'),
          style: 'cancel',
        },
        {
          text: t('manager.subscription.cancelConfirm'),
          style: 'destructive',
          onPress: async () => {
            setIsSaving(true);
            try {
              const { data, error } = await supabase.functions.invoke('cancel-subscription', {
                body: { companyId: userCompanyId }
              });

              if (error) throw error;
              if (data?.error) throw new Error(data.error);

              Toast.show({
                type: 'success',
                text1: t('manager.subscription.cancelSuccess'),
                text2: data?.message || t('manager.subscription.cancelSuccessMessage'),
              });

              await refreshUser();
              router.push('/(manager)/dashboard');
            } catch (err: any) {
              console.error('Cancel Error:', err);
              Toast.show({
                type: 'error',
                text1: t('manager.subscription.cancelError'),
                text2: err?.message || t('manager.subscription.cancelErrorMessage'),
              });
            } finally {
              setIsSaving(false);
            }
          },
        },
      ]
    );
  };

  if (isInitialLoading || employeesContext?.loading) {
    return (
      <AnimatedScreen>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      </AnimatedScreen>
    );
  }

  const currentMonthly = BASE_MONTHLY_FEE + (currentSeats * PRICE_PER_WORKER);
  const newMonthly = BASE_MONTHLY_FEE + (newSlotCount * PRICE_PER_WORKER);
  const pricingTitle = isCancellation
    ? t('manager.subscription.pricingTitle')
    : (newSlotCount < currentSeats || hasScheduledDowngrade)
      ? t('manager.subscription.nextRenewalTitle')
      : t('manager.subscription.pricingTitle');

  return (
    <AnimatedScreen>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.pageHeader}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.headingText} />
          </TouchableOpacity>
          <View>
            <Text style={styles.pageTitle} fontType="bold">{t('manager.subscription.title')}</Text>
            <Text style={styles.pageSubtitle}>{userCompanyName}</Text>
          </View>
        </View>

        <View style={styles.content}>
          {/* 1. Status Overview */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.planOverview')}</Text>
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statValue} fontType="bold">{seatsUsed}</Text>
                <Text style={styles.statLabel}>{t('manager.subscription.seatsInUse')}</Text>
                {pendingInvites > 0 && (
                  <Text style={styles.statHint}>
                    {t('manager.subscription.activePlusPending', { active: activeWorkers, pending: pendingInvites })}
                  </Text>
                )}
              </View>
              <View style={[styles.statBox, styles.statDivider]}>
                <Text style={styles.statValue} fontType="bold">{currentSeats}</Text>
                <Text style={styles.statLabel}>{t('manager.subscription.currentSeats')}</Text>
              </View>
            </View>
            {userSubscriptionPeriodEnd && (
              <Text style={styles.periodNote}>
                {t('manager.subscription.billingPeriodEnds', { date: moment(userSubscriptionPeriodEnd).format('MMMM D, YYYY') })}
              </Text>
            )}
          </Card>

          {/* 2. Seat Adjuster */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.adjustCapacity')}</Text>
            <Text style={styles.adjusterDescription}>
              {t('manager.subscription.adjustDesc')}
            </Text>
            
            <View style={styles.stepperContainer}>
              <TouchableOpacity 
                style={[styles.stepperButton, newSlotCount <= activeWorkers && styles.stepperButtonDisabled]} 
                onPress={handleDecrement}
                disabled={newSlotCount <= activeWorkers}
              >
                <Ionicons name="remove" size={24} color={newSlotCount <= activeWorkers ? theme.colors.disabledText : "white"} />
              </TouchableOpacity>
              
              <View style={styles.stepperValueContainer}>
                <Text style={styles.stepperValue} fontType="bold">{newSlotCount}</Text>
                <Text style={styles.stepperLabel}>{t('manager.subscription.seats')}</Text>
              </View>

              <TouchableOpacity style={styles.stepperButton} onPress={handleIncrement}>
                <Ionicons name="add" size={24} color="white" />
              </TouchableOpacity>
            </View>
          </Card>

          {hasScheduledDowngrade && (
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.scheduledDowngrade')}</Text>
              <Text style={styles.adjusterDescription}>
                {t('manager.subscription.scheduledDowngradeDesc', { currentSeats, scheduledSeats, date: nextCycleDate || t('manager.subscription.nextRenewalTitle') })}
              </Text>
            </Card>
          )}

          {/* 3. Pricing Summary */}
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle} fontType="bold">{pricingTitle}</Text>
            <View style={styles.pricingRow}>
              <Text style={styles.pricingLabel}>{t('manager.subscription.baseFee')}</Text>
              <Text style={styles.pricingValue}>€{BASE_MONTHLY_FEE.toFixed(2)}</Text>
            </View>
            <View style={styles.pricingRow}>
              <Text style={styles.pricingLabel}>{t('manager.subscription.workerSeats', { count: newSlotCount, price: PRICE_PER_WORKER })}</Text>
              <Text style={styles.pricingValue}>€{(newSlotCount * PRICE_PER_WORKER).toFixed(2)}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel} fontType="bold">{pricingTitle}</Text>
              <Text style={styles.totalValue} fontType="bold">€{newMonthly.toFixed(2)}</Text>
            </View>
            
            {hasChanges && (
              <View style={styles.diffContainer}>
                <Text style={styles.diffLabel}>{t('manager.subscription.difference')}</Text>
                <Text style={[styles.diffValue, { color: isIncrease ? theme.colors.success : theme.colors.primary }]} fontType="bold">
                  {isIncrease ? '+' : '-'}€{Math.abs(newMonthly - currentMonthly).toFixed(2)} / month
                </Text>
              </View>
            )}
          </Card>

          <Button 
            title={isCancellation ? t('manager.subscription.cancelScheduled') : t('manager.subscription.confirmChanges')}
            onPress={handleSaveChanges}
            disabled={!hasChanges || isSaving}
            loading={isSaving}
            style={styles.primaryButton}
          />

          <Button 
            title={t('manager.subscription.cancelSubscription')}
            onPress={handleCancelSubscription}
            disabled={isSaving}
            type="outline"
            style={styles.cancelButton}
            textStyle={styles.cancelButtonText}
          />
          
          <Text style={styles.footerNote}>
            {t('manager.subscription.footerNote')}
          </Text>
        </View>
      </ScrollView>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: theme.spacing(4),
    ...Platform.select({
      web: {
        maxWidth: 800,
        alignSelf: 'center',
        paddingHorizontal: theme.spacing(4),
      },
    }),
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    height: 400,
  },
  pageHeader: {
    paddingVertical: theme.spacing(4),
    paddingHorizontal: theme.spacing(2),
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    marginRight: theme.spacing(2),
  },
  pageTitle: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(0.5),
  },
  pageSubtitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.bodyText,
  },
  content: {
    paddingHorizontal: theme.spacing(2),
  },
  sectionCard: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  sectionTitle: {
    fontSize: 16,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statDivider: {
    borderLeftWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  statValue: {
    fontSize: 24,
    color: theme.colors.primary,
  },
  statLabel: {
    fontSize: 11,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  statHint: {
    fontSize: 10,
    color: theme.colors.disabledText,
    marginTop: 2,
  },
  periodNote: {
    fontSize: 12,
    color: theme.colors.disabledText,
    textAlign: 'center',
    marginTop: theme.spacing(2),
  },
  adjusterDescription: {
    fontSize: 14,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(3),
    lineHeight: 20,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(4),
    marginVertical: theme.spacing(2),
  },
  stepperButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  stepperButtonDisabled: {
    backgroundColor: theme.colors.primaryMuted,
    elevation: 0,
  },
  stepperValueContainer: {
    alignItems: 'center',
    minWidth: 80,
  },
  stepperValue: {
    fontSize: 48,
    color: theme.colors.headingText,
  },
  stepperLabel: {
    fontSize: 10,
    color: theme.colors.bodyText,
    letterSpacing: 2,
    marginTop: -4,
  },
  prorationNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: theme.colors.primary + '10',
    padding: theme.spacing(2),
    borderRadius: theme.radius.md,
    marginTop: theme.spacing(3),
    gap: theme.spacing(1.5),
  },
  prorationText: {
    fontSize: 12,
    color: theme.colors.bodyText,
    lineHeight: 18,
  },
  dueTodayText: {
    fontSize: 14,
    color: theme.colors.primary,
    marginTop: 4,
  },
  pricingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1.5),
  },
  pricingLabel: {
    fontSize: 14,
    color: theme.colors.bodyText,
  },
  pricingValue: {
    fontSize: 14,
    color: theme.colors.headingText,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.borderColor,
    marginVertical: theme.spacing(2),
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 18,
    color: theme.colors.headingText,
  },
  totalValue: {
    fontSize: 22,
    color: theme.colors.primary,
  },
  diffContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: theme.spacing(1),
    gap: theme.spacing(1),
  },
  diffLabel: {
    fontSize: 12,
    color: theme.colors.disabledText,
  },
  diffValue: {
    fontSize: 12,
  },
  primaryButton: {
    height: 56,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    marginTop: theme.spacing(2),
  },
  cancelButton: {
    marginTop: theme.spacing(1),
    borderColor: theme.colors.danger,
  },
  cancelButtonText: {
    color: theme.colors.danger,
  },
  footerNote: {
    fontSize: 11,
    color: theme.colors.disabledText,
    textAlign: 'center',
    marginTop: theme.spacing(3),
    paddingHorizontal: theme.spacing(4),
    lineHeight: 16,
  },
});
