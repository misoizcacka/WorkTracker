import React, { useState, useEffect, useContext } from "react";
import { View, StyleSheet, useWindowDimensions, TouchableOpacity, ScrollView, Alert, ActivityIndicator, Platform, Linking } from 'react-native';
import { Image } from '../../components/SecureImage';
import { TextInput } from '../../components/Input';
import { Text } from "../../components/Themed";
import * as ImagePicker from 'expo-image-picker';
import Toast from 'react-native-toast-message';
import moment from 'moment';
import { useTranslation } from 'react-i18next';

import { Card } from "../../components/Card";
import { Button } from "../../components/Button";
import { theme } from "../../theme";
import AnimatedScreen from "../../components/AnimatedScreen";
import { useSession } from "../../context/AuthContext";
import { useProfile } from "../../context/ProfileContext";
import { EmployeesContext, EmployeesContextType } from "../../context/EmployeesContext";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { uploadAvatar, updateEmployeeProfile } from "../../services/profile";
import { supabase } from "../../utils/supabase";
import { LanguagePicker } from "../../components/LanguagePicker";
import CountryFlag from '~/components/CountryFlag';
import DeleteCompanyCard from "../../components/DeleteCompanyCard";

const COUNTRY_NAMES: Record<string, string> = {
  DE: 'Germany', AT: 'Austria', NL: 'Netherlands', BE: 'Belgium', PL: 'Poland', SE: 'Sweden',
  FR: 'France', ES: 'Spain', IT: 'Italy', GB: 'United Kingdom', US: 'United States'
};


export default function ManagerAccount() {
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 900;
  const { t } = useTranslation();
  const {
    signOut,
    user,
    userCompanyName,
    userCompanyId,
    userCompanyCountry,
    userSubscriptionPeriodEnd,
    userScheduledWorkerSeats,
    userScheduledChangeEffectiveAt,
    userRole,
    refreshUser,
  } = useSession()!;
  const { profile, isLoading: isProfileLoading, refetchProfile } = useProfile();
  const employeesContext = useContext(EmployeesContext) as EmployeesContextType;
  const router = useRouter();

  const [name, setName] = useState(profile?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(profile?.phone_number || '');
  const [companyName, setCompanyName] = useState(userCompanyName || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSavingCompany, setIsSavingCompany] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.full_name || '');
      setPhone(profile.phone_number || '');
    }
  }, [profile]);

  useEffect(() => {
    if (userCompanyName) {
      setCompanyName(userCompanyName);
    }
  }, [userCompanyName]);

  useEffect(() => {
    if (user?.email) {
      setEmail(user.email);
    }
  }, [user?.email]);

  const handleImagePickAndUpload = async () => {
    if (!user?.id) {
        Alert.alert(t('manager.account.errUserNotLoggedIn'));
        return;
    }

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
        const storagePath = await uploadAvatar(user.id, localUri);
        await updateEmployeeProfile(user.id, { avatar_url: storagePath });
        await refetchProfile();
        Toast.show({ type: 'success', text1: t('manager.account.avatarUpdated') });
      } catch (error: any) {
        console.error("Error uploading avatar:", error);
        Alert.alert(t('manager.account.errUploadFailed'), error.message || t('manager.account.errFailedToUploadAvatar'));
      } finally {
        setIsUploadingAvatar(false);
      }
    }
  };

  const handleSaveProfileChanges = async () => {
    if (!user?.id || !profile) {
        Alert.alert(t('manager.account.errProfileNotLoaded'));
        return;
    }
    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phone.trim();
    const normalizedCurrentEmail = (profile.email || user.email || '').trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (trimmedName.length < 2) {
        Alert.alert(t('manager.account.errInvalidName'), t('manager.account.errEnterValidName'));
        return;
    }

    if (!emailPattern.test(trimmedEmail)) {
        Alert.alert(t('manager.account.errInvalidEmail'), t('manager.account.errEnterValidEmail'));
        return;
    }

    if (
      trimmedName === (profile.full_name || '').trim() &&
      trimmedPhone === (profile.phone_number || '').trim() &&
      trimmedEmail === normalizedCurrentEmail
    ) {
        Toast.show({ type: 'info', text1: t('manager.account.noChanges'), text2: t('manager.account.noProfileChanges') });
        return;
    }

    setIsSavingProfile(true);
    try {
        if (employeesContext?.updateEmployee) {
          await employeesContext.updateEmployee({
            ...profile,
            full_name: trimmedName,
            email: trimmedEmail,
            phone_number: trimmedPhone || null,
            employee_number: profile.employee_number || null,
          });
        } else {
          await updateEmployeeProfile(user.id, { full_name: trimmedName, phone_number: trimmedPhone || null });
        }
        await refreshUser();
        await refetchProfile();
        Toast.show({ type: 'success', text1: t('manager.account.profileSaved'), text2: t('manager.account.profileSavedDesc') });
    } catch (error: any) {
        console.error("Error saving profile changes:", error);
        Alert.alert(t('manager.account.errSaveFailed'), error.message || t('manager.account.errFailedToSaveProfile'));
    } finally {
        setIsSavingProfile(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!currentPassword) {
      Toast.show({ 
        type: 'error', 
        text1: t('manager.account.errPasswordRequired'), 
        text2: 'Please enter your current password' 
      });
      return;
    }

    if (!newPassword) {
      Toast.show({ 
        type: 'error', 
        text1: t('manager.account.errPasswordRequired'), 
        text2: t('manager.account.errEnterNewPassword') 
      });
      return;
    }

    if (newPassword.length < 10) {
      Toast.show({ 
        type: 'error', 
        text1: t('manager.account.errPasswordTooShort'), 
        text2: t('manager.account.errPasswordLength') 
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      Toast.show({ 
        type: 'error', 
        text1: t('manager.account.errPasswordsDoNotMatch'), 
        text2: t('manager.account.errPasswordMatchMsg') 
      });
      return;
    }

    setIsSavingPassword(true);
    try {
      // First verify current password by signing in
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email,
        password: currentPassword,
      });

      if (signInError) {
        Toast.show({ 
          type: 'error', 
          text1: 'Current Password Incorrect', 
          text2: 'The current password you entered is wrong.' 
        });
        return;
      }

      // Now update to new password
      const { error } = await supabase.auth.updateUser({ password: newPassword });

      if (error) throw error;

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      Toast.show({ type: 'success', text1: t('manager.account.passwordUpdated'), text2: t('manager.account.passwordUpdatedDesc') });
    } catch (error: any) {
      console.error("Error updating password:", error);
      Toast.show({ 
        type: 'error', 
        text1: t('manager.account.errUpdateFailed'), 
        text2: error.message || t('manager.account.errFailedToUpdatePassword') 
      });
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleSaveCompanyChanges = async () => {
    if (userRole !== 'owner') {
      Alert.alert(t('manager.account.errNotAllowed'), t('manager.account.errOnlyOwnerCanUpdate'));
      return;
    }
    if (!userCompanyId) return;
    if (companyName === userCompanyName) {
        Toast.show({ type: 'info', text1: t('manager.account.noChanges'), text2: t('manager.account.noCompanyChanges') });
        return;
    }

    setIsSavingCompany(true);
    try {
        const { error } = await supabase
            .from('companies')
            .update({ name: companyName })
            .eq('id', userCompanyId);

        if (error) throw error;
        
        await refreshUser();
        Toast.show({ type: 'success', text1: t('manager.account.companyUpdated'), text2: t('manager.account.companyUpdatedDesc') });
    } catch (error: any) {
        console.error("Error saving company changes:", error);
        Alert.alert(t('manager.account.errSaveFailed'), error.message || t('manager.account.errFailedToUpdateCompany'));
    } finally {
        setIsSavingCompany(false);
    }
  };

  if (isProfileLoading) {
    return (
      <AnimatedScreen>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText} fontType="regular">{t('manager.account.loading')}</Text>
        </View>
      </AnimatedScreen>
    );
  }

  const roleLabel = profile?.role ? profile.role.toUpperCase() : 'MANAGER';
  const isOwner = userRole === 'owner';
  const seatsUsed = employeesContext?.seatsUsed || 0;
  const seatLimit = employeesContext?.seatLimit || 0;

  return (
    <AnimatedScreen>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} fontType="bold">{t('manager.account.title')}</Text>
          <Text style={styles.pageSubtitle}>
            {isOwner ? t('manager.account.subtitleOwner') : t('manager.account.subtitleManager')}
          </Text>
        </View>

        <View style={styles.accountContent}>
          <View style={styles.column}>
            {/* 1. Profile Section */}
            <Card style={styles.sectionCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.profileDetails')}</Text>
                <View style={styles.roleBadge}>
                  <Text style={styles.roleBadgeText} fontType="bold">{roleLabel}</Text>
                </View>
              </View>

              <View style={styles.profileHeader}>
                <View style={styles.avatarWrapper}>
                  {profile?.public_avatar_url ? (
                    <Image source={{ uri: profile.public_avatar_url }} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatarPlaceholder}>
                      <Ionicons name="person" size={40} color={theme.colors.bodyText} />
                    </View>
                  )}
                  <TouchableOpacity 
                    style={styles.editAvatarButton} 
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
                <View style={styles.profileMainInfo}>
                  <Text style={styles.userName} fontType="bold">{profile?.full_name}</Text>
                  <Text style={styles.userEmail}>{email}</Text>
                </View>
              </View>

              <View style={styles.form}>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.fullName')}</Text>
                  <TextInput 
                    style={styles.input} 
                    value={name} 
                    onChangeText={setName} 
                    placeholder={t('manager.account.fullNamePlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.phoneNumber')}</Text>
                  <TextInput 
                    style={styles.input} 
                    value={phone} 
                    onChangeText={setPhone} 
                    keyboardType="phone-pad" 
                    placeholder={t('manager.account.phoneNumberPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.emailAddress')}</Text>
                  <TextInput 
                    style={styles.input}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder={t('manager.account.emailPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                
                <Button 
                  title={t('manager.account.saveChanges') as string}
                  onPress={handleSaveProfileChanges} 
                  disabled={isSavingProfile || isProfileLoading || isUploadingAvatar} 
                  style={styles.primaryButton}
                  loading={isSavingProfile}
                />
              </View>
            </Card>

            <View style={{ opacity: isOwner ? 1 : 0.55 }}>
              <Card style={styles.sectionCard}>
                <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.companyProfile')}</Text>
                <View style={styles.form}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.label} fontType="bold">{t('manager.account.companyName')}</Text>
                    <TextInput
                      style={[styles.input, !isOwner && styles.disabledInput]}
                      value={companyName}
                      onChangeText={setCompanyName}
                      editable={isOwner}
                      placeholder={t('manager.account.companyNamePlaceholder') as string}
                      placeholderTextColor={theme.colors.disabledText}
                    />
                  </View>
                  
                  {/* Country Info */}
                  {userCompanyCountry && (
                    <View style={styles.inputGroup}>
                      <Text style={styles.label} fontType="bold">Country</Text>
                      <View style={styles.countryDisplay}>
                        <Text style={styles.countryFlag}>
                          <CountryFlag isoCode={userCompanyCountry} size={theme.iconSizes.flag} />
                        </Text>
                        <Text style={styles.countryText} fontType="medium">
                          {COUNTRY_NAMES[userCompanyCountry] || userCompanyCountry}
                        </Text>
                      </View>
                    </View>
                  )}

                  <Button
                    title={t('manager.account.update') as string}
                    onPress={handleSaveCompanyChanges}
                    disabled={!isOwner || isSavingCompany || companyName === userCompanyName}
                    style={styles.primaryButton}
                    loading={isSavingCompany}
                  />
                </View>
              </Card>
            </View>
          </View>

          <View style={styles.column}>
            <View style={{ opacity: isOwner ? 1 : 0.6 }}>
              <Card style={styles.sectionCard}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.subscriptionBilling')}</Text>
                  <Ionicons name="card-outline" size={20} color={theme.colors.primary} />
                </View>

                <View style={styles.subscriptionStats}>
                  <View style={styles.subStatBox}>
                    <Text style={styles.subStatValue} fontType="bold">{seatsUsed}</Text>
                    <Text style={styles.subStatLabel}>{t('manager.account.activeWorkers')}</Text>
                  </View>
                  <View style={[styles.subStatBox, styles.subStatDivider]}>
                    <Text style={styles.subStatValue} fontType="bold">{seatLimit}</Text>
                    <Text style={styles.subStatLabel}>{t('manager.account.workerSeats')}</Text>
                  </View>
                </View>

                <View style={styles.usageContainer}>
                  <View style={styles.usageHeader}>
                    <Text style={styles.usageLabel}>{t('manager.account.seatUtilization')}</Text>
                    <Text style={styles.usageValue}>{Math.round((seatsUsed / (seatLimit || 1)) * 100)}%</Text>
                  </View>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${Math.min((seatsUsed / (seatLimit || 1)) * 100, 100)}%` }
                      ]}
                    />
                  </View>
                </View>

                {userSubscriptionPeriodEnd && (
                  <View style={styles.periodContainer}>
                    <Ionicons name="time-outline" size={16} color={theme.colors.bodyText} />
                    <Text style={styles.periodEndText}>
                      {t('manager.account.nextRenewal')}: <Text fontType="bold" style={{ color: theme.colors.headingText }}>{moment(userSubscriptionPeriodEnd).format('MMMM D, YYYY')}</Text>
                    </Text>
                  </View>
                )}

                {userScheduledWorkerSeats !== null && userScheduledWorkerSeats !== undefined && (
                  <View style={styles.periodContainer}>
                    <Ionicons name="arrow-down-circle-outline" size={16} color={theme.colors.primary} />
                    <Text style={styles.periodEndText}>
                      {t('manager.account.scheduledSeats')}: <Text fontType="bold" style={{ color: theme.colors.headingText }}>{userScheduledWorkerSeats}</Text>
                      {userScheduledChangeEffectiveAt ? ` ${t('manager.account.scheduledOn', { date: moment(userScheduledChangeEffectiveAt).format('MMMM D, YYYY') })}` : ''}
                    </Text>
                  </View>
                )}

                <Button
                  title={t('manager.account.manageSubscription') as string}
                  onPress={() => router.push('/(manager)/subscription/manage-subscription')}
                  disabled={!isOwner}
                  style={styles.manageSubButton}
                />
                {!isOwner && (
                  <Text style={{ fontSize: 12, color: theme.colors.disabledText, marginTop: theme.spacing(1), textAlign: 'center' }}>
                    {t('manager.account.ownerOnlyBilling')}
                  </Text>
                )}
              </Card>
            </View>

            {/* 4. Security */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.security')}</Text>
              <View style={styles.securityItem}>
                <View style={styles.securityInfo}>
                  <View style={styles.securityIcon}>
                    <Ionicons name="lock-closed-outline" size={20} color={theme.colors.primary} />
                  </View>
                  <View>
                    <Text style={styles.securityTitle} fontType="medium">{t('manager.account.passwordLabel')}</Text>
                    <Text style={styles.securitySubtitle}>{t('manager.account.passwordSubtitle')}</Text>
                  </View>
                </View>
              </View>
              <View style={styles.form}>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.currentPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    secureTextEntry
                    placeholder={t('manager.account.currentPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.newPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    placeholder={t('manager.account.newPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View style={styles.inputGroup}>
                  <Text style={styles.label} fontType="bold">{t('manager.account.confirmPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry
                    placeholder={t('manager.account.confirmPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <Button
                  title={t('manager.account.updatePassword') as string}
                  onPress={handleUpdatePassword}
                  disabled={isSavingPassword}
                  style={styles.primaryButton}
                  loading={isSavingPassword}
                />
              </View>
            </Card>

            {/* 5. Preferences */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.preferences')}</Text>
              <View style={styles.preferenceRow}>
                <View style={styles.preferenceInfo}>
                  <Ionicons name="globe-outline" size={20} color={theme.colors.primary} />
                  <View>
                    <Text style={styles.preferenceLabel} fontType="medium">{t('manager.account.language')}</Text>
                    <Text style={styles.preferenceSubtitle}>{t('manager.account.languageDesc')}</Text>
                  </View>
                </View>
                <LanguagePicker variant="row" />
              </View>
              <TouchableOpacity
                style={styles.preferenceRow}
                onPress={() => Linking.openURL('https://koordinate.app/support')}
                activeOpacity={0.7}
              >
                <View style={styles.preferenceInfo}>
                  <Ionicons name="help-circle-outline" size={20} color={theme.colors.primary} />
                  <Text style={styles.preferenceLabel} fontType="medium">{t('manager.account.support')}</Text>
                </View>
                <Ionicons name="open-outline" size={16} color={theme.colors.disabledText} />
              </TouchableOpacity>
            </Card>

            {/* 6. Danger zone (owner only, the card hides itself for everyone else) */}
            <DeleteCompanyCard />

            {/* 7. Logout */}
            <Button 
              title={t('manager.account.signOut') as string}
              onPress={() => signOut()} 
              style={styles.logoutButton}
            />
          </View>
        </View>
      </ScrollView>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing(1),
  },
  preferenceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
  },
  preferenceLabel: {
    fontSize: 15,
    color: theme.colors.headingText,
  },
  preferenceSubtitle: {
    fontSize: 12,
    color: theme.colors.disabledText,
    marginTop: 2,
  },
  scrollContent: {
    paddingBottom: theme.spacing(4),
    ...Platform.select({
      web: {
        maxWidth: 1200,
        alignSelf: 'center',
        paddingHorizontal: theme.spacing(4),
      },
    }),
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
  },
  loadingText: {
    marginTop: theme.spacing(2),
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
  },
  pageHeader: {
    paddingVertical: theme.spacing(4),
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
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
  accountContent: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: -theme.spacing(2),
  },
  column: {
    width: '100%',
    paddingHorizontal: theme.spacing(2),
    ...Platform.select({
      web: {
        width: '50%',
      },
    }),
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
    fontSize: theme.fontSizes.lg,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(3),
  },
  roleBadge: {
    backgroundColor: theme.colors.primary + '15',
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.5),
    borderRadius: theme.radius.pill,
  },
  roleBadgeText: {
    fontSize: 10,
    color: theme.colors.primary,
    letterSpacing: 1,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing(4),
  },
  avatarWrapper: {
    position: 'relative',
    marginRight: theme.spacing(3),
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
  editAvatarButton: {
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
  profileMainInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 22,
    color: theme.colors.headingText,
  },
  userEmail: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
    marginTop: 2,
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
  disabledInput: {
    backgroundColor: theme.colors.borderColor + '30',
    color: theme.colors.disabledText,
  },
  inputHint: {
    fontSize: 11,
    color: theme.colors.disabledText,
    marginTop: 4,
    marginLeft: 4,
  },
  primaryButton: {
    height: 52,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
    marginTop: theme.spacing(2),
  },
  manageSubButton: {
    height: 52,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.lg,
  },
  logoutButton: {
    height: 52,
    backgroundColor: theme.colors.danger,
    borderRadius: theme.radius.lg,
    marginTop: theme.spacing(1),
  },
  subscriptionStats: {
    flexDirection: 'row',
    backgroundColor: theme.colors.pageBackground,
    borderRadius: theme.radius.lg,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  subStatBox: {
    flex: 1,
    alignItems: 'center',
  },
  subStatDivider: {
    borderLeftWidth: 1,
    borderColor: theme.colors.borderColor,
  },
  subStatValue: {
    fontSize: 24,
    color: theme.colors.primary,
  },
  subStatLabel: {
    fontSize: 11,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    marginTop: 4,
  },
  usageContainer: {
    marginBottom: theme.spacing(2),
  },
  usageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1),
  },
  usageLabel: {
    fontSize: 13,
    color: theme.colors.bodyText,
  },
  usageValue: {
    fontSize: 13,
    color: theme.colors.headingText,
    fontWeight: 'bold',
  },
  progressBarBg: {
    height: 8,
    backgroundColor: theme.colors.borderColor,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  periodContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: theme.spacing(3),
    paddingHorizontal: 4,
  },
  periodEndText: {
    fontSize: 13,
    color: theme.colors.bodyText,
  },
  securityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing(1),
  },
  securityInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(2),
  },
  securityIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: theme.colors.primary + '10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  securityTitle: {
    fontSize: 16,
    color: theme.colors.headingText,
  },
  securitySubtitle: {
    fontSize: 12,
    color: theme.colors.disabledText,
  },
  securityAction: {
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1),
  },
  securityActionText: {
    fontSize: 12,
    color: theme.colors.primary,
    letterSpacing: 0.5,
  },
  countryDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    minHeight: 48,
  },
  countryFlag: {
    width: theme.iconSizes.flag,
    height: theme.iconSizes.flag,
  },
  countryText: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
});
