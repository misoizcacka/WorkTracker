import React from 'react';
import { ScrollView, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { Link } from 'expo-router';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { useTranslation } from 'react-i18next';
import PrivacyDe from '../../components/legal/PrivacyDe';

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
          <P>
            Milos Bugaric, Koordinate{'\n'}Scharnweberstrasse 23, 12459 Berlin, Germany{'\n'}Email: {CONTACT_EMAIL}{'\n'}Phone: +49 176 41700099{'\n'}
            Further details are in our{' '}
            <Link href="/(guest)/legal-notice" asChild>
              <Text style={styles.inlineLink} fontType="regular">Legal Notice</Text>
            </Link>
            .
          </P>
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
          <Li>Breaks (start and end of each break taken with the break button, and the total break time entered at check-out)</Li>
          <Li>Project and location assignments</Li>
          <Li>Correction records (manual time adjustments)</Li>
          <Li>Check-in and check-out method (manual, automatic check-in on arrival, automatic check-out after leaving the last site)</Li>
          <Li>GPS location events collected in the background during active work sessions</Li>
          <Li>Location quality data (accuracy, source, confidence level, trust score, satellite count, payroll verification flags, and a note when the phone reports a fake-GPS app)</Li>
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
          
          <Text style={styles.subheading} fontType="bold">Records of choices and acknowledgements</Text>
          <Li>Automatic check-in and check-out: when a worker switched them on or off, and which version of the explanation was shown</Li>
          <Li>Worker tracking notice acknowledgements (version, employer named, time)</Li>
          <Li>Acceptance of the Terms of Service and the Data Processing Agreement at signup, and that the Privacy Policy was shown (version, time)</Li>

          <Text style={styles.subheading} fontType="bold">Access log</Text>
          <Li>Which owner or manager replayed a worker's route, and when</Li>
          <Li>Changes to the company's privacy settings (for example switching route replay on or off)</Li>

          <Text style={styles.subheading} fontType="bold">Technical log data</Text>
          <Li>Our hosting and authentication providers (Supabase, Vercel) record IP addresses, time and technical request data in their server logs when the app or website is used</Li>
        </Section>

        <Section title="3. Why We Collect It and Our Legal Basis">
          <P>
            <Text fontType="bold">Performance of a contract (GDPR Art. 6(1)(b)):{'\n'}</Text>
            If you personally contract with us, we process the account details necessary to provide the Service.
          </P>
          <P>
            <Text fontType="bold">Legal obligation (GDPR Art. 6(1)(c)):{'\n'}</Text>
            Invoices and billing records are kept as required by tax and commercial law (§ 147 AO, § 257 HGB).
          </P>
          <P>
            <Text fontType="bold">Legitimate interests (GDPR Art. 6(1)(f)):{'\n'}</Text>
            When you represent a business customer, we use your business contact details to administer its account and communicate with its authorised contacts. We retain records of agreements and acknowledgements as evidence and technical logs for service security and abuse prevention. You may object to this processing (Section 7).
          </P>
          <P>
            <Text fontType="bold">Worker data (we act as a processor):{'\n'}</Text>
            Work session, break, time-off and location data of workers is processed on behalf of the employing company for working-time recording, workforce management, payroll preparation and project costing. The company, as controller, decides the legal basis. It is responsible for having a lawful basis (usually Art. 6(1)(b), (c) or (f) GDPR; in Germany, where a works council exists, introducing location tracking also needs its agreement under § 87(1) no. 6 BetrVG), for meeting record-keeping duties (in Germany for example the duty to record working time under § 3(2) no. 1 ArbSchG as decided by the Federal Labour Court, § 16(2) ArbZG and § 17 MiLoG), and for completing any consultation with employee representatives that national law requires (in Sweden: negotiation with the trade union under §§ 11–14 of the Co-Determination Act, MBL).
          </P>
          <P>
            Sick-leave entries show that a worker was unable to work, which is health data (Art. 9 GDPR). The app does not ask for a reason or diagnosis for sick leave. The employer needs its own legal basis for this (Art. 9(2)(b) GDPR together with national law).
          </P>
        </Section>

        <Section title="4. Background Location Tracking">
          <P>
            The Koordinate mobile app collects GPS location data in the background when a worker is checked in to a work session. This means location data may be collected even when the app is not actively open on screen.
          </P>
          <P>
            Location tracking only occurs during active work sessions, and stops during a break started with the break button. Workers are informed of this tracking through the app before the device location permission is requested. Location data is visible to the worker's employer (managers and owners of their company) and is used solely for workforce management purposes. Points are kept on the worker's phone until they are sent, for at most 7 days after that, and are removed when the worker signs out; the app does not sign out while points or hours are still unsent.
          </P>
          
          <Text style={styles.subheading} fontType="bold">Automatic Check-In (Optional Feature)</Text>
          <P>
            Workers can enable an optional "automatic check-in" feature. When enabled, the app will automatically start a work session when the worker's device enters the geofence (location boundary) of an assigned work site, even if the app is not actively open. This uses the device's native geofence monitoring capability. On arrival, the device takes one position reading (for up to a minute) to confirm the worker is on site; that reading is saved as the check-in position. Nothing else is recorded before check-in.
          </P>
          <P>
            Each worker decides whether to turn automatic check-in on. It can be switched off at any time in the app settings, and the worker can always check in manually instead without any disadvantage. The worker's choice is recorded with a timestamp. The legal basis for the processing is set by the employer (see Section 3); the worker's opt-in is an additional safeguard.
          </P>
          <P>
            Ongoing background tracking is limited to the work session (from automatic or manual check-in until check-out), and GPS location events are deleted after 90 days.
          </P>

          <Text style={styles.subheading} fontType="bold">Automatic Check-Out (Optional Feature)</Text>
          <P>
            Workers can also switch on automatic check-out. While they are checked in, the app then notices when they leave the last work site on their list for the day and checks them out about 5 minutes later, with the time they left. The same rules as for automatic check-in apply: it is the worker's choice, it can be switched off at any time, and the choice is recorded with a timestamp.
          </P>

          <Text style={styles.subheading} fontType="bold">Who can see location data</Text>
          <P>
            Owners and managers of the worker's company can only see location points recorded during a work session. They can see the worker's current position and the points of the last 12 hours, for example on the live map, and arrivals at and departures from work sites. Older route points can only be seen when route replay is switched on. Route replay is switched off by default and only the company owner can switch it on. Each time a route is replayed in the app, this is recorded in an access log that the company owner can see.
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
          <Li>Access log: deleted after 12 months</Li>
          <Li>Records of accepted terms, acknowledgements and choices: kept as long as the user account exists and deleted with it</Li>
          <Li>Technical server logs: kept by the hosting providers for the period set in their own terms</Li>
          <Li>Invoices and billing records: kept for the periods required by tax and commercial law (§ 147 AO, § 257 HGB)</Li>
          <Li>We delete company data, including work records, photos and messages, 90 days after the subscription ends unless a shorter retention period applies. Owners can contact {CONTACT_EMAIL} to request return or earlier deletion, or arrange a paid export extension of up to six months under Section 11 of the DPA.</Li>
          <Li>Backups: deleted data can remain in encrypted backups of our hosting provider (Supabase) for up to 90 days after deletion. These backups are encrypted and inaccessible except for disaster recovery</Li>
        </Section>

        <Section title="6. Who We Share Data With">
          <P>We use the following third-party service providers (sub-processors) to operate the Service:</P>
          <Li>Supabase (database, authentication and file storage) — data stored in the EU (Ireland); the provider is based in the USA (see Section 10)</Li>
          <Li>Stripe (payment processing) — governed by Stripe's own GDPR commitments</Li>
          <Li>Vercel (web hosting) — processes request data such as IP addresses when you use the web app</Li>
          <Li>Resend (sending account emails: signup confirmation, password reset, and notices when a password or email address was changed) — receives the recipient's email address; processing takes place mainly in the USA</Li>
          <Li>Geoapify (address search when managers create projects and locations) — receives the address that is typed in and the IP address of the request; EU-hosted</Li>
          <Li>Map display - on the web, map images are loaded from the OpenFreeMap tile service (tiles.openfreemap.org, operated by Hyperknot Software Kft., Hungary). It uses no cookies and does not store IP addresses in its access logs. In the Android app maps are provided by Google Maps, and in the iOS app by Apple Maps. These providers receive technical data such as the IP address and the map area being displayed. Worker location events are not sent to them.</Li>
          <P>We do not sell personal data to third parties. The full list of sub-processors is included in our DPA at koordinate.app/dpa.</P>
        </Section>

        <Section title="7. Your Rights Under GDPR">
          <P>You have the following rights:</P>
          <Li>Right of access (Art. 15) — request a copy of your personal data</Li>
          <Li>Right to rectification (Art. 16) — correct inaccurate data</Li>
          <Li>Right to erasure (Art. 17) — request deletion of your data ("right to be forgotten")</Li>
          <Li>Right to data portability (Art. 20) — receive your data in a machine-readable format</Li>
          <Li>Right to object (Art. 21) — object to processing based on legitimate interests</Li>
          <Li>Right to restriction (Art. 18) — request that we limit how we use your data</Li>
          <Li>Right to withdraw consent (Art. 7(3)) — where processing is based on your consent, you can withdraw it at any time; this does not affect processing before the withdrawal</Li>
          <P>
            To exercise any of these rights, contact us at {CONTACT_EMAIL}. We will answer without undue delay and at the latest within one month (Art. 12(3) GDPR).
          </P>
          <P>
            If you are a worker, your employer is the controller for your work and location data. Please send requests about that data to your employer first. If you send them to us, we forward them to your employer and help them answer.
          </P>
          <P>
            We do not make decisions based solely on automated processing that have legal or similarly significant effects on you (Art. 22 GDPR). Indicators such as the GPS quality score are shown to the employer as information only.
          </P>
          <P>
            Providing account data is necessary to conclude and perform the contract; without it we cannot provide the Service.
          </P>
          <P>
            You also have the right to lodge a complaint with a supervisory authority (Art. 77 GDPR). The authority responsible for us is:{'\n'}
            • Berliner Beauftragte für Datenschutz und Informationsfreiheit — https://www.datenschutz-berlin.de{'\n'}
            For people in Sweden:{'\n'}
            • Integritetsskyddsmyndigheten (IMY) — https://www.imy.se, imy@imy.se{'\n'}
            You can complain to the authority in the EU country where you live or work, or where the suspected infringement took place.
          </P>
        </Section>

        <Section title="8. Cookies and Web Tracking">
          <P>
            The Koordinate web app stores only what it needs in your browser's local storage: your sign-in session, a device key used for secure check-in, and your language setting. We do not use advertising or analytics cookies or any tracking. Storing information that is strictly necessary for a service you asked for does not need consent (§ 25(2) no. 2 TDDDG).
          </P>
        </Section>

        <Section title="9. Data Security">
          <P>
            We implement appropriate technical and organisational measures (TOMs) to protect personal data, including encrypted data transmission (TLS 1.2+), row-level security (RLS) on all database tables, hashed passwords (bcrypt via Supabase Auth), device-based authentication tokens for worker check-ins, a database rule that hides location points recorded outside work sessions, and an access log of route replays in the app.
          </P>
        </Section>

        <Section title="10. International Transfers">
          <P>
            Our database and file storage are located in the European Union (Ireland). Supabase is a US company, so its staff or systems may access data from outside the EEA for support and operation; this is covered by Supabase's data processing agreement with the EU Standard Contractual Clauses. Some of the other providers listed in section 6 are based outside the EEA or may process technical data such as IP addresses there. Where this happens, the transfer is covered by the provider's data processing agreement with the EU Standard Contractual Clauses and/or the provider's certification under the EU-US Data Privacy Framework. Worker location data is stored only in the EU database.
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
