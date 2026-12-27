import React, { useState, useEffect, useContext, useRef } from 'react';
import { View, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, Platform, Pressable, Modal, Linking } from 'react-native';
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
import { SkeletonBlock, SkeletonGroup } from '../../../components/Skeleton';
import { TextInput } from '../../../components/Input';

// Guards against a typo like 1000 instead of 10.
const MAX_SEATS = 500;

type Amounts = { total: number; tax: number; discount?: number }; // cents
interface SeatPreview {
  currency: string;
  currentMonthly: Amounts;
  newMonthly: Amounts;
  dueToday: Amounts | null;
  renewsAt: string;
}

export default function ManageSubscriptionScreen() {
  const router = useRouter();
  const { userCompanyId, userCompanyName, userSubscriptionPeriodEnd, userRole, refreshUser } = useSession();
  const employeesContext = useContext(EmployeesContext) as EmployeesContextType;
  const { t, i18n } = useTranslation();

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
  const [openingPortal, setOpeningPortal] = useState(false);
  // What the owner is typing; applied to newSlotCount as soon as it is a valid number.
  const [seatDraft, setSeatDraft] = useState<string | null>(null);
  const [cancelVisible, setCancelVisible] = useState(false);
  // From Stripe, so a cancellation made in the billing portal shows here too.
  const [cancelState, setCancelState] = useState<{ cancelAtPeriodEnd: boolean; periodEnd: string | null; deletionScheduled: boolean } | null>(null);

  useEffect(() => {
    if (!userCompanyId || userRole !== 'owner') return;
    supabase.functions.invoke('cancel-subscription', { body: { companyId: userCompanyId, action: 'status' } })
      .then(({ data }) => { if (data?.ok) setCancelState(data); })
      .catch(() => {});
  }, [userCompanyId, userRole]);

  useEffect(() => {
    if (userRole && userRole !== 'owner') {
      router.replace('/(manager)/account');
      return;
    }

    setNewSlotCount(configuredSeats);
    setIsInitialLoading(false);
  }, [configuredSeats, router, userRole]);

  const handleIncrement = () => { setSeatDraft(null); setNewSlotCount(prev => Math.min(MAX_SEATS, prev + 1)); };

  const handleSeatTyping = (text: string) => {
    const digits = text.replace(/[^0-9]/g, '');
    setSeatDraft(digits);
    const n = parseInt(digits, 10);
    if (!Number.isNaN(n) && n >= seatsUsed && n <= MAX_SEATS) setNewSlotCount(n);
  };

  // On leaving the field, snap to the nearest allowed value.
  const commitSeatDraft = () => {
    if (seatDraft === null) return;
    const n = parseInt(seatDraft, 10);
    if (Number.isNaN(n) || n < seatsUsed) {
      if (!Number.isNaN(n) && n < seatsUsed) {
        Toast.show({ type: 'error', text1: t('manager.subscription.cannotDecrease'), text2: t('manager.subscription.cannotDecreaseNoPending', { used: seatsUsed }) });
      }
      setNewSlotCount(Math.max(seatsUsed, Number.isNaN(n) ? configuredSeats : seatsUsed));
    } else if (n > MAX_SEATS) {
      setNewSlotCount(MAX_SEATS);
    }
    setSeatDraft(null);
  };
  const handleDecrement = () => {
    setSeatDraft(null);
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
  const nextCycleDate = scheduledEffectiveAt ? moment(scheduledEffectiveAt).format('D MMMM YYYY') : null;
  const renewalDate = userSubscriptionPeriodEnd ? moment(userSubscriptionPeriodEnd).format('D MMMM YYYY') : null;

  // Exact amounts from Stripe (incl. VAT and proration). The app never calculates prices itself.
  const [preview, setPreview] = useState<SeatPreview | null>(null);
  const [previewState, setPreviewState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const previewRequest = useRef(0);

  useEffect(() => {
    if (!userCompanyId || isInitialLoading) return;
    const requestId = ++previewRequest.current;
    setPreviewState('loading');
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.functions.invoke('update-subscription-seats', {
          body: { companyId: userCompanyId, newWorkerCount: newSlotCount, preview: true },
        });
        if (requestId !== previewRequest.current) return;
        if (error || data?.error || !data?.preview) throw new Error('preview');
        setPreview(data.preview);
        setPreviewState('ready');
      } catch {
        if (requestId !== previewRequest.current) return;
        setPreview(null);
        setPreviewState('failed');
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [newSlotCount, userCompanyId, isInitialLoading]);

  const money = (cents: number) =>
    new Intl.NumberFormat(i18n.language, { style: 'currency', currency: (preview?.currency || 'eur').toUpperCase() }).format(cents / 100);

  // A charge today needs a confirmed price; downgrades charge nothing today.
  const canConfirm = hasChanges && !isSaving && (!isIncrease || previewState === 'ready');

  const handleSaveChanges = async () => {
    if (!canConfirm) return;

    setIsSaving(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('update-subscription-seats', {
        body: { companyId: userCompanyId, newWorkerCount: newSlotCount },
      });

      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);

      if (data?.action === 'scheduled_decrease') {
        Toast.show({ type: 'success', text1: t('manager.subscription.downgradeScheduled'), text2: t('manager.subscription.downgradeScheduledText', { current: currentSeats, next: newSlotCount, date: nextCycleDate || renewalDate || '' }) });
      } else if (data?.action === 'cancel_scheduled_decrease') {
        Toast.show({ type: 'success', text1: t('manager.subscription.updated'), text2: t('manager.subscription.downgradeCanceledText') });
      } else {
        Toast.show({ type: 'success', text1: t('manager.subscription.updated') });
      }

      await refreshUser();
      router.push('/(manager)/account');
    } catch (err: any) {
      console.error('Update Error:', err);
      const msg = String(err?.message || '').toLowerCase();
      const isPaymentError = msg.includes('payment') || msg.includes('card') || msg.includes('invoice');
      Toast.show({
        type: 'error',
        text1: isPaymentError ? t('manager.subscription.paymentFailed') : t('manager.subscription.updateFailed'),
        text2: isPaymentError ? t('manager.subscription.paymentFailedText') : t('manager.subscription.updateFailedText'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const openBillingPortal = async () => {
    setOpeningPortal(true);
    try {
      const { data, error } = await supabase.functions.invoke('create-portal-session', { body: { companyId: userCompanyId } });
      if (error || data?.error || !data?.url) throw new Error('portal');
      if (Platform.OS === 'web') window.location.href = data.url;
      else await Linking.openURL(data.url);
    } catch {
      Toast.show({ type: 'error', text1: t('manager.subscription.portalFailed') });
    } finally {
      setOpeningPortal(false);
    }
  };

  // A confirm dialog instead of Alert.alert, which does nothing on web.
  const callCancelFunction = async (action: 'cancel' | 'resume') => {
    const { data, error } = await supabase.functions.invoke('cancel-subscription', { body: { companyId: userCompanyId, action } });
    let body = data;
    if (error) {
      try { body = await (error as any).context?.json?.(); } catch { body = null; }
    }
    if (!body?.ok) throw new Error(body?.code || 'STRIPE_ERROR');
    setCancelState(body);
    await refreshUser();
    return body;
  };

  const confirmCancelSubscription = async () => {
    setIsSaving(true);
    try {
      const result = await callCancelFunction('cancel');
      Toast.show({ type: 'success', text1: t('manager.subscription.cancelSuccess'), text2: t('manager.subscription.endsOn', { date: result.periodEnd ? moment(result.periodEnd).format('D MMMM YYYY') : '' }) });
      setCancelVisible(false);
    } catch {
      Toast.show({ type: 'error', text1: t('manager.subscription.cancelError'), text2: t('manager.subscription.cancelErrorMessage') });
    } finally {
      setIsSaving(false);
    }
  };

  const resumeSubscription = async () => {
    setIsSaving(true);
    try {
      await callCancelFunction('resume');
      Toast.show({ type: 'success', text1: t('manager.subscription.resumed') });
    } catch (err: any) {
      Toast.show({
        type: 'error',
        text1: t('manager.subscription.resumeFailed'),
        text2: err?.message === 'DELETION_SCHEDULED' ? t('manager.subscription.deletionBlocksResume') : t('manager.subscription.cancelErrorMessage'),
      });
    } finally {
      setIsSaving(false);
    }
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

  const priceLine = (label: string, value: string, hint?: string, strong?: boolean) => (
    <View style={styles.priceRow}>
      <View style={styles.flexShrink}>
        <Text style={[styles.priceLabel, strong && styles.priceLabelStrong]} fontType={strong ? 'medium' : 'regular'}>{label}</Text>
        {hint ? <Text style={styles.priceHint}>{hint}</Text> : null}
      </View>
      <Text style={[styles.priceValue, strong && styles.priceValueStrong]} fontType="bold">{value}</Text>
    </View>
  );

  const renderPrice = () => {
    // First load: placeholder. Later changes: keep the last price, faded, while Stripe recalculates.
    if (previewState === 'loading' && preview) {
      return <View style={styles.recalculating}>{renderPriceLines(preview)}</View>;
    }
    if (previewState === 'loading') {
      return (
        <SkeletonGroup>
          <View style={styles.priceRow}><SkeletonBlock width={160} height={14} /><SkeletonBlock width={70} height={14} /></View>
          {hasChanges && <View style={styles.priceRow}><SkeletonBlock width={140} height={14} /><SkeletonBlock width={70} height={14} /></View>}
        </SkeletonGroup>
      );
    }
    if (previewState === 'failed' || !preview) {
      return <Text style={styles.priceUnavailable}>{t('manager.subscription.priceUnavailable')}</Text>;
    }
    return renderPriceLines(preview);
  };

  const renderPriceLines = (preview: SeatPreview) => {
    const renews = moment(preview.renewsAt).format('D MMMM YYYY');
    const taxHint = (a: Amounts) => [
      a.discount ? t('manager.subscription.inclDiscount', { amount: money(a.discount) }) : null,
      a.tax > 0 ? t('manager.subscription.inclVat', { amount: money(a.tax) }) : null,
    ].filter(Boolean).join(' · ') || undefined;
    if (!hasChanges) {
      return priceLine(t('manager.subscription.monthlyPrice'), money(preview.currentMonthly.total), [taxHint(preview.currentMonthly), t('manager.subscription.renewsOn', { date: renews })].filter(Boolean).join(' · '), true);
    }
    return (
      <>
        {isIncrease && preview.dueToday && priceLine(t('manager.subscription.dueToday'), money(preview.dueToday.total), [t('manager.subscription.proratedHint'), taxHint(preview.dueToday)].filter(Boolean).join(' · '), true)}
        {!isIncrease && priceLine(t('manager.subscription.dueToday'), money(0), t('manager.subscription.noChargeToday'))}
        {priceLine(t('manager.subscription.monthlyFrom', { date: renews }), money(preview.newMonthly.total), taxHint(preview.newMonthly), !isIncrease)}
      </>
    );
  };

  return (
    <AnimatedScreen>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.pageHeader}>
          <Pressable onPress={() => router.push('/(manager)/account')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
            <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
            <Text style={styles.backLinkText} fontType="medium">{t('manager.account.title')}</Text>
          </Pressable>
          <Text style={styles.pageTitle} fontType="bold">{t('manager.subscription.title')}</Text>
          <Text style={styles.pageSubtitle}>{userCompanyName}</Text>
        </View>

        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.seatsTitle')}</Text>
          <Text style={styles.description}>{t('manager.subscription.adjustDescShort')}</Text>

          <View style={styles.seatRow}>
            <View>
              <Text style={styles.usageText}>
                {t('manager.subscription.seatsUsedOf', { used: seatsUsed, total: currentSeats })}
              </Text>
              {pendingInvites > 0 && (
                <Text style={styles.priceHint}>{t('manager.subscription.activePlusPending', { active: activeWorkers, pending: pendingInvites })}</Text>
              )}
            </View>
            <View style={styles.stepper}>
              <Pressable
                style={(state: any) => [styles.stepperButton, state.hovered && newSlotCount > seatsUsed && styles.stepperButtonHovered, newSlotCount <= seatsUsed && styles.stepperButtonDisabled]}
                onPress={handleDecrement}
                accessibilityLabel={t('manager.subscription.fewerSeats')}
              >
                <Ionicons name="remove" size={20} color={newSlotCount <= seatsUsed ? theme.colors.disabledText : theme.colors.headingText} />
              </Pressable>
              <View style={styles.stepperValueBox}>
                <TextInput
                  style={styles.stepperInput}
                  value={seatDraft ?? String(newSlotCount)}
                  onChangeText={handleSeatTyping}
                  onBlur={commitSeatDraft}
                  onSubmitEditing={commitSeatDraft}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  maxLength={3}
                  accessibilityLabel={t('manager.subscription.seatsTitle')}
                />
              </View>
              <Pressable
                style={(state: any) => [styles.stepperButton, state.hovered && styles.stepperButtonHovered]}
                onPress={handleIncrement}
                accessibilityLabel={t('manager.subscription.moreSeats')}
              >
                <Ionicons name="add" size={20} color={theme.colors.headingText} />
              </Pressable>
            </View>
          </View>

          {hasScheduledDowngrade && (
            <View style={styles.notice}>
              <Ionicons name="calendar-outline" size={16} color={theme.colors.bodyText} />
              <Text style={styles.noticeText}>
                {t('manager.subscription.scheduledDowngradeDesc', { currentSeats, scheduledSeats, date: nextCycleDate || '' })}
              </Text>
            </View>
          )}

          <View style={styles.divider} />
          {renderPrice()}

          <View style={styles.actions}>
            {hasChanges && (
              <Button
                type="outline"
                title={t('common.cancel')}
                onPress={() => setNewSlotCount(configuredSeats)}
                disabled={isSaving}
                radius={INNER_RADIUS}
              />
            )}
            <Button
              title={isCancellation ? t('manager.subscription.cancelScheduled') : t('manager.subscription.confirmChanges')}
              onPress={handleSaveChanges}
              disabled={!canConfirm && !(hasChanges && isIncrease && previewState === 'loading')}
              loading={isSaving || (hasChanges && isIncrease && previewState === 'loading')}
              radius={INNER_RADIUS}
            />
          </View>
        </Card>

        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.billingTitle')}</Text>
          <Text style={styles.description}>{t('manager.subscription.billingDesc')}</Text>
          <View style={styles.actionsLeft}>
            <Button
              type="outline"
              title={t('manager.subscription.openPortal')}
              onPress={openBillingPortal}
              loading={openingPortal}
              disabled={openingPortal}
              radius={INNER_RADIUS}
              icon={<Ionicons name="open-outline" size={16} color={theme.colors.headingText} />}
            />
          </View>
        </Card>

        {cancelState?.cancelAtPeriodEnd ? (
          <Card style={styles.sectionCard}>
            <Text style={styles.sectionTitle} fontType="bold">{t('manager.subscription.endingTitle')}</Text>
            <Text style={styles.description}>
              {t('manager.subscription.endingText', { date: cancelState.periodEnd ? moment(cancelState.periodEnd).format('D MMMM YYYY') : '' })}
            </Text>
            {cancelState.deletionScheduled ? (
              <Text style={[styles.description, styles.noteSpacing]}>{t('manager.subscription.deletionBlocksResume')}</Text>
            ) : (
              <View style={styles.actionsLeft}>
                <Button title={t('manager.subscription.keepSubscription')} onPress={resumeSubscription} loading={isSaving} disabled={isSaving} radius={INNER_RADIUS} />
              </View>
            )}
          </Card>
        ) : (
          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, styles.dangerTitle]} fontType="bold">{t('manager.subscription.cancelSubscription')}</Text>
            <Text style={styles.description}>{t('manager.subscription.cancelMessage', { date: renewalDate || '' })}</Text>
            <View style={styles.actionsLeft}>
              <Button
                type="danger"
                title={t('manager.subscription.cancelSubscription')}
                onPress={() => setCancelVisible(true)}
                disabled={isSaving || cancelState === null}
                radius={INNER_RADIUS}
              />
            </View>
          </Card>
        )}
      </ScrollView>

      <Modal animationType="fade" transparent visible={cancelVisible} onRequestClose={() => setCancelVisible(false)}>
        <View style={styles.overlay}>
          <View style={styles.modalContainer}>
            <Card style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, styles.flexShrink]} fontType="bold">{t('manager.subscription.cancelTitle')}</Text>
                <TouchableOpacity style={styles.closeButton} onPress={() => setCancelVisible(false)} disabled={isSaving}>
                  <Ionicons name="close" size={24} color={theme.colors.bodyText} />
                </TouchableOpacity>
              </View>
              <View style={styles.modalBody}>
                <Text style={styles.description}>{t('manager.subscription.cancelMessage', { date: renewalDate || '' })}</Text>
              </View>
              <View style={styles.modalFooter}>
                <Button type="outline" title={t('common.cancel')} onPress={() => setCancelVisible(false)} disabled={isSaving} radius={MODAL_INNER_RADIUS} style={styles.flex} />
                <Button type="danger" title={t('manager.subscription.cancelConfirm')} onPress={confirmCancelSubscription} loading={isSaving} disabled={isSaving} radius={MODAL_INNER_RADIUS} style={styles.flex} />
              </View>
            </Card>
          </View>
        </View>
      </Modal>
    </AnimatedScreen>
  );
}

// Concentric corners: section cards are radius.xl with spacing(3) padding (40 - 24 = 16); same for the dialog.
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));
const MODAL_INNER_RADIUS = INNER_RADIUS;

const styles = StyleSheet.create({
  // Same width as the account page and the dashboard.
  scrollContent: {
    paddingHorizontal: theme.spacing(2),
    paddingBottom: theme.spacing(4),
    ...Platform.select({ web: { width: '100%', maxWidth: 800, alignSelf: 'center' } as any }),
  },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', height: 400 },
  pageHeader: { paddingTop: theme.spacing(3), paddingBottom: theme.spacing(3), alignItems: 'flex-start' },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  backLinkHovered: { opacity: 0.7 },
  backLinkText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
  pageSubtitle: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
  sectionCard: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  sectionTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(1) },
  dangerTitle: { color: theme.colors.danger },
  noteSpacing: { marginTop: theme.spacing(1.5) },
  description: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, lineHeight: 20 },
  seatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    marginTop: theme.spacing(2.5),
  },
  usageText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  stepperButton: {
    width: 44,
    height: 44,
    borderRadius: INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  stepperButtonHovered: { backgroundColor: theme.colors.pageBackground },
  stepperButtonDisabled: { borderColor: theme.colors.cardBorder, ...Platform.select({ web: { cursor: 'default' } as any }) },
  stepperValueBox: { minWidth: 64, alignItems: 'center' },
  // Borderless, so the Input component keeps the caller's size and font.
  stepperInput: {
    width: 72,
    height: 44,
    textAlign: 'center',
    fontSize: 28,
    color: theme.colors.headingText,
    fontFamily: theme.font.bold,
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  recalculating: { opacity: 0.5 },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.pageBackground,
  },
  noticeText: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, lineHeight: 20 },
  divider: { height: 1, backgroundColor: theme.colors.divider, marginVertical: theme.spacing(2.5) },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: theme.spacing(2), marginBottom: theme.spacing(1.5) },
  priceLabel: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  priceLabelStrong: { color: theme.colors.headingText },
  priceHint: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 2 },
  priceValue: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  priceValueStrong: { fontSize: theme.fontSizes.xl },
  priceUnavailable: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: theme.spacing(1.5), marginTop: theme.spacing(1) },
  actionsLeft: { flexDirection: 'row', marginTop: theme.spacing(2) },
  overlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.6)', justifyContent: 'center', alignItems: 'center' },
  modalContainer: { width: '90%', maxWidth: 420 },
  modalCard: { padding: 0, borderRadius: theme.radius.xl, overflow: 'hidden' },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: theme.spacing(2),
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  modalTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText },
  closeButton: { backgroundColor: theme.colors.pageBackground, width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  modalBody: { padding: theme.spacing(3) },
  modalFooter: { flexDirection: 'row', gap: theme.spacing(1.5), padding: theme.spacing(3), borderTopWidth: 1, borderTopColor: theme.colors.divider },
});
