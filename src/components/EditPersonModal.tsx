import React, { useState, useEffect } from 'react';
import { Modal, View, StyleSheet, ActivityIndicator, TouchableOpacity, Image, Alert } from 'react-native';
import { TextInput } from './Input';
import { Button } from './Button';
import { theme } from '../theme';
import { Employee } from '../types';
import { Ionicons } from '@expo/vector-icons';
import { Dropdown } from './Dropdown';
import { Text } from './Themed';
import { Card } from './Card';
import * as ImagePicker from 'expo-image-picker';
import { uploadAvatar } from '../services/profile';
import UserAvatar from './UserAvatar';
import Toast from 'react-native-toast-message';
import { useSession } from '~/context/AuthContext';
import { useTranslation } from 'react-i18next';

interface EditPersonModalProps {
  visible: boolean;
  onClose: () => void;
  employee: Employee | null;
  onSave: (employee: Employee) => void;
  allEmployees: Employee[];
}

const EditPersonModal: React.FC<EditPersonModalProps> = ({ visible, onClose, employee, onSave, allEmployees }) => {
  const { userRole } = useSession();
  const { t } = useTranslation();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [reportingTo, setReportingTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [error, setError] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const supervisors = allEmployees.filter(
    (e) => (e.role === 'manager' || e.role === 'owner') && e.id !== employee?.id
  );

  useEffect(() => {
    if (employee) {
      setFullName(employee.full_name);
      setEmail(employee.email || '');
      setPhone(employee.phone_number || '');
      setEmployeeNumber(employee.employee_number || '');
      setReportingTo(employee.reporting_to);
      setAvatarUrl(employee.avatar_url);
    }
  }, [employee]);

  const validatePersonForm = () => {
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const phonePattern = /^[0-9+\-()\/\s]*$/;
    const isPlaceholderEmail = trimmedEmail.includes('@koord.local');

    if (trimmedName.length < 2) {
      return t('manager.account.errEnterValidName');
    }

    if (!isPlaceholderEmail && !emailPattern.test(trimmedEmail)) {
      return t('manager.account.errEnterValidEmail');
    }

    if (trimmedPhone && !phonePattern.test(trimmedPhone)) {
      return t('manager.editPerson.invalidPhone');
    }

    return null;
  };

  const handleImagePickAndUpload = async () => {
    if (!employee) return;

    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(t('manager.account.errPermissionDenied'), t('manager.account.errCameraRollPermission'));
      return;
    }

    let result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      setIsUploadingAvatar(true);
      try {
        const localUri = result.assets[0].uri;
        const storagePath = await uploadAvatar(employee.id, localUri);
        setAvatarUrl(storagePath);
      } catch (error: any) {
        console.error("Error uploading avatar:", error);
        Alert.alert(t('manager.account.errUploadFailed'), error.message || t('manager.account.errFailedToUploadAvatar'));
      } finally {
        setIsUploadingAvatar(false);
      }
    }
  };

  const handleSave = async () => {
    const validationError = validatePersonForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!employee) {
      return;
    }

    setError('');
    setLoading(true);
    try {
      const isPlaceholderEmail = employee.email?.includes('@koord.local');
      await onSave({
        ...employee,
        full_name: fullName.trim(),
        // Don't touch placeholder internal emails - pass the original through unchanged
        email: isPlaceholderEmail ? employee.email : email.trim().toLowerCase(),
        phone_number: phone.trim() || null,
        employee_number: employeeNumber.trim() || null,
        reporting_to: reportingTo,
        avatar_url: avatarUrl,
      });
      setLoading(false);
      onClose();
    } catch (e: any) {
      setLoading(false);
      Toast.show({
        type: 'error',
        text1: t('manager.editPerson.saveFailedTitle'),
        text2: e?.message || t('manager.hourlyRate.tryAgain')
      });
    }
  };

  return (
    <Modal
      animationType="fade"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          <Card style={styles.modalView}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle} fontType="bold">{t('manager.editPerson.title')}</Text>
                <Text style={styles.modalSubtitle}>{t('manager.editPerson.subtitle')}</Text>
              </View>
              <TouchableOpacity style={styles.closeButton} onPress={onClose}>
                <Ionicons name="close" size={24} color={theme.colors.bodyText} />
              </TouchableOpacity>
            </View>

            <View style={styles.content}>
              <View style={styles.avatarSection}>
                <View style={styles.avatarWrapper}>
                  <UserAvatar 
                    avatarUrl={avatarUrl} 
                    size={90} 
                    style={styles.avatar} 
                  />
                  <TouchableOpacity 
                    style={styles.avatarEditButton} 
                    onPress={handleImagePickAndUpload}
                    disabled={isUploadingAvatar}
                  >
                    {isUploadingAvatar ? (
                      <ActivityIndicator size="small" color="white" />
                    ) : (
                      <Ionicons name="camera" size={16} color="white" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.form}>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.fullName')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t('manager.editPerson.fullNamePlaceholder')}
                    value={fullName}
                    onChangeText={setFullName}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>

                {/* Only show email field when it's a real email, not an internal placeholder */}
                {!!email && !email.includes('@koord.local') && (
                  <View style={styles.inputGroup}>
                    <Text style={styles.label} fontType="bold">{t('manager.account.emailAddress')}</Text>
                    <TextInput
                      style={styles.input}
                      placeholder={t('manager.editPerson.emailPlaceholder')}
                      value={email}
                      onChangeText={setEmail}
                      editable={userRole === 'owner'}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      placeholderTextColor={theme.colors.disabledText}
                    />
                    {userRole !== 'owner' && (
                      <Text style={styles.fieldHint}>{t('manager.editPerson.emailOwnerOnly')}</Text>
                    )}
                  </View>
                )}

                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.phoneNumber')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t('manager.editPerson.phonePlaceholder')}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>

                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.editPerson.employeeNumberLabel')}</Text>
                  <TextInput
                    style={styles.input}
                    placeholder={t('manager.editPerson.employeeNumberPlaceholder')}
                    value={employeeNumber}
                    onChangeText={setEmployeeNumber}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                  <Text style={styles.fieldHint}>{t('manager.editPerson.employeeNumberHint')}</Text>
                </View>

                {employee?.role === 'worker' && (
                  <View style={styles.inputGroup}>
                    <Text style={styles.label} fontType="bold">{t('manager.employees.colReportingTo')}</Text>
                    <Dropdown
                      style={styles.dropdown}
                      placeholderStyle={styles.placeholderStyle}
                      selectedTextStyle={styles.selectedTextStyle}
                      inputSearchStyle={styles.inputSearchStyle}
                      iconStyle={styles.iconStyle}
                      data={supervisors.map(person => ({ label: person.full_name, value: person.id }))}
                      search
                      maxHeight={300}
                      labelField="label"
                      valueField="value"
                      placeholder={t('manager.editPerson.selectSupervisor')}
                      searchPlaceholder={t('manager.companySetup.searchPlaceholder')}
                      value={reportingTo}
                      onChange={item => setReportingTo(item.value)}
                    />
                  </View>
                )}

              </View>
            </View>
            
            <View style={styles.footer}>
              <Button 
                onPress={handleSave} 
                disabled={loading || isUploadingAvatar} 
                style={styles.saveButton}
                title={t('manager.account.saveChanges')}
                loading={loading}
              />
            </View>
          </Card>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: '90%',
    maxWidth: 550,
  },
  modalView: {
    padding: 0,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: theme.spacing(3),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  modalTitle: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
  },
  modalSubtitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  closeButton: {
    backgroundColor: theme.colors.pageBackground,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: theme.spacing(3),
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: theme.spacing(3),
  },
  avatarWrapper: {
    position: 'relative',
  },
  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 3,
    borderColor: 'white',
  },
  avatarPlaceholder: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: 'white',
  },
  avatarEditButton: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: theme.colors.primary,
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'white',
  },
  form: {
    gap: theme.spacing(2),
  },
  inputGroup: {
    marginBottom: theme.spacing(1),
  },
  label: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(1),
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    height: 48,
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    fontSize: 16,
    color: theme.colors.headingText,
  },
  dropdown: {
    height: 48,
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing(2),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  footer: {
    padding: theme.spacing(3),
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderColor,
  },
  saveButton: {
    backgroundColor: theme.colors.primary,
    height: 52,
    borderRadius: theme.radius.lg,
  },
  placeholderStyle: {
    fontSize: 16,
    color: theme.colors.disabledText,
  },
  selectedTextStyle: {
    fontSize: 16,
    color: theme.colors.headingText,
  },
  iconStyle: {
    width: 20,
    height: 20,
  },
  inputSearchStyle: {
    height: 40,
    fontSize: 16,
  },
  fieldHint: {
    fontSize: 12,
    color: theme.colors.disabledText,
    marginTop: 6,
  },
});

export default EditPersonModal;
