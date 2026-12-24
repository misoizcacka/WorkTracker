import React from 'react';
import { ScrollView, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { Link } from 'expo-router';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { useTranslation } from 'react-i18next';
import PrivacyDe from '../../components/legal/PrivacyDe';

const LAST_UPDATED = '24 December 2026';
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

export default function PrivacyPolicy() {
  const { i18n } = useTranslation();
  if (i18n.language?.startsWith('de')) return <PrivacyDe />;
  return (
    <View style={styles.container}>
      <GuestHeader variant="content" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
        <Text style={styles.pageTitle} fontType="bold">Privacy Policy</Text>
        <Text style={styles.lastUpdated} fontType="regular">Last updated: {LAST_UPDATED}</Text>

        <P>
          This Privacy Policy explains how Koordinate ("we", "us", "our") collects, uses, and protects personal data when you use our workforce management platform ("the Service") at koordinate.app. We are committed to protecting your privacy and complying with the General Data Protection Regulation (GDPR) and the German Federal Data Protection Act (BDSG).
        </P>

        <Section title="1. Data Controller">
          <P>
            Koordinate (operated by Milos Bugaric, Einzelunternehmer) is the data controller for personal data of company owners and managers who register for the Service.{'\n\n'}
            For personal data of workers processed on behalf of a company using Koordinate, the company is the data controller and Koordinate acts as a data processor under a Data Processing Agreement (DPA). Our DPA is available at koordinate.app/dpa.
          </P>
          <P>Contact: {CONTACT_EMAIL}</P>
        </Section>

        <Section title="2. What Data We Collect">
          <P>We collect the following categories of personal data:</P>

          <Text style={styles.subheading} fontType="bold">Account data (owners and managers)</Text>
          <Li>Full name</Li>
          <Li>Email address</Li>
          <Li>Password (hashed, never stored in plain text)</Li>
          <Li>Company name and country</Li>
          <Li>Stripe customer and subscription identifiers</Li>

          <Text style={styles.subheading} fontType="bold">Employee data (workers and managers)</Text>
          <Li>Full name</Li>
          <Li>Email address</Li>
          <Li>Phone number (optional)</Li>
          <Li>Employee number (auto-assigned for payroll identification)</Li>
          <Li>Role and employment status within the company</Li>
          <Li>Profile avatar (optional)</Li>
          <Li>Hourly rates and effective dates</Li>

          <Text style={styles.subheading} fontType="bold">Work and location data (workers)</Text>
          <Li>Work session start and end times</Li>
          <Li>Project and location assignments</Li>
          <Li>Correction records (manual time adjustments)</Li>
          <Li>Check-in method (manual button press vs. automatic geofence entry)</Li>
          <Li>GPS location events collected in the background during active work sessions</Li>
          <Li>Location quality data (accuracy, source, confidence level, trust score, satellite count, payroll verification flags)</Li>
          <Li>Device identifiers and authentication tokens (HMAC-signed, used for secure check-in authentication)</Li>
          <Li>Device last-seen timestamps</Li>
          
          <Text style={styles.subheading} fontType="bold">Time-off and leave data (workers)</Text>
          <Li>Time-off records (sick leave, vacation, parental leave, unpaid leave)</Li>
          <Li>Hours, reason, notes, and approval status</Li>
          <Li>Reviewer identity</Li>
          
          <Text style={styles.subheading} fontType="bold">Communication data</Text>
          <Li>Project discussion messages (text and images)</Li>
          <Li>Sender identity, timestamp, project association</Li>
          
          <Text style={styles.subheading} fontType="bold">Photos and images</Text>
          <Li>Project photos uploaded by managers</Li>
          <Li>Message attachments (images shared in project discussions)</Li>
          <Li>Employee avatar images</Li>
          
          <Text style={styles.subheading} fontType="bold">Consent and tracking data</Text>
          <Li>Auto-check-in consent records and timestamps</Li>
          <Li>Worker tracking notice acknowledgements</Li>
          <Li>Terms and privacy policy acceptance records</Li>
          <Li>IP addresses (collected at signup, consent logging, and login)</Li>
          <Li>User agent strings (browser/app identification)</Li>
        </Section>

        <Section title="3. Why We Collect It and Our Legal Basis">
          <P>
            <Text fontType="bold">Performance of a contract (GDPR Art. 6(1)(b)):{'\n'}</Text>
            Account data is processed to provide the Service you signed up for.
          </P>
          <P>
            <Text fontType="bold">Legitimate interests (GDPR Art. 6(1)(f)):{'\n'}</Text>
            Work session and location data is processed on behalf of the employing company for workforce management, payroll preparation, and project costing. The company is responsible for ensuring it has a lawful basis under applicable employment law (in Germany: §26 BDSG or a works agreement under §87 BetrVG) to conduct location monitoring of its workers, and for completing any consultation with employee representatives that national law requires (in Sweden: negotiation with the trade union under §§11–14 of the Co-Determination Act, MBL).
          </P>
          <P>
            <Text fontType="bold">Legal obligation (GDPR Art. 6(1)(c)):{'\n'}</Text>
            Work hour records are retained to comply with working-time and payroll record-keeping obligations under German law (§ 16 ArbZG, § 17 MiLoG, § 41 EStG).
          </P>
        </Section>

        <Section title="4. Background Location Tracking">
          <P>
            The Koordinate mobile app collects GPS location data in the background when a worker is checked in to a work session. This means location data may be collected even when the app is not actively open on screen.
          </P>
          <P>
            Location tracking only occurs during active work sessions. Workers are informed of this tracking through the app before the device location permission is requested. Location data is visible to the worker's employer (managers and owners of their company) and is used solely for workforce management purposes.
          </P>
          
          <Text style={styles.subheading} fontType="bold">Automatic Check-In (Optional Feature)</Text>
          <P>
            Workers can enable an optional "automatic check-in" feature. When enabled, the app will automatically start a work session when the worker's device enters the geofence (location boundary) of an assigned work site, even if the app is not actively open. This uses the device's native geofence monitoring capability.
          </P>
          <P>
            Each worker decides whether to turn automatic check-in on. It can be switched off at any time in the app settings, and the worker can always check in manually instead without any disadvantage. The worker's choice is recorded with a timestamp. The legal basis for the processing is set by the employer (see Section 3); the worker's opt-in is an additional safeguard.
          </P>
          <P>
            The same background location tracking rules apply: location is collected only during the work session (from automatic or manual check-in until check-out), and GPS location events are deleted after 90 days.
          </P>
          
          <P>
            Employers deploying Koordinate to their workers are responsible for fulfilling their information obligations under GDPR Art. 13 towards their employees, including disclosure of the location monitoring. A model worker notice is available in our DPA at koordinate.app/dpa.
          </P>
          <P>Raw GPS location data is automatically deleted after 90 days.</P>
        </Section>

        <Section title="5. How Long We Keep Your Data">
          <Li>GPS location events: deleted automatically after 90 days</Li>
          <Li>Work session records (hours worked, including hours per project): kept for 6 years after the end of the year in which they were recorded, to support working-time and payroll record-keeping. After that they are made anonymous: the link to the worker's name and pay rate is removed</Li>
          <Li>Employee personal data: deleted together with the company data (see below), or earlier on a valid erasure request, unless a legal retention duty applies</Li>
          <Li>Expired invitations: deleted 30 days after expiry</Li>
          <Li>Company data (employees, projects, work records, photos, messages and all other data of a company): deleted 90 days after the subscription ends. Owners can ask for earlier deletion at {CONTACT_EMAIL}. Customers should export the records they must keep before then</Li>
          <Li>Backups: deleted data can remain in encrypted backups of our hosting provider (Supabase) for up to 90 days after deletion. These backups are encrypted and inaccessible except for disaster recovery</Li>
        </Section>

        <Section title="6. Who We Share Data With">
          <P>We use the following third-party service providers (sub-processors) to operate the Service:</P>
          <Li>Supabase (database, authentication and file storage) — data stored in the EU (Ireland)</Li>
          <Li>Stripe (payment processing) — governed by Stripe's own GDPR commitments</Li>
          <Li>Vercel (web hosting) — processes request data such as IP addresses when you use the web app</Li>
          <Li>Resend (sending account signup confirmation emails) — receives the recipient's email address; processing takes place mainly in the USA</Li>
          <Li>Geoapify (address search when managers create projects and locations) — receives the address that is typed in and the IP address of the request; EU-hosted</Li>
          <Li>Map display - on the web, map images are loaded from the OpenFreeMap tile service (tiles.openfreemap.org, operated by Hyperknot Software Kft., Hungary). It uses no cookies and does not store IP addresses in its access logs. A Google Maps preview is also embedded on some manager pages. In the Android app maps are provided by Google Maps, and in the iOS app by Apple Maps. These providers receive technical data such as the IP address and the map area being displayed. Worker location events are not sent to them.</Li>
          <P>We do not sell personal data to third parties. The full list of sub-processors is included in our DPA at koordinate.app/dpa.</P>
        </Section>

        <Section title="7. Your Rights Under GDPR">
          <P>If you are located in the EEA, you have the following rights:</P>
          <Li>Right of access (Art. 15) — request a copy of your personal data</Li>
          <Li>Right to rectification (Art. 16) — correct inaccurate data</Li>
          <Li>Right to erasure (Art. 17) — request deletion of your data ("right to be forgotten")</Li>
          <Li>Right to data portability (Art. 20) — receive your data in a machine-readable format</Li>
          <Li>Right to object (Art. 21) — object to processing based on legitimate interests</Li>
          <Li>Right to restriction (Art. 18) — request that we limit how we use your data</Li>
          <P>
            To exercise any of these rights, contact us at {CONTACT_EMAIL}. We will respond within 30 days.
          </P>
          <P>
            You also have the right to lodge a complaint with your national supervisory authority (Art. 77 GDPR):{'\n'}
            • Germany: Bundesbeauftragte für den Datenschutz (BfDI) — https://www.bfdi.bund.de{'\n'}
            • Berlin state authority: Berliner Beauftragte für Datenschutz und Informationsfreiheit — https://www.datenschutz-berlin.de{'\n'}
            • Sweden: Integritetsskyddsmyndigheten (IMY) — https://www.imy.se, imy@imy.se{'\n'}
            You can complain to the authority in the EU country where you live or work, or where the suspected infringement took place.
          </P>
        </Section>

        <Section title="8. Cookies and Web Tracking">
          <P>
            The Koordinate web app uses only technically necessary cookies required for authentication and session management. We do not use advertising or analytics cookies. No cookie consent banner is required for strictly necessary cookies under the ePrivacy Directive and §25 TDDDG (formerly TTDSG).
          </P>
        </Section>

        <Section title="9. Data Security">
          <P>
            We implement appropriate technical and organisational measures (TOMs) to protect personal data, including encrypted data transmission (TLS 1.2+), row-level security (RLS) on all database tables, hashed passwords (bcrypt via Supabase Auth), and device-based authentication tokens for worker check-ins.
          </P>
        </Section>

        <Section title="10. International Transfers">
          <P>
            Our database and file storage are located in the European Union (Ireland). Some of the providers listed in section 6 are based outside the EEA or may process technical data such as IP addresses there. Where this happens, the transfer is covered by the provider's data processing agreement with the EU Standard Contractual Clauses and/or the provider's certification under the EU-US Data Privacy Framework. Worker location data is stored only in the EU database.
          </P>
        </Section>

        <Section title="11. Data Processing Agreement">
          <P>
            Companies using Koordinate to process their employees' personal data act as data controllers. Koordinate acts as a data processor under GDPR Art. 28. Our standard Data Processing Agreement, which is incorporated into the Terms of Service, is available at{' '}
            <Link href="/(guest)/dpa" asChild>
              <Text style={styles.inlineLink} fontType="regular">koordinate.app/dpa</Text>
            </Link>
            .
          </P>
        </Section>

        <Section title="12. Changes to This Policy">
          <P>
            We may update this Privacy Policy from time to time. We will notify you of material changes by email or via an in-app notice at least 14 days before the changes take effect.
          </P>
        </Section>

        <Section title="13. Contact">
          <P>
            For any privacy-related questions or to exercise your rights:{'\n'}{CONTACT_EMAIL}{'\n'}koordinate.app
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
