import React, { useContext, useState } from 'react';
import { StyleSheet, TextInput as RNTextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Button } from '../Button';
import { Text } from '../Themed';
import { theme } from '../../theme';
import { InvitesContext } from '../../context/InvitesContext';
import { normalizeInviteCode } from '../../utils/invites';

// Card: radius.xl with spacing(3) padding, so the field, notices and button get 16.
export const INVITE_CARD_PADDING = theme.spacing(3);
export const INVITE_INNER_RADIUS = theme.nestedRadius(theme.radius.xl, INVITE_CARD_PADDING);

/**
 * The worker's way in on the phone: enter the invite code, look up its invite and open it.
 * Used by the mobile login screen and by /join, so both behave the same.
 */
export function InviteCodeCard() {
  const router = useRouter();
  const { t } = useTranslation();
  const invitesContext = useContext(InvitesContext);
  const [inviteCode, setInviteCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleContinue = async () => {
    const code = normalizeInviteCode(inviteCode);
    if (code.length < 6 || code.length > 8) {
      setError(t('invite.codeError'));
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      const invite = await invitesContext?.getInviteByCode(code);
      if (!invite?.token) {
        setError(t('invite.codeInvalid'));
        return;
      }
      router.push(`/join/${invite.token}`);
    } catch (err) {
      console.error('Invite code lookup failed:', err);
      setError(t('invite.codeCheckFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.iconCircle}>
        <Ionicons name="key-outline" size={24} color={theme.colors.headingText} />
      </View>
      <Text style={styles.title} fontType="bold">{t('invite.accessTitle')}</Text>
      <Text style={styles.subtitle}>{t('invite.accessSubtitle')}</Text>

      <Text style={styles.label} fontType="bold">{t('invite.codeLabel')}</Text>
      {/* Own box so the code can be large and spaced out (the shared input keeps a fixed size). */}
      <View style={[styles.codeBox, error && styles.codeBoxError]}>
        <RNTextInput
          style={styles.codeInput}
          value={inviteCode}
          onChangeText={(value) => {
            setInviteCode(normalizeInviteCode(value));
            if (error) setError(null);
          }}
          placeholder="AB7K92"
          placeholderTextColor={theme.colors.disabledText}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={8}
          returnKeyType="go"
          onSubmitEditing={handleContinue}
          accessibilityLabel={t('invite.codeLabel')}
        />
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={16} color={theme.colors.errorText} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Button
        size="lg"
        title={t('invite.continue')}
        onPress={handleContinue}
        loading={isSubmitting}
        disabled={isSubmitting}
        radius={INVITE_INNER_RADIUS}
        style={styles.button}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: INVITE_CARD_PADDING,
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
  subtitle: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    textAlign: 'center',
    lineHeight: 21,
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(3),
  },
  label: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1),
  },
  // Inputs: light gray with the light outline.
  codeBox: {
    height: 60,
    borderRadius: INVITE_INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.pageBackground,
    justifyContent: 'center',
  },
  codeBoxError: {
    borderColor: theme.colors.danger,
  },
  codeInput: {
    height: '100%',
    paddingHorizontal: theme.spacing(2),
    fontSize: 24,
    fontFamily: theme.font.bold,
    letterSpacing: 6,
    textAlign: 'center',
    color: theme.colors.headingText,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    backgroundColor: theme.colors.errorBackground,
    borderRadius: INVITE_INNER_RADIUS,
    padding: theme.spacing(1.5),
    marginTop: theme.spacing(1.5),
  },
  errorText: {
    flex: 1,
    fontSize: theme.fontSizes.sm,
    color: theme.colors.errorText,
    lineHeight: 18,
  },
  button: {
    marginTop: theme.spacing(2),
  },
});
