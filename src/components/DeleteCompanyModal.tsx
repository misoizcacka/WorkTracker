import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Text } from './Themed';
import { Button } from './Button';
import { theme } from '../theme';
import {
  DeleteCompanyError,
  DeleteCompanyResult,
  requestCompanyDeletion,
} from '../services/companyDeletion';

export type DeleteCompanyMode = 'active' | 'lapsed';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** active: the subscription is paid up. lapsed: it has ended (always deletes immediately). */
  mode: DeleteCompanyMode;
  companyId: string;
  companyName: string;
  /** End of the paid period. Shown to the owner as the deletion date. */
  periodEnd: Date | null;
  onDone: (result: DeleteCompanyResult) => void;
}

export function formatLongDate(date: Date, language: string): string {
  try {
    return date.toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return date.toDateString();
  }
}

const DeleteCompanyModal: React.FC<Props> = ({ visible, onClose, mode, companyId, companyName, periodEnd, onDone }) => {
  const { t, i18n } = useTranslation();
  const [immediate, setImmediate] = useState(mode === 'lapsed');
  const [confirmed, setConfirmed] = useState(false);
  const [typedName, setTypedName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) {
      setImmediate(mode === 'lapsed');
      setConfirmed(false);
      setTypedName('');
      setPassword('');
      setLoading(false);
      setError('');
    }
  }, [visible, mode]);

  const nameMatches = typedName.trim().toLowerCase() === companyName.trim().toLowerCase() && companyName.trim().length > 0;
  const canSubmit = confirmed && nameMatches && password.length > 0 && !loading;
  const dateText = periodEnd ? formatLongDate(periodEnd, i18n.language) : '';
  const scheduledMode = mode === 'active' && !immediate && !!periodEnd;

  const intro = mode === 'lapsed'
    ? t('manager.deleteCompany.introLapsed')
    : scheduledMode
      ? t('manager.deleteCompany.introActive', { date: dateText })
      : t('manager.deleteCompany.introImmediate');

  const errorMessage = (e: unknown): string => {
    if (e instanceof DeleteCompanyError) {
      switch (e.code) {
        case 'NAME_MISMATCH': return t('manager.deleteCompany.errNameMismatch');
        case 'BAD_PASSWORD': return t('manager.deleteCompany.errBadPassword');
        case 'STRIPE_UNVERIFIED': return t('manager.deleteCompany.errStripe');
        default: return t('manager.deleteCompany.errGeneric');
      }
    }
    return t('manager.deleteCompany.errGeneric');
  };

  const submit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError('');
    try {
      const result = await requestCompanyDeletion({
        companyId,
        action: scheduledMode ? 'request' : 'delete_now',
        companyName: typedName,
        password,
      });
      onDone(result);
    } catch (e) {
      setError(errorMessage(e));
      setLoading(false);
    }
  };

  const items = [
    t('manager.deleteCompany.list1'),
    t('manager.deleteCompany.list2'),
    t('manager.deleteCompany.list3'),
    t('manager.deleteCompany.list4'),
  ];

  return (
    <Modal animationType="fade" transparent visible={visible} onRequestClose={loading ? undefined : onClose}>
      <KeyboardAvoidingView style={styles.centeredView} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.modalView}>
          <TouchableOpacity style={styles.closeButton} onPress={onClose} disabled={loading}>
            <Ionicons name="close-circle-outline" size={24} color={theme.colors.bodyText} />
          </TouchableOpacity>

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.iconWrap}>
              <Ionicons name="warning-outline" size={36} color={theme.colors.danger} />
            </View>
            <Text style={styles.title} fontType="bold">{t('manager.deleteCompany.title')}</Text>
            <Text style={styles.body} fontType="regular">{intro}</Text>

            <Text style={styles.sectionLabel} fontType="bold">{t('manager.deleteCompany.listTitle')}</Text>
            {items.map((item, i) => (
              <View key={i} style={styles.listRow}>
                <Ionicons name="close-outline" size={16} color={theme.colors.danger} style={{ marginTop: 3 }} />
                <Text style={styles.listText} fontType="regular">{item}</Text>
              </View>
            ))}

            <Text style={styles.note} fontType="regular">{t('manager.deleteCompany.subscriptionNote')}</Text>
            <Text style={styles.note} fontType="regular">{t('manager.deleteCompany.exportHint')}</Text>

            <TouchableOpacity style={styles.checkRow} onPress={() => setConfirmed((v) => !v)} disabled={loading} activeOpacity={0.7}>
              <Ionicons
                name={confirmed ? 'checkbox' : 'square-outline'}
                size={22}
                color={confirmed ? theme.colors.danger : theme.colors.bodyText}
              />
              <Text style={styles.checkText} fontType="regular">{t('manager.deleteCompany.confirmCheck')}</Text>
            </TouchableOpacity>

            <Text style={styles.label} fontType="bold">{t('manager.deleteCompany.nameLabel', { name: companyName })}</Text>
            <TextInput
              style={styles.input}
              value={typedName}
              onChangeText={setTypedName}
              editable={!loading}
              autoCapitalize="none"
              autoCorrect={false}
              placeholderTextColor={theme.colors.disabledText}
            />

            <Text style={styles.label} fontType="bold">{t('manager.deleteCompany.passwordLabel')}</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              editable={!loading}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholderTextColor={theme.colors.disabledText}
            />

            {!!error && <Text style={styles.error} fontType="regular">{error}</Text>}

            <Button
              onPress={submit}
              disabled={!canSubmit}
              loading={loading}
              title={scheduledMode ? t('manager.deleteCompany.confirmScheduled') : t('manager.deleteCompany.confirmNow')}
              type="danger"
              style={styles.confirmButton}
            />

            {mode === 'active' && !!periodEnd && (
              <TouchableOpacity onPress={() => setImmediate((v) => !v)} disabled={loading} style={styles.switchLink}>
                <Text style={styles.switchText} fontType="regular">
                  {immediate ? t('manager.deleteCompany.switchToScheduled') : t('manager.deleteCompany.switchToImmediate')}
                </Text>
              </TouchableOpacity>
            )}

            {loading && <ActivityIndicator style={{ marginTop: theme.spacing(2) }} color={theme.colors.danger} />}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  modalView: {
    margin: 20,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    width: '92%',
    maxWidth: 480,
    maxHeight: '90%',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  content: {
    padding: theme.spacing(3),
    paddingTop: theme.spacing(4),
  },
  closeButton: { position: 'absolute', top: 10, right: 10, zIndex: 2, padding: 5 },
  iconWrap: { alignItems: 'center', marginBottom: theme.spacing(1) },
  title: { textAlign: 'center', fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(2) },
  body: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, lineHeight: 22, marginBottom: theme.spacing(2) },
  sectionLabel: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText, marginBottom: theme.spacing(1) },
  listRow: { flexDirection: 'row', gap: theme.spacing(1), marginBottom: theme.spacing(0.5) },
  listText: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, lineHeight: 20 },
  note: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, lineHeight: 20, marginTop: theme.spacing(1.5) },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing(1), marginTop: theme.spacing(2.5), marginBottom: theme.spacing(2) },
  checkText: { flex: 1, fontSize: theme.fontSizes.sm, color: theme.colors.headingText, lineHeight: 20 },
  label: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText, marginBottom: theme.spacing(0.75), marginTop: theme.spacing(1) },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(1.25),
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.md,
    backgroundColor: theme.colors.pageBackground,
  },
  error: { color: theme.colors.danger, fontSize: theme.fontSizes.sm, marginTop: theme.spacing(1.5) },
  confirmButton: { width: '100%', minHeight: 52, borderRadius: theme.radius.lg, marginTop: theme.spacing(2.5) },
  switchLink: { alignItems: 'center', marginTop: theme.spacing(2), padding: theme.spacing(1) },
  switchText: { color: theme.colors.bodyText, fontSize: theme.fontSizes.sm, textDecorationLine: 'underline' },
});

export default DeleteCompanyModal;
