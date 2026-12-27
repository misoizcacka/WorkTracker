import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { Text } from './Themed';
import { Card } from './Card';
import { Button } from './Button';
import DeleteCompanyModal, { formatLongDate } from './DeleteCompanyModal';
import { theme } from '../theme';
import { useSession } from '../context/AuthContext';
import { DeleteCompanyResult, getScheduledDeletion, requestCompanyDeletion } from '../services/companyDeletion';
import { COMPANY_DELETION_ENABLED } from '../utils/featureFlags';

/** "Danger zone" card on the manager account screen. Owners only. */
export default function DeleteCompanyCard() {
  const { t, i18n } = useTranslation();
  const { userRole, userCompanyId, userCompanyName, userSubscriptionPeriodEnd, signOut } = useSession()!;
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const refresh = useCallback(async () => {
    if (!userCompanyId) return;
    setScheduledFor(await getScheduledDeletion(userCompanyId));
  }, [userCompanyId]);

  useEffect(() => {
    if (COMPANY_DELETION_ENABLED) refresh();
  }, [refresh]);

  if (!COMPANY_DELETION_ENABLED || userRole !== 'owner' || !userCompanyId) return null;

  const periodEnd = userSubscriptionPeriodEnd ? new Date(userSubscriptionPeriodEnd) : null;
  const paidUp = !!periodEnd && periodEnd.getTime() > Date.now();

  const handleDone = async (result: DeleteCompanyResult) => {
    setModalVisible(false);
    if (result.mode === 'deleted') {
      Toast.show({ type: 'success', text1: t('manager.deleteCompany.deletedToast') });
      await signOut({ force: true });
      return;
    }
    if (result.mode === 'scheduled' && result.scheduledFor) {
      setScheduledFor(result.scheduledFor);
      Toast.show({
        type: 'success',
        text1: t('manager.deleteCompany.scheduledToast', { date: formatLongDate(new Date(result.scheduledFor), i18n.language) }),
      });
    }
  };

  const cancelDeletion = () => {
    Alert.alert(t('manager.deleteCompany.cancelTitle'), t('manager.deleteCompany.cancelBody'), [
      { text: t('manager.deleteCompany.no'), style: 'cancel' },
      {
        text: t('manager.deleteCompany.cancelButton'),
        onPress: async () => {
          setCancelling(true);
          try {
            await requestCompanyDeletion({ companyId: userCompanyId, action: 'cancel' });
            setScheduledFor(null);
            Toast.show({ type: 'success', text1: t('manager.deleteCompany.cancelledToast') });
          } catch {
            Toast.show({ type: 'error', text1: t('manager.deleteCompany.errGeneric') });
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);
  };

  return (
    <Card style={styles.card}>
      <Text style={styles.title} fontType="bold">{t('manager.deleteCompany.dangerTitle')}</Text>

      {scheduledFor ? (
        <View>
          <Text style={styles.text} fontType="regular">
            {t('manager.deleteCompany.scheduledText', { date: formatLongDate(new Date(scheduledFor), i18n.language) })}
          </Text>
          <Button
            title={t('manager.deleteCompany.cancelButton') as string}
            onPress={cancelDeletion}
            loading={cancelling}
            disabled={cancelling}
            type="outline"
            radius={theme.nestedRadius(theme.radius.xl, theme.spacing(3))}
            style={styles.button}
          />
        </View>
      ) : (
        <View>
          <Text style={styles.text} fontType="regular">{t('manager.deleteCompany.dangerText')}</Text>
          <Button
            title={t('manager.deleteCompany.deleteButton') as string}
            onPress={() => setModalVisible(true)}
            type="danger"
            radius={theme.nestedRadius(theme.radius.xl, theme.spacing(3))}
            style={styles.button}
          />
        </View>
      )}

      <DeleteCompanyModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        mode={paidUp ? 'active' : 'lapsed'}
        companyId={userCompanyId}
        companyName={userCompanyName ?? ''}
        periodEnd={paidUp ? periodEnd : null}
        onDone={handleDone}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  // Same section card as the rest of the account page; the red title marks it as the danger zone.
  card: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  title: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.danger,
    marginBottom: theme.spacing(1.5),
  },
  text: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    lineHeight: 22,
    marginBottom: theme.spacing(2),
  },
  button: {
    width: '100%',
  },
});
