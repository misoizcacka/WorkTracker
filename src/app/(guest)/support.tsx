import React from 'react';
import { Linking, StyleSheet, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { InlineLink, LegalPage, Li, P, Section, Sub } from '../../components/legal/LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';
const PHONE = '+49 176 41700099';

/**
 * Public help and contact page. It is the "Support URL" for the App Store and the contact page for
 * Google Play, and it explains how to ask for data access or deletion. All text comes from the
 * language files (support.*), so it follows the language the visitor chose.
 */
export default function Support() {
  const { t } = useTranslation();
  const questions = [1, 2, 3, 4, 5, 6];

  return (
    <LegalPage title={t('support.title')} subtitle={t('support.intro')} backLabel={t('support.back')}>
      <Section title={t('support.contactTitle')}>
        <P>{t('support.contactIntro')}</P>
        <TouchableOpacity onPress={() => Linking.openURL(`mailto:${CONTACT_EMAIL}`)}>
          <Text style={styles.link} fontType="medium">{t('support.email')}: {CONTACT_EMAIL}</Text>
        </TouchableOpacity>
        <Text style={styles.line} fontType="regular">{t('support.phone')}: {PHONE}</Text>
        <Text style={styles.line} fontType="regular">
          {t('support.address')}: Koordinate, Milos Bugaric, Scharnweberstrasse 23, 12459 Berlin, {t('support.country')}
        </Text>
      </Section>

      <Section title={t('support.helpTitle')}>
        {questions.map((n) => (
          <React.Fragment key={n}>
            <Sub>{t(`support.q${n}`)}</Sub>
            <P>{t(`support.a${n}`)}</P>
          </React.Fragment>
        ))}
      </Section>

      <Section title={t('support.dataTitle')}>
        <Li>{t('support.dataWorkers')}</Li>
        <Li>{t('support.dataOwners')}</Li>
        <P>{t('support.dataMore')}</P>
      </Section>

      <Section title={t('support.legalTitle')}>
        <Li><InlineLink href="/(guest)/privacy">{t('guestFooter.privacy')}</InlineLink></Li>
        <Li><InlineLink href="/(guest)/terms">{t('guestFooter.terms')}</InlineLink></Li>
        <Li><InlineLink href="/(guest)/legal-notice">{t('guestFooter.legalNotice')}</InlineLink></Li>
      </Section>
    </LegalPage>
  );
}

const styles = StyleSheet.create({
  link: { fontSize: 16, color: theme.colors.primary, textDecorationLine: 'underline', marginBottom: theme.spacing(1) },
  line: { fontSize: 15, color: theme.colors.bodyText, lineHeight: 24, marginBottom: theme.spacing(0.5) },
});
