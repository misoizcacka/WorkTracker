import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator, ScrollView, TouchableOpacity } from 'react-native';
import { TextInput } from '../../components/Input';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { theme } from '../../theme';
import AnimatedScreen from '../../components/AnimatedScreen';
import { useSession } from '../../context/AuthContext';
import { supabase } from '../../utils/supabase';
import { Dropdown } from '../../components/Dropdown';
import { countries } from '../../utils/countries';
import { Text } from '../../components/Themed';
import { Logo } from '~/components/Logo';
import CountryFlag from '~/components/CountryFlag';
import { OnboardingLayout } from '../../components/OnboardingSteps';

// Card: radius.xl with spacing(3) padding, so the fields and the button get the nested radius (16).
const CARD_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, CARD_PADDING);

/**
 * Last onboarding step for a new owner: company name and country. Shown on its own, without the
 * side menu, because every other manager page redirects back here until it is saved.
 */
export default function CompanySetup() {
  const router = useRouter();
  const { t } = useTranslation();
  const { user, session, refreshUser, isLoading, userCompanyId, signOut, userRole, isCompanyDetailsComplete } = useSession();
  // Setup is done once, by the owner. Anyone else (or the owner afterwards, e.g. by typing the
  // URL) goes to the dashboard; company details are changed on the account page.
  const setupDone = isCompanyDetailsComplete || !!user?.user_metadata?.company_setup_complete;
  const mayUseSetup = userRole === 'owner' && !setupDone;

  const [companyName, setCompanyName] = useState('');
  const [selectedCountry, setSelectedCountry] = useState<{ name: string; emoji: string; code: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasFetchedOnce, setHasFetchedOnce] = useState(false);

  useEffect(() => {
    if (isLoading) return;
    if (!user || !session) {
      router.replace('/(guest)/login');
      return;
    }
    if (!mayUseSetup) {
      router.replace('/(manager)/dashboard');
      return;
    }
    if (!userCompanyId) {
      setError(t('manager.companySetup.errorNoCompany'));
      setLoading(false);
      return;
    }
    // Only fetch once to prevent an infinite loop
    if (hasFetchedOnce) return;

    const fetchCompanyDetails = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: companyFetchError } = await supabase
          .from('companies')
          .select('name, country')
          .eq('id', userCompanyId)
          .single();

        if (companyFetchError) {
          console.error('Error fetching company details:', companyFetchError);
          setError(t('manager.companySetup.errorLoad'));
        } else if (data) {
          setCompanyName(data.name || '');
          if (data.country) {
            setSelectedCountry(countries.find(c => c.code === data.country) || null);
          }
        }
      } catch (err: any) {
        console.error('Unexpected error fetching company details:', err?.message);
        setError(t('manager.companySetup.errorLoad'));
      } finally {
        setLoading(false);
        setHasFetchedOnce(true);
      }
    };
    fetchCompanyDetails();
  }, [user, session, userCompanyId, router, isLoading, hasFetchedOnce, t, mayUseSetup]);

  const handleSaveCompanyDetails = async () => {
    if (!companyName.trim()) {
      setError(t('manager.companySetup.errorNameRequired'));
      return;
    }
    if (!selectedCountry) {
      setError(t('manager.companySetup.errorCountryRequired'));
      return;
    }
    if (!userCompanyId) {
      setError(t('manager.companySetup.errorNoCompany'));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const { error: updateError } = await supabase
        .from('companies')
        .update({ name: companyName.trim(), country: selectedCountry.code })
        .eq('id', userCompanyId);
      if (updateError) throw updateError;

      const { error: userUpdateError } = await supabase.auth.updateUser({
        data: { company_setup_complete: true },
      });
      if (userUpdateError) throw userUpdateError;

      await refreshUser();
      Toast.show({ type: 'success', text1: t('manager.companySetup.savedToast') });
      router.replace('/(manager)/dashboard');
    } catch (err: any) {
      console.error('Unexpected error saving company details:', err?.message);
      setError(t('manager.companySetup.errorSave'));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading || loading || !mayUseSetup) {
    return (
      <View style={styles.fullscreenLoading}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={styles.loadingText}>{t('manager.companySetup.loading')}</Text>
      </View>
    );
  }

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <View style={styles.header}>
          <Logo />
          {/* No side menu here, so offer the way out. */}
          <TouchableOpacity onPress={() => signOut()} style={styles.signOut} accessibilityRole="button">
            <Ionicons name="log-out-outline" size={16} color={theme.colors.bodyText} />
            <Text style={styles.signOutText} fontType="medium">{t('manager.companySetup.signOut')}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <OnboardingLayout step="company">
          <View style={styles.card}>
            <View style={styles.iconCircle}>
              <Ionicons name="business-outline" size={24} color={theme.colors.headingText} />
            </View>
            <Text style={styles.title} fontType="bold">{t('manager.companySetup.title')}</Text>
            <Text style={styles.description}>{t('manager.companySetup.description')}</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Text style={styles.label} fontType="bold">{t('manager.companySetup.companyName')}</Text>
            <TextInput
              style={styles.input}
              radius={INNER_RADIUS}
              placeholder={t('manager.companySetup.companyNamePlaceholder')}
              value={companyName}
              onChangeText={(value) => {
                setCompanyName(value);
                if (error) setError(null);
              }}
              autoCapitalize="words"
              placeholderTextColor={theme.colors.disabledText}
            />

            <Text style={[styles.label, styles.labelSpaced]} fontType="bold">{t('manager.companySetup.country')}</Text>
            <Dropdown
              style={styles.input}
              radius={INNER_RADIUS}
              placeholderStyle={styles.placeholderStyle}
              selectedTextStyle={styles.selectedTextStyle}
              inputSearchStyle={styles.inputSearchStyle}
              iconStyle={styles.iconStyle}
              data={countries}
              // Two countries today (Germany, Sweden): no search box. Add `search` back when the list grows.
              maxHeight={300}
              labelField="name"
              valueField="code"
              placeholder={t('manager.companySetup.countryPlaceholder')}
              searchPlaceholder={t('manager.companySetup.searchPlaceholder')}
              value={selectedCountry?.code}
              onChange={item => {
                setSelectedCountry(item);
                if (error) setError(null);
              }}
              renderLeftIcon={() => (
                selectedCountry ? (
                  <Text style={styles.flag}>
                    <CountryFlag isoCode={selectedCountry.code} size={theme.iconSizes.flag} />
                  </Text>
                ) : null
              )}
              containerStyle={styles.dropdownList}
              itemTextStyle={styles.dropdownItemText}
              selectedTextProps={{ fontType: 'regular' } as any}
              renderItem={(item: { name: string; code: string }, selected?: boolean) => (
                <View style={[styles.countryItem, selected && styles.countryItemSelected]}>
                  <CountryFlag isoCode={item.code} size={theme.iconSizes.flag} />
                  <Text style={styles.countryItemText} numberOfLines={1} fontType={selected ? 'bold' : 'regular'}>{item.name}</Text>
                  {selected ? <Ionicons name="checkmark" size={16} color={theme.colors.headingText} /> : null}
                </View>
              )}
            />

            <Button
              size="lg"
              title={t('manager.companySetup.completeSetup')}
              onPress={handleSaveCompanyDetails}
              loading={saving}
              disabled={saving}
              radius={INNER_RADIUS}
              style={styles.cta}
            />
          </View>
          </OnboardingLayout>
        </ScrollView>

        <Text style={styles.footerText}>{t('manager.companySetup.copyright', { year: new Date().getFullYear() })}</Text>
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing(4),
    paddingVertical: theme.spacing(2.5),
  },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: theme.spacing(1.5),
    paddingVertical: theme.spacing(0.75),
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    backgroundColor: theme.colors.cardBackground,
  },
  signOutText: {
    fontSize: theme.fontSizes.sm,
    color: theme.colors.bodyText,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing(3),
    paddingBottom: theme.spacing(8),
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: CARD_PADDING,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.colors.pageBackground,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing(2),
  },
  title: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
    textAlign: 'center',
  },
  description: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(3),
  },
  errorBox: {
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
    fontSize: theme.fontSizes.sm,
    color: theme.colors.errorText,
    lineHeight: 18,
  },
  // Small section labels, the same as in the dialogs.
  label: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1),
  },
  labelSpaced: {
    marginTop: theme.spacing(2),
  },
  // Inputs: light gray with the light outline.
  input: {
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.pageBackground,
    color: theme.colors.headingText,
  },
  flag: {
    width: theme.iconSizes.flag,
    height: theme.iconSizes.flag,
    marginRight: 10,
  },
  dropdownList: {
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  dropdownItemText: {
    color: theme.colors.headingText,
    fontSize: theme.fontSizes.md,
  },
  // One country per row in the open list: flag, name, a check on the chosen one.
  countryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    paddingVertical: theme.spacing(1.25),
  },
  countryItemSelected: {
    backgroundColor: theme.colors.primaryMuted,
  },
  countryItemText: {
    flex: 1,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
  },
  placeholderStyle: {
    color: theme.colors.disabledText,
  },
  selectedTextStyle: {
    color: theme.colors.headingText,
  },
  iconStyle: {
    width: 20,
    height: 20,
  },
  inputSearchStyle: {
    height: 40,
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    borderRadius: theme.radius.sm,
  },
  cta: {
    width: '100%',
    marginTop: theme.spacing(3),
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
  footerText: {
    textAlign: 'center',
    fontSize: theme.fontSizes.xs,
    color: theme.colors.disabledText,
    paddingBottom: theme.spacing(3),
  },
});
