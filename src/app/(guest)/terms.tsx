import React from 'react';
import { ScrollView, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { Link } from 'expo-router';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { useTranslation } from 'react-i18next';
import TermsDe from '../../components/legal/TermsDe';

const LAST_UPDATED = '28 December 2026 (v2)';
const CONTACT_EMAIL = 'info@koordinate.app';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} fontType="bold">{title}</Text>
      {children}
    </View>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <Text style={styles.paragraph} fontType="regular">{children}</Text>;
}

function Li({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.listItem}>
      <Text style={styles.bullet} fontType="regular">•</Text>
      <Text style={styles.listText} fontType="regular">{children}</Text>
    </View>
  );
}

function NumLi({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <View style={styles.listItem}>
      <Text style={styles.bullet} fontType="regular">{n}</Text>
      <Text style={styles.listText} fontType="regular">{children}</Text>
    </View>
  );
}

export default function TermsOfService() {
  const { i18n } = useTranslation();
  if (i18n.language?.startsWith('de')) return <TermsDe />;
  return (
    <View style={styles.container}>
      <GuestHeader variant="content" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
        <Text style={styles.pageTitle} fontType="bold">Terms of Service</Text>
        <Text style={styles.lastUpdated} fontType="regular">Last updated: {LAST_UPDATED}</Text>

        <P>
          Please read these Terms of Service ("Terms") carefully before using Koordinate ("the Service") at koordinate.app. By creating an account or using the Service, you agree to be bound by these Terms. If you do not agree, do not use the Service.
        </P>

        <Section title="1. Who We Are">
          <P>
            Koordinate is a workforce management platform that enables companies ("Customers") to manage employee work hours, assignments, and location tracking. The Service is operated by Milos Bugaric (Einzelunternehmer), trading as Koordinate, Scharnweberstrasse 23, 12459 Berlin, Germany. Contact: {CONTACT_EMAIL}
          </P>
        </Section>

        <Section title="2. Eligibility">
          <P>The Service is offered only to businesses (entrepreneurs within the meaning of § 14 of the German Civil Code, BGB), such as companies and self-employed persons acting in their trade or profession. It is not offered to consumers.</P>
          <P>You must be at least 18 years old and have the legal authority to enter into these Terms on behalf of your business. By registering, you confirm both.</P>
        </Section>

        <Section title="3. Your Account">
          <Li>You are responsible for maintaining the confidentiality of your login credentials.</Li>
          <Li>You must provide accurate and complete information when registering.</Li>
          <Li>You are responsible for all activity that occurs under your account.</Li>
          <Li>Notify us immediately at {CONTACT_EMAIL} if you suspect unauthorised access.</Li>
        </Section>

        <Section title="4. Acceptable Use">
          <P>You agree not to:</P>
          <Li>Use the Service for any unlawful purpose or in violation of applicable law.</Li>
          <Li>Track employees without their knowledge or without a lawful basis under applicable employment and data protection law.</Li>
          <Li>Attempt to reverse-engineer, hack, or disrupt the Service.</Li>
          <Li>Resell or sublicense access to the Service without our written consent.</Li>
        </Section>

        <Section title="5. Employee Data and GDPR">
          <P>
            If you use Koordinate to process personal data of employees located in the European Economic Area (EEA), you act as the data controller and we act as the data processor under the General Data Protection Regulation (GDPR) and, where applicable, the German Federal Data Protection Act (BDSG).
          </P>
          <P>
            You are responsible for ensuring you have a lawful basis to collect and process employee data, including location data, and that employees have been properly informed in accordance with GDPR Articles 13 and 14. In Germany, this may additionally require a works agreement (Betriebsvereinbarung) under §87 BetrVG if a works council exists.
          </P>
          <P>
            Our processing of personal data on your behalf is governed by our Data Processing Agreement (DPA), available at{' '}
            <Link href="/(guest)/dpa" asChild>
              <Text style={styles.inlineLink} fontType="regular">koordinate.app/dpa</Text>
            </Link>
            , which forms part of these Terms and is deemed accepted when you create an account.
          </P>
        </Section>

        <Section title="6. Location Tracking">
          <P>
            Koordinate collects background GPS location data from workers who have the mobile app installed and are checked in to a work session. By deploying the Koordinate app to your workers, you confirm that:
          </P>
          <Li>Workers have been informed that their location is tracked during work sessions, in accordance with GDPR Art. 13.</Li>
          <Li>You have assessed the necessity and proportionality of each location feature, considered less intrusive alternatives and documented a lawful basis for each purpose. A duty to record working hours alone does not justify GPS monitoring.</Li>
          <Li>You have completed any consultation or negotiation with employee representatives that national law requires before introducing location monitoring. In Germany this may be a works agreement under §87 BetrVG; in Sweden, negotiation with the trade union under §§11–14 of the Co-Determination Act (MBL, 1976:580). This applies in particular to the live map and location replay features.</Li>
          <Li>Location data is used solely for workforce management purposes.</Li>
          <Li>You will provide workers with a copy of or reference to Koordinate's Privacy Policy upon request.</Li>
          
          <Text style={styles.subheading} fontType="bold">Automatic Check-In and Check-Out (Optional)</Text>
          <P>
            Koordinate offers an optional automatic check-in feature that starts a work session when a worker's device enters a geofence (location boundary) of a work site assigned to them for the day, without requiring the worker to open the app. On arrival the device takes one position reading to confirm it. Automatic check-out, also optional, ends the session about 5 minutes after the worker leaves the last site of the day. Each worker switches these features on in the app. If you deploy these features to workers, you confirm that:
          </P>
          <Li>Workers have been separately informed about automatic check-in and check-out before they are used.</Li>
          <Li>You have your own lawful basis for this processing. The worker's opt-in in the app is an additional safeguard and should not be your only legal basis, because consent in an employment relationship is often not freely given.</Li>
          <Li>Workers can switch these features off in the app at any time, can always check in and out manually instead, and will suffer no disadvantage for not using them.</Li>
          <Li>The use of these features complies with applicable employment law, data protection law, and any works agreements.</Li>
        </Section>

        <Section title="7. Subscription and Payment">
          <Li>Access to the Service requires a paid subscription, billed monthly via Stripe.</Li>
          <Li>The monthly price includes a base fee and a charge for each worker seat in your subscription, as shown at koordinate.app/pricing.</Li>
          <Li>Additional seats are available immediately and billed proportionally for the rest of the billing period. Seat reductions take effect at the next renewal.</Li>
          <Li>The offer specifies the amount, duration and scope of any discount, including whether it covers additional seats. When the discount ends, regular subscription prices apply automatically unless you cancel before renewal.</Li>
          <Li>Subscriptions renew automatically unless cancelled before the renewal date.</Li>
          <Li>We reserve the right to change pricing with 30 days' notice.</Li>
          <Li>No refunds are issued for partial months.</Li>
        </Section>

        <Section title="8. Data Retention and Deletion">
          <P>
            Raw GPS location data is automatically deleted after 90 days. Work session records (hours worked) are kept for 6 years after the end of the year in which they were recorded and are then made anonymous or deleted. If your legal obligations require a different period, tell us in writing at {CONTACT_EMAIL}.
          </P>
          <P>
            When your subscription ends, we delete your company data 90 days later, unless you request earlier deletion or an extension for data export. You can export your data from the app during this period, or ask us in writing for earlier deletion. Deleted data may remain in encrypted backups of our hosting provider for up to 90 days. Koordinate is not an archive: you are responsible for exporting and keeping any records the law requires you to keep, such as working-time and payroll records.
          </P>
        </Section>

        <Section title="9. Intellectual Property">
          <P>
            All rights in the Service, including software, design, and content, are owned by or licensed to Koordinate. These Terms do not grant you any rights to our intellectual property beyond the limited right to use the Service as described herein.
          </P>
        </Section>

        <Section title="10. Warranty">
          <P>
            We aim for high availability of the Service, but we cannot guarantee that it will be uninterrupted, error-free, or free of harmful components. Statutory warranty rights remain unaffected where they cannot be validly limited.
          </P>
          <P>
            Koordinate records working time, absences and the hours you enter. It does not calculate wages, sick pay, holiday pay, deductions or taxes, and it does not check whether your working-time or absence rules comply with the law. You remain responsible as the employer for payroll and for complying with the labour, working-time and collective agreement rules that apply to you, in Germany for example the Working Hours Act (ArbZG), the Continued Remuneration Act (EFZG) and the Federal Leave Act (BUrlG), and in Sweden for example the Working Hours Act (1982:673), the Sick Pay Act (1991:1047) and the Annual Leave Act (1977:480).
          </P>
        </Section>

        <Section title="11. Limitation of Liability">
          <NumLi n="11.1">We are liable without limitation for intent and gross negligence, for injury to life, body or health, under the Product Liability Act, under any guarantee we have expressly given, and in all other cases where liability cannot be limited by law.</NumLi>
          <NumLi n="11.2">In cases of slight negligence, we are liable only for breach of an essential contractual obligation. An essential contractual obligation is one whose fulfilment makes proper performance of the contract possible in the first place and on whose fulfilment you may regularly rely, such as providing the Service and protecting your data. In these cases our liability is limited to the damage that is foreseeable and typical for this type of contract.</NumLi>
          <NumLi n="11.3">In the cases under 11.2, our total liability for all claims arising in one contract year is limited to the greater of (a) the fees you paid us in the 12 months before the event giving rise to the claim, or (b) EUR 25,000.</NumLi>
          <NumLi n="11.4">Apart from the cases above, we are not liable for slight negligence.</NumLi>
          <NumLi n="11.5">These limitations also apply to the personal liability of our representatives, employees and agents.</NumLi>
        </Section>

        <Section title="12. Transfer of the Agreement">
          <P>
            We may transfer these Terms, including the DPA, together with all rights and obligations under them, to a successor entity that continues to operate the Service (for example a company we form or that takes over the Koordinate business). We will notify you in writing at least 30 days before the transfer. The successor must provide at least the same level of data protection. If you object to the transfer, you may terminate your subscription with effect from the transfer date, and we will refund any fees you paid in advance for the period after that date. You may not transfer these Terms without our written consent.
          </P>
        </Section>

        <Section title="13. Termination">
          <P>
            We may suspend or terminate your access to the Service at any time if you breach these Terms. You may cancel your subscription at any time through the account settings.
          </P>
        </Section>

        <Section title="14. Governing Law and Jurisdiction">
          <P>
            These Terms are governed by the laws of the Federal Republic of Germany. The place of jurisdiction for all disputes arising from or in connection with these Terms is Berlin, Germany, to the extent permitted by law. EU consumer protection regulations remain unaffected.
          </P>
        </Section>

        <Section title="15. Changes to These Terms">
          <P>
            We may update these Terms from time to time. We will notify you of material changes by email or via an in-app notice at least 14 days before the changes take effect. Continued use of the Service after that date constitutes acceptance of the updated Terms.
          </P>
        </Section>

        <Section title="16. Language">
          <P>
            These Terms are available in English and German. If the versions differ, the German version prevails.
          </P>
        </Section>

        <Section title="17. Contact">
          <P>
            For questions about these Terms, contact us at:{'\n'}{CONTACT_EMAIL}{'\n'}koordinate.app
          </P>
        </Section>

        <View style={styles.footer}>
          <Link href="/(guest)" asChild>
            <TouchableOpacity>
              <Text style={styles.footerLink} fontType="regular">← Back to home</Text>
            </TouchableOpacity>
          </Link>
        </View>
        </View>
        <GuestFooter />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.pageBackground,
  },
  content: {
    width: '100%',
  },
  inner: {
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
    padding: theme.spacing(6),
    paddingBottom: theme.spacing(12),
  },
  pageTitle: {
    fontSize: 36,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
  },
  lastUpdated: {
    fontSize: 13,
    color: theme.colors.disabledText,
    marginBottom: theme.spacing(5),
  },
  section: {
    marginTop: theme.spacing(5),
  },
  sectionTitle: {
    fontSize: 18,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(2),
  },
  subheading: {
    fontSize: 14,
    color: theme.colors.headingText,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  paragraph: {
    fontSize: 15,
    color: theme.colors.bodyText,
    lineHeight: 24,
    marginBottom: theme.spacing(2),
  },
  listItem: {
    flexDirection: 'row',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    paddingLeft: theme.spacing(1),
  },
  bullet: {
    fontSize: 15,
    color: theme.colors.bodyText,
    lineHeight: 24,
  },
  listText: {
    flex: 1,
    fontSize: 15,
    color: theme.colors.bodyText,
    lineHeight: 24,
  },
  inlineLink: {
    fontSize: 15,
    color: theme.colors.primary,
    lineHeight: 24,
  },
  footer: {
    marginTop: theme.spacing(10),
    alignItems: 'center',
    gap: theme.spacing(2),
  },
  footerLink: {
    fontSize: 14,
    color: theme.colors.primary,
  },
});
