import React, { useState, useContext, useEffect } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, Platform, Share } from 'react-native';
import { TextInput } from './Input';
import { InvitesContext } from '../context/InvitesContext';
import { Button } from './Button';
import { theme } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { Dropdown } from './Dropdown';
import Toast from 'react-native-toast-message';
import { Text } from './Themed';
import { Invite } from '../types';
import { useSession } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';

interface InvitePersonModalProps {
  visible: boolean;
  onClose: () => void;
}

const InvitePersonModal: React.FC<InvitePersonModalProps> = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'worker' | 'manager'>('worker');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generatedLink, setGeneratedLink] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState<Invite | null>(null);

  const invitesContext = useContext(InvitesContext);
  const { userRole } = useSession();
  const isOwner = userRole === 'owner';

  // Reset form state when the modal is closed
  useEffect(() => {
    if (!visible) {
      setFullName('');
      setEmail('');
      setRole('worker');
      setError('');
      setLoading(false);
      setGeneratedLink('');
      setGeneratedInvite(null);
    }
  }, [visible]);

  const validateInviteForm = () => {
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (trimmedName.length < 2) {
      return t('manager.account.errEnterValidName');
    }

    if (role === 'manager' && !isOwner) {
      return t('manager.invitePerson.ownerOnlyManagers');
    }

    if (role === 'manager' && !emailPattern.test(trimmedEmail)) {
      return t('manager.invitePerson.invalidManagerEmail');
    }

    return null;
  };

  const handleShareLink = async () => {
    if (!generatedLink) {
      return;
    }

    try {
      if (Platform.OS === 'web' && navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedLink);
        Toast.show({
          type: 'success',
          text1: t('manager.employees.linkCopiedTitle'),
          text2: t('manager.invitePerson.linkCopiedMessage')
        });
        return;
      }

      await Share.share({
        message: generatedLink,
        url: generatedLink,
      });
    } catch (e) {
      Toast.show({
        type: 'error',
        text1: t('manager.invitePerson.shareFailedTitle'),
        text2: t('manager.invitePerson.shareFailedMessage')
      });
    }
  };

  const handleInvite = async () => {
    const validationError = validateInviteForm();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await invitesContext?.createInvite({
        full_name: fullName.trim(),
        email: role === 'manager' ? email.trim().toLowerCase() : undefined,
        role,
      });

      if (!result?.inviteLink) {
        throw new Error(t('manager.invitePerson.noInviteLink'));
      }

      setGeneratedLink(result.inviteLink);
      setGeneratedInvite(result.invite);

      Toast.show({
        type: 'success',
        text1: t('manager.invitePerson.inviteReadyTitle'),
        text2: t('manager.invitePerson.inviteReadyMessage', { name: fullName.trim() })
      });
    } catch (e: any) {
      console.error('InvitePersonModal: failed to create invite', e);
      
      // Parse error response for seat limit errors
      let errorMessage = t('manager.invitePerson.inviteFailedMessage');
      let toastMessage = t('manager.invitePerson.inviteFailedMessage');
      
      if (e?.message) {
        errorMessage = e.message;
        toastMessage = e.message;
      }
      
      setError(errorMessage);
      Toast.show({
        type: 'error',
        text1: t('manager.invitePerson.inviteFailedTitle'),
        text2: toastMessage.length > 100 ? toastMessage.substring(0, 97) + '...' : toastMessage
      });
    } finally {
      setLoading(false);
    }
  };
  
  // ... (rest of the component is the same)
  const roleOptions = isOwner
    ? [
        { label: t('manager.employees.roleWorker'), value: 'worker' },
        { label: t('manager.employees.roleManager'), value: 'manager' },
      ]
    : [{ label: t('manager.employees.roleWorker'), value: 'worker' }];

  return (
    <Modal
      animationType="fade"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.centeredView}>
        <View style={styles.modalView}>
          <TouchableOpacity style={styles.closeButton} onPress={onClose}>
            <Ionicons name="close-circle-outline" size={24} color={theme.colors.bodyText} />
          </TouchableOpacity>
          <Text style={styles.modalText}>{generatedLink ? t('manager.invitePerson.linkReadyTitle') : t('manager.invitePerson.title')}</Text>

          {generatedLink ? (
            <>
              <Text style={styles.successText}>
                {t('manager.invitePerson.shareLinkDesc', { name: fullName.trim() || t('manager.employees.workerFallback') })}
              </Text>
              
              {generatedInvite?.invite_code ? (
                <View style={styles.codeCard}>
                  <Text style={styles.codeLabel} fontType="bold">{t('manager.employees.inviteCode')}</Text>
                  <Text style={styles.codeValue} fontType="bold">{generatedInvite.invite_code}</Text>
                  <Text style={styles.codeHint}>{t('manager.invitePerson.codeHint')}</Text>
                </View>
              ) : null}

              <View style={styles.linkCard}>
                <View style={styles.linkHeader}>
                  <Ionicons name="link-outline" size={18} color={theme.colors.bodyText} />
                  <Text style={styles.linkLabel} fontType="bold">{t('manager.invitePerson.inviteLink')}</Text>
                </View>
                <Text style={styles.linkValue} numberOfLines={2} ellipsizeMode="middle">
                  {generatedLink}
                </Text>
              </View>

              <View style={styles.buttonContainer}>
                <Button
                  onPress={handleShareLink}
                  title={Platform.OS === 'web' ? t('manager.employees.copyLink') : t('manager.employees.shareLink')}
                  style={styles.primaryButton}
                  textStyle={styles.primaryButtonText}
                />
              </View>
              <View style={styles.buttonContainer}>
                <Button
                  onPress={onClose}
                  title={t('manager.employees.done')}
                  type="secondary"
                  style={styles.secondaryButton}
                  textStyle={styles.secondaryButtonText}
                />
              </View>
            </>
          ) : (
            <>
              {error && <Text style={styles.errorText}>{error}</Text>}

              <TextInput
                style={styles.input}
                placeholder={t('manager.invitePerson.fullNamePlaceholder')}
                value={fullName}
                onChangeText={setFullName}
                placeholderTextColor={theme.colors.bodyText}
              />
              {isOwner ? (
                <Dropdown
                  style={styles.dropdown}
                  placeholderStyle={styles.placeholderStyle}
                  selectedTextStyle={styles.selectedTextStyle}
                  iconStyle={styles.iconStyle}
                  data={roleOptions}
                  maxHeight={300}
                  labelField="label"
                  valueField="value"
                  placeholder={t('manager.invitePerson.selectRole')}
                  value={role}
                  onChange={item => {
                    const nextRole = item.value as 'worker' | 'manager';
                    setRole(nextRole);
                    if (nextRole === 'worker') {
                      setEmail('');
                    }
                  }}
                />
              ) : (
                <View style={styles.roleNotice}>
                  <Text style={styles.roleNoticeText} fontType="regular">{t('manager.invitePerson.workersOnlyNotice')}</Text>
                </View>
              )}

              {role === 'manager' ? (
                <TextInput
                  style={styles.input}
                  placeholder={t('manager.invitePerson.managerEmailPlaceholder')}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholderTextColor={theme.colors.bodyText}
                />
              ) : null}
              
              <View style={styles.buttonContainer}>
                <Button
                  onPress={handleInvite}
                  disabled={loading}
                  loading={loading}
                  title={t('manager.invitePerson.generateButton')}
                  style={styles.primaryButton}
                  textStyle={styles.primaryButtonText}
                />
              </View>
            </>
          )}
        </View>
      </View>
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
    backgroundColor: theme.colors.cardBackground, // Changed from 'white'
    borderRadius: theme.radius.lg, // Changed from 20
    padding: 35,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
    width: '90%',
    maxWidth: 400,
    borderColor: theme.colors.borderColor, // Added
    borderWidth: 1, // Added
  },
  modalText: {
    marginBottom: theme.spacing(3), // Changed from 25
    textAlign: 'center',
    fontSize: theme.fontSizes.xl, // Changed from 24
    fontWeight: 'bold', // Kept as fontWeight for now
    color: theme.colors.headingText, // Added
  },
  closeButton: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 1,
    padding: 5,
  },
  input: {
    width: '100%',
    height: theme.spacing(6), // Changed from 50
    borderColor: theme.colors.borderColor, // Changed from '#ddd'
    borderWidth: 1,
    borderRadius: theme.radius.md, // Changed from 10
    paddingHorizontal: theme.spacing(3), // Changed from 15
    marginBottom: theme.spacing(2), // Changed from 15
    fontSize: theme.fontSizes.md, // Changed from 16
    color: theme.colors.bodyText, // Ensure text color is readable
  },
  buttonContainer: {
    width: '100%',
    marginTop: theme.spacing(2), // Changed from 10
  },
  successText: {
    color: theme.colors.bodyText,
    textAlign: 'center',
    marginBottom: theme.spacing(2),
  },
  codeCard: {
    width: '100%',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    alignItems: 'center',
    marginBottom: theme.spacing(2),
  },
  codeLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: theme.spacing(0.5),
  },
  codeValue: {
    fontSize: 24,
    letterSpacing: 3,
    color: theme.colors.headingText,
  },
  codeHint: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(0.5),
    opacity: 0.7,
  },
  linkCard: {
    width: '100%',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    marginBottom: theme.spacing(2),
  },
  linkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  linkLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  linkValue: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.headingText,
    lineHeight: 20,
  },
  primaryButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: theme.radius.lg,
  },
  primaryButtonText: {
    fontSize: theme.fontSizes.md,
  },
  errorText: {
    color: theme.colors.danger,
    marginBottom: theme.spacing(2), // Changed from 10
    textAlign: 'center',
  },
  secondaryButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  secondaryButtonText: {
    color: theme.colors.primary,
    fontSize: theme.fontSizes.md,
  },
  dropdown: {
    width: '100%',
    height: theme.spacing(6), // Changed from 50
    borderColor: theme.colors.borderColor, // Changed from '#ddd'
    borderWidth: 1,
    borderRadius: theme.radius.md, // Changed from 10
    paddingHorizontal: theme.spacing(3), // Changed from 15
    marginBottom: theme.spacing(2), // Changed from 15
    backgroundColor: theme.colors.pageBackground, // Changed from 'white'
  },
  placeholderStyle: {
    fontSize: theme.fontSizes.md, // Changed from 16
    color: theme.colors.bodyText, // Ensure placeholder color is readable
  },
  selectedTextStyle: {
    fontSize: theme.fontSizes.md, // Changed from 16
    color: theme.colors.headingText, // Ensure selected text color is readable
  },
  iconStyle: {
    width: 20,
    height: 20,
  },
  roleNotice: {
    width: '100%',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
  },
  roleNoticeText: {
    color: theme.colors.bodyText,
    fontSize: theme.fontSizes.sm,
  },
});

export default InvitePersonModal;
