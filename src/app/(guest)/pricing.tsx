import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, Platform, useWindowDimensions, TouchableOpacity } from 'react-native';
import { TextInput } from '../../components/Input';
import { Text } from '../../components/Themed';
import { useRouter } from 'expo-router';
import { Button } from '../../components/Button';
import { theme } from '../../theme';
import { useTranslation } from 'react-i18next';
import AnimatedScreen from '../../components/AnimatedScreen';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { Ionicons } from '@expo/vector-icons';
import { useSession } from '../../context/AuthContext';

const BASE_MONTHLY_FEE = 10;
const PRICE_PER_WORKER = 6;
const MAX_WORKERS = 500; // same limit as the plan and manage-subscription pages

// Same card as the plan page: radius.xl with spacing(3) padding, so controls inside get 16.
const CARD_PADDING = theme.spacing(3);
const INNER_RADIUS = theme.nestedRadius(theme.radius.xl, CARD_PADDING);

const FAQ_ITEMS: { q: string; a: string; withPrices?: boolean }[] = [
  { q: 'pricing.faq1Q', a: 'pricing.faq1A', withPrices: true },
  { q: 'pricing.faq2Q', a: 'pricing.faq2A' },
  { q: 'pricing.faq3Q', a: 'pricing.faq3A' },
  { q: 'pricing.faq4Q', a: 'pricing.faq4A' },
  { q: 'pricing.faq5Q', a: 'pricing.faq5A' },
  { q: 'pricing.faq6Q', a: 'pricing.faq6A' },
];

/** One question; the answer opens below a divider. */
const FAQItem: React.FC<{ question: string; answer: string }> = ({ question, answer }) => {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.faqItem}>
      <TouchableOpacity
        onPress={() => setOpen(v => !v)}
        style={styles.faqQuestionButton}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.faqQuestionText} fontType="medium">{question}</Text>
        <Ionicons name={open ? 'remove' : 'add'} size={18} color={theme.colors.bodyText} />
      </TouchableOpacity>
      {open ? (
        <View style={styles.faqAnswerContainer}>
          <Text style={styles.faqAnswerText}>{answer}</Text>
        </View>
      ) : null}
    </View>
  );
};

export default function PricingPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const [numWorkers, setNumWorkers] = useState('1');
  const { width } = useWindowDimensions();
  const lg = width >= 900;
  const { user, userRole } = useSession()!;
  const isLoggedIn = !!user;

  const workerCount = parseInt(numWorkers || '0');
  const estimatedCost = BASE_MONTHLY_FEE + workerCount * PRICE_PER_WORKER;

  const handleDecrementWorkers = () => {
    setNumWorkers(prev => Math.max(1, parseInt(prev || '1') - 1).toString());
  };
  const handleIncrementWorkers = () => {
    setNumWorkers(prev => Math.min(MAX_WORKERS, parseInt(prev || '0') + 1).toString());
  };

  const handleCTA = () => {
    if (isLoggedIn) {
      router.push(userRole === 'worker' ? '/(worker)/home' : '/(manager)/dashboard');
    } else {
      router.push('/auth/signup');
    }
  };

  const ctaTitle = isLoggedIn
    ? (t(userRole === 'worker' ? 'guestHeader.goToHome' : 'guestHeader.goToDashboard') as string)
    : (t('pricing.getStarted') as string);

  return (
    <AnimatedScreen>
      <View style={styles.container}>
        <GuestHeader variant="landing" />

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={[styles.section, { paddingHorizontal: lg ? theme.spacing(5) : theme.spacing(3) }]}>
            <View style={styles.sectionHead}>
              <Text style={[styles.title, { fontSize: lg ? 44 : 30, lineHeight: lg ? 52 : 38 }]} fontType="bold">
                {t('pricing.simpleTransparentPricingTitle')}
              </Text>
              <Text style={styles.description}>{t('pricing.simpleTransparentPricingDescription')}</Text>
            </View>

            <View style={styles.pricingCard}>
              <Text style={styles.pricingCardTitle} fontType="bold">{t('pricing.singlePlanTitle')}</Text>

              <View style={styles.feeContainer}>
                <Text style={styles.pricingCardBaseFee} fontType="bold">{BASE_MONTHLY_FEE} {t('common.currency')}</Text>
                <Text style={styles.perMonth}>/ {t('common.month')}</Text>
              </View>
              <Text style={styles.pricingCardPerWorker}>
                + {PRICE_PER_WORKER} {t('common.currency')} / {t('pricing.workerPerMonth')}
              </Text>

              <View style={styles.divider} />

              <Text style={styles.calculatorLabel} fontType="bold">{t('pricing.howManyWorkers')}</Text>
              <View style={styles.workerInputGroup}>
                <TouchableOpacity
                  onPress={handleDecrementWorkers}
                  disabled={workerCount <= 1}
                  style={[styles.workerButton, workerCount <= 1 && styles.workerButtonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="-"
                >
                  <Ionicons name="remove" size={20} color={theme.colors.headingText} />
                </TouchableOpacity>
                <View style={styles.calculatorBox}>
                  <TextInput
                    style={styles.calculatorInput}
                    keyboardType="number-pad"
                    value={numWorkers}
                    onChangeText={(text) => {
                      const digits = text.replace(/[^0-9]/g, '');
                      setNumWorkers(digits === '' ? '' : Math.min(MAX_WORKERS, parseInt(digits)).toString());
                    }}
                    onBlur={() => { if (!numWorkers || workerCount < 1) setNumWorkers('1'); }}
                    maxLength={3}
                    selectTextOnFocus
                    accessibilityLabel={t('pricing.howManyWorkers')}
                  />
                </View>
                <TouchableOpacity
                  onPress={handleIncrementWorkers}
                  disabled={workerCount >= MAX_WORKERS}
                  style={[styles.workerButton, workerCount >= MAX_WORKERS && styles.workerButtonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="+"
                >
                  <Ionicons name="add" size={20} color={theme.colors.headingText} />
                </TouchableOpacity>
              </View>

              <View style={styles.costDivider} />
              <View style={styles.costBreakdown}>
                <Text style={styles.estimatedCostLabel}>{t('pricing.estimatedMonthlyCost')}</Text>
                <View style={styles.costValueColumn}>
                  <Text style={styles.estimatedCostValue} fontType="bold">{estimatedCost} {t('common.currency')}</Text>
                  <Text style={styles.vatShort}>{t('subscriptionSetup.exclVat')}</Text>
                </View>
              </View>
              <Text style={styles.vatNote}>{t('subscriptionSetup.vatNote')}</Text>

              <Button size="lg" title={ctaTitle} onPress={handleCTA} radius={INNER_RADIUS} style={styles.ctaButton} />
            </View>

            <View style={styles.faqSection}>
              <Text style={[styles.faqHeading, { fontSize: lg ? 30 : 24 }]} fontType="bold">
                {t('pricing.faqHeading')}
              </Text>
              <View style={styles.faqList}>
                {FAQ_ITEMS.map(item => (
                  <FAQItem
                    key={item.q}
                    question={String(t(item.q))}
                    answer={String(item.withPrices
                      ? t(item.a, { baseFee: BASE_MONTHLY_FEE, perWorkerFee: PRICE_PER_WORKER, exampleTotal: BASE_MONTHLY_FEE + 10 * PRICE_PER_WORKER })
                      : t(item.a))}
                  />
                ))}
              </View>
            </View>
          </View>
          <GuestFooter />
        </ScrollView>
      </View>
    </AnimatedScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  scrollContent: {
    flexGrow: 1,
  },
  // Same width and spacing as the landing page sections.
  section: {
    width: '100%',
    maxWidth: 1160,
    alignSelf: 'center',
    alignItems: 'center',
    paddingTop: theme.spacing(8),
    paddingBottom: theme.spacing(10),
  },
  sectionHead: {
    alignItems: 'center',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(5),
  },
  title: {
    color: theme.colors.headingText,
    textAlign: 'center',
  },
  description: {
    fontSize: 16,
    lineHeight: 26,
    color: theme.colors.bodyText,
    textAlign: 'center',
    maxWidth: 560,
  },
  // White card with the light outline, the same as the plan page.
  pricingCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.xl,
    padding: CARD_PADDING,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    alignItems: 'center',
  },
  pricingCardTitle: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
  feeContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  pricingCardBaseFee: {
    fontSize: 44,
    color: theme.colors.headingText,
  },
  perMonth: {
    fontSize: theme.fontSizes.lg,
    color: theme.colors.bodyText,
    marginLeft: 4,
  },
  pricingCardPerWorker: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.bodyText,
    marginTop: theme.spacing(0.5),
  },
  divider: {
    width: '100%',
    height: 1,
    backgroundColor: theme.colors.divider,
    marginVertical: theme.spacing(3),
  },
  calculatorLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: theme.spacing(1.5),
  },
  workerInputGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2.5),
  },
  workerButton: {
    width: 44,
    height: 44,
    borderRadius: INNER_RADIUS,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    justifyContent: 'center',
    alignItems: 'center',
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  workerButtonDisabled: {
    opacity: 0.4,
  },
  calculatorBox: {
    minWidth: 64,
    alignItems: 'center',
  },
  // Borderless, so the Input component keeps the size and font set here.
  calculatorInput: {
    width: 72,
    height: 44,
    fontSize: 28,
    fontFamily: theme.font.bold,
    color: theme.colors.headingText,
    textAlign: 'center',
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  costDivider: {
    width: '100%',
    height: 1,
    backgroundColor: theme.colors.divider,
    marginBottom: theme.spacing(2.5),
  },
  costBreakdown: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing(2),
    marginBottom: theme.spacing(3),
  },
  estimatedCostLabel: {
    fontSize: theme.fontSizes.md,
    color: theme.colors.headingText,
    flexShrink: 1,
  },
  estimatedCostValue: {
    fontSize: theme.fontSizes.xl,
    color: theme.colors.headingText,
  },
  costValueColumn: {
    alignItems: 'flex-end',
  },
  vatShort: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    marginTop: 2,
  },
  vatNote: {
    width: '100%',
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    lineHeight: 17,
    marginTop: -theme.spacing(1.5),
    marginBottom: theme.spacing(3),
  },
  ctaButton: {
    width: '100%',
  },
  faqSection: {
    width: '100%',
    maxWidth: 720,
    alignItems: 'center',
    marginTop: theme.spacing(10),
  },
  faqHeading: {
    color: theme.colors.headingText,
    textAlign: 'center',
    marginBottom: theme.spacing(4),
  },
  faqList: {
    width: '100%',
    gap: theme.spacing(1),
  },
  // Standard card: radius.lg with spacing(2) padding.
  faqItem: {
    width: '100%',
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
  },
  faqQuestionButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: theme.spacing(2),
    paddingVertical: theme.spacing(2),
    paddingHorizontal: theme.spacing(2.5),
  },
  faqQuestionText: {
    flex: 1,
    fontSize: theme.fontSizes.lg - 1,
    color: theme.colors.headingText,
  },
  faqAnswerContainer: {
    paddingHorizontal: theme.spacing(2.5),
    paddingBottom: theme.spacing(2.5),
  },
  faqAnswerText: {
    fontSize: theme.fontSizes.md,
    lineHeight: 22,
    color: theme.colors.bodyText,
  },
});
