import React, { useState, useEffect, useContext } from "react";
import { View, StyleSheet, useWindowDimensions, TouchableOpacity, ScrollView, Alert, ActivityIndicator, Platform, Linking, Pressable } from 'react-native';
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
import { PrivacySettingsCard } from "../../components/PrivacySettingsCard";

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
        text2: t('manager.account.errEnterCurrentPassword')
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
          text1: t('manager.account.errCurrentPasswordWrongTitle'),
          text2: t('manager.account.errCurrentPasswordWrong')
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

  const roleLabel = profile?.role === 'owner' ? t('manager.account.roleOwner') : t('manager.account.roleManager');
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

        <View style={[styles.columns, isLargeScreen && styles.columnsLarge]}>
          <View style={styles.column}>
            {/* Profile */}
            <Card style={styles.sectionCard}>
              <View style={styles.profileHeader}>
                <View style={styles.avatarWrapper}>
                  {profile?.public_avatar_url ? (
                    <Image source={{ uri: profile.public_avatar_url }} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatarPlaceholder}>
                      <Ionicons name="person" size={32} color={theme.colors.bodyText} />
                    </View>
                  )}
                  <TouchableOpacity
                    style={styles.editAvatarButton}
                    onPress={handleImagePickAndUpload}
                    disabled={isUploadingAvatar}
                    accessibilityLabel={t('manager.account.changePhoto')}
                  >
                    {isUploadingAvatar ? (
                      <ActivityIndicator size="small" color="white" />
                    ) : (
                      <Ionicons name="camera" size={14} color="white" />
                    )}
                  </TouchableOpacity>
                </View>
                <View style={styles.profileMainInfo}>
                  <Text style={styles.userName} fontType="bold" numberOfLines={1}>{profile?.full_name}</Text>
                  <Text style={styles.userEmail} numberOfLines={1}>{email}</Text>
                </View>
                <View style={styles.roleBadge}>
                  <Text style={styles.roleBadgeText} fontType="medium">{roleLabel}</Text>
                </View>
              </View>

              <View style={styles.divider} />

              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.profileDetails')}</Text>
              <View style={styles.form}>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.fullName')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={name}
                    onChangeText={setName}
                    placeholder={t('manager.account.fullNamePlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.phoneNumber')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholder={t('manager.account.phoneNumberPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.emailAddress')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder={t('manager.account.emailPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
              </View>
              <View style={styles.cardActions}>
                <Button
                  title={t('manager.account.saveChanges') as string}
                  onPress={handleSaveProfileChanges}
                  disabled={isSavingProfile || isProfileLoading || isUploadingAvatar}
                  loading={isSavingProfile}
                  radius={INNER_RADIUS}
                />
              </View>
            </Card>

            {/* Company */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.companyProfile')}</Text>
              <View style={styles.form}>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.companyName')}</Text>
                  <TextInput
                    style={[styles.input, !isOwner && styles.disabledInput]}
                    radius={INNER_RADIUS}
                    value={companyName}
                    onChangeText={setCompanyName}
                    editable={isOwner}
                    placeholder={t('manager.account.companyNamePlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                {userCompanyCountry && (
                  <View>
                    <Text style={styles.label} fontType="bold">{t('manager.account.country')}</Text>
                    <View style={styles.readOnlyField}>
                      <Text style={styles.countryFlag}>
                        <CountryFlag isoCode={userCompanyCountry} size={theme.iconSizes.flag} />
                      </Text>
                      <Text style={styles.readOnlyText} fontType="medium">
                        {COUNTRY_NAMES[userCompanyCountry] || userCompanyCountry}
                      </Text>
                    </View>
                  </View>
                )}
              </View>
              {isOwner ? (
                <View style={styles.cardActions}>
                  <Button
                    title={t('manager.account.update') as string}
                    onPress={handleSaveCompanyChanges}
                    disabled={isSavingCompany || companyName === userCompanyName}
                    loading={isSavingCompany}
                    radius={INNER_RADIUS}
                  />
                </View>
              ) : (
                <Text style={styles.ownerOnlyText}>{t('manager.account.errOnlyOwnerCanUpdate')}</Text>
              )}
            </Card>

            <PrivacySettingsCard companyId={userCompanyId} isOwner={isOwner} />
          </View>

          <View style={styles.column}>
            {/* Subscription */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.subscriptionBilling')}</Text>

              {/* One reading instead of separate boxes: "6 / 8 seats in use" with the bar right under it. */}
              <View style={styles.usageHeader}>
                <View style={styles.usageMain}>
                  <Text style={styles.usageBig} fontType="bold">{seatsUsed}</Text>
                  <Text style={styles.usageOf} fontType="medium">/ {seatLimit}</Text>
                  <Text style={styles.usageLabel}>{t('manager.account.seatsInUseLabel')}</Text>
                </View>
                <Text style={styles.usageValue} fontType="medium">{Math.round((seatsUsed / (seatLimit || 1)) * 100)}%</Text>
              </View>
              <View style={styles.progressBarBg}>
                <View style={[styles.progressBarFill, { width: `${Math.min((seatsUsed / (seatLimit || 1)) * 100, 100)}%` }]} />
              </View>

              {userSubscriptionPeriodEnd && (
                <View style={styles.infoLine}>
                  <Ionicons name="time-outline" size={16} color={theme.colors.bodyText} />
                  <Text style={styles.infoText}>
                    {t('manager.account.nextRenewal')}: <Text fontType="medium" style={styles.infoStrong}>{moment(userSubscriptionPeriodEnd).format('D MMMM YYYY')}</Text>
                  </Text>
                </View>
              )}
              {userScheduledWorkerSeats !== null && userScheduledWorkerSeats !== undefined && (
                <View style={styles.infoLine}>
                  <Ionicons name="arrow-down-circle-outline" size={16} color={theme.colors.bodyText} />
                  <Text style={styles.infoText}>
                    {t('manager.account.scheduledSeats')}: <Text fontType="medium" style={styles.infoStrong}>{userScheduledWorkerSeats}</Text>
                    {userScheduledChangeEffectiveAt ? ` ${t('manager.account.scheduledOn', { date: moment(userScheduledChangeEffectiveAt).format('D MMMM YYYY') })}` : ''}
                  </Text>
                </View>
              )}

              {isOwner ? (
                <View style={styles.cardActions}>
                  <Button
                    type="outline"
                    title={t('manager.account.manageSubscription') as string}
                    onPress={() => router.push('/(manager)/subscription/manage-subscription')}
                    radius={INNER_RADIUS}
                    icon={<Ionicons name="card-outline" size={16} color={theme.colors.headingText} />}
                  />
                </View>
              ) : (
                <Text style={styles.ownerOnlyText}>{t('manager.account.ownerOnlyBilling')}</Text>
              )}
            </Card>

            {/* Password */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.security')}</Text>
              <Text style={styles.cardIntro}>{t('manager.account.passwordSubtitle')}</Text>
              <View style={styles.form}>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.currentPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    secureTextEntry
                    placeholder={t('manager.account.currentPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.newPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    placeholder={t('manager.account.newPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
                <View>
                  <Text style={styles.label} fontType="bold">{t('manager.account.confirmPassword')}</Text>
                  <TextInput
                    style={styles.input}
                    radius={INNER_RADIUS}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry
                    placeholder={t('manager.account.confirmPasswordPlaceholder') as string}
                    placeholderTextColor={theme.colors.disabledText}
                  />
                </View>
              </View>
              <View style={styles.cardActions}>
                <Button
                  title={t('manager.account.updatePassword') as string}
                  onPress={handleUpdatePassword}
                  disabled={isSavingPassword}
                  loading={isSavingPassword}
                  radius={INNER_RADIUS}
                />
              </View>
            </Card>

            {/* Preferences */}
            <Card style={styles.sectionCard}>
              <Text style={styles.sectionTitle} fontType="bold">{t('manager.account.preferences')}</Text>
              <View style={styles.preferenceRow}>
                <View style={styles.preferenceInfo}>
                  <Ionicons name="globe-outline" size={20} color={theme.colors.iconColor} />
                  <View style={styles.flexShrink}>
                    <Text style={styles.preferenceLabel} fontType="medium">{t('manager.account.language')}</Text>
                    <Text style={styles.preferenceSubtitle}>{t('manager.account.languageDesc')}</Text>
                  </View>
                </View>
                <LanguagePicker variant="row" />
              </View>
              <Pressable
                style={(state: any) => [styles.preferenceRow, styles.preferenceRowLast, state.hovered && styles.preferenceRowHovered]}
                onPress={() => Linking.openURL('https://koordinate.app/support')}
              >
                <View style={styles.preferenceInfo}>
                  <Ionicons name="help-circle-outline" size={20} color={theme.colors.iconColor} />
                  <Text style={styles.preferenceLabel} fontType="medium">{t('manager.account.support')}</Text>
                </View>
                <Ionicons name="open-outline" size={16} color={theme.colors.disabledText} />
              </Pressable>
            </Card>

            {/* Danger zone (owner only, the card hides itself for everyone else) */}
            <DeleteCompanyCard />

            <View style={styles.signOutRow}>
              <Button
                type="outline"
                title={t('manager.account.signOut') as string}
                onPress={() => signOut()}
                icon={<Ionicons name="log-out-outline" size={16} color={theme.colors.headingText} />}
              />
            </View>
          </View>
        </View>
      </ScrollView>
    </AnimatedScreen>
  );
}

// Concentric corners: section cards are radius.xl with spacing(3) padding, so inner elements get 40 - 24 = 16.
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, theme.spacing(3));

const styles = StyleSheet.create({
  // Same width as the dashboard: centered, at most 1400px.
  scrollContent: {
    paddingHorizontal: theme.spacing(2),
    paddingBottom: theme.spacing(4),
    ...Platform.select({ web: { width: '100%', maxWidth: 1400, alignSelf: 'center', paddingHorizontal: theme.spacing(4) } as any }),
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
  // Same header spacing as the other manager pages.
  pageHeader: {
    paddingVertical: theme.spacing(4),
    alignItems: 'flex-start',
  },
  pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
  pageSubtitle: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
  columns: { gap: theme.spacing(2) },
  columnsLarge: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  sectionCard: {
    marginBottom: theme.spacing(2),
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.cardBackground,
    padding: theme.spacing(3),
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  sectionTitle: { fontSize: theme.fontSizes.lg, color: theme.colors.headingText, marginBottom: theme.spacing(2) },
  cardIntro: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: -theme.spacing(1), marginBottom: theme.spacing(2) },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: theme.spacing(2.5) },
  ownerOnlyText: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: theme.spacing(2) },
  divider: { height: 1, backgroundColor: theme.colors.divider, marginVertical: theme.spacing(2.5) },
  // Profile header
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(2) },
  avatarWrapper: { position: 'relative' },
  avatar: { width: 72, height: 72, borderRadius: 36 },
  avatarPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editAvatarButton: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: theme.colors.cardBackground,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileMainInfo: { flex: 1, minWidth: 0 },
  userName: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText },
  userEmail: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, marginTop: 2 },
  roleBadge: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.primaryMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  roleBadgeText: { fontSize: theme.fontSizes.xs, color: theme.colors.primary },
  // Forms
  form: { gap: theme.spacing(2) },
  label: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(1),
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  input: {
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    color: theme.colors.headingText,
  },
  disabledInput: { color: theme.colors.disabledText },
  readOnlyField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    minHeight: 44,
    paddingHorizontal: theme.spacing(2),
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: INNER_RADIUS,
  },
  readOnlyText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  countryFlag: { width: theme.iconSizes.flag, height: theme.iconSizes.flag },
  // Subscription
  // Plain numbers in the card, like the totals on corrections (no boxes inside the card).
  statsRow: { flexDirection: 'row', gap: theme.spacing(4), marginBottom: theme.spacing(2.5) },
  statTile: {},
  statValue: { fontSize: 24, color: theme.colors.headingText },
  statLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 4 },
  usageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: theme.spacing(1.25) },
  usageMain: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexShrink: 1, flexWrap: 'wrap' },
  usageBig: { fontSize: 28, color: theme.colors.headingText },
  usageOf: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
  usageLabel: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  usageValue: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText },
  progressBarBg: { height: 8, backgroundColor: theme.colors.cardBorder, borderRadius: theme.radius.pill, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: theme.colors.primary, borderRadius: theme.radius.pill },
  infoLine: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1), marginTop: theme.spacing(2) },
  infoText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText, flexShrink: 1 },
  infoStrong: { color: theme.colors.headingText },
  // Preferences
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(1),
    marginHorizontal: -theme.spacing(1),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    borderRadius: INNER_RADIUS,
  },
  preferenceRowLast: {
    borderBottomWidth: 0,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  preferenceRowHovered: { backgroundColor: theme.colors.pageBackground },
  preferenceInfo: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1.5), flexShrink: 1 },
  preferenceLabel: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  preferenceSubtitle: { fontSize: theme.fontSizes.xs, color: theme.colors.disabledText, marginTop: 2 },
  signOutRow: { flexDirection: 'row', justifyContent: 'flex-end' },
});
