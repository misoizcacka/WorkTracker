import React from 'react';
import { ScrollView, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { Link } from 'expo-router';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { useTranslation } from 'react-i18next';
import DpaDe from '../../components/legal/DpaDe';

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

export default function DataProcessingAgreement() {
  const { i18n } = useTranslation();
  if (i18n.language?.startsWith('de')) return <DpaDe />;
  return (
    <View style={styles.container}>
      <GuestHeader variant="content" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
        <Text style={styles.pageTitle} fontType="bold">Data Processing Agreement</Text>
        <Text style={styles.subtitle} fontType="regular">
          Pursuant to Art. 28 GDPR — between Koordinate (Processor) and the Customer (Controller)
        </Text>
        <Text style={styles.lastUpdated} fontType="regular">Last updated: {LAST_UPDATED}</Text>

        <P>
          This Data Processing Agreement ("DPA") is entered into between the company or individual registering for the Koordinate service ("Controller" or "Customer") and Milos Bugaric, Einzelunternehmer, trading as Koordinate, Scharnweberstrasse 23, 12459 Berlin, Germany ("Processor"). This DPA forms an integral part of the Koordinate Terms of Service and is deemed accepted by the Customer upon account creation.
        </P>

        <Section title="1. Subject Matter and Duration">
          <P>
            The Processor provides a cloud-based workforce management platform ("the Service") to the Controller. In doing so, the Processor processes personal data of the Controller's employees and managers on behalf of the Controller.
          </P>
          <P>
            This DPA applies for the duration of the Service agreement. Its protections and obligations continue after termination or account deletion for as long as the Processor retains any personal data on behalf of the Controller, including backup copies.
          </P>
        </Section>

        <Section title="2. Nature and Purpose of Processing">
          <P>The Processor processes personal data for the following purposes on behalf of the Controller:</P>
          <Li>Authentication and account management of the Controller's employees and managers</Li>
          <Li>Recording and storing work session start and end times</Li>
          <Li>Recording GPS events during active work sessions and, for workers who enable automatic check-in, processing a location reading to confirm arrival before starting a session</Li>
          <Li>Assignment of workers to projects and job sites</Li>
          <Li>Generation of payroll and project costing reports</Li>
          <Li>Storing profile data (name, email, avatar) for worker accounts</Li>
          <Li>Keeping an access log of who replayed a worker's route and of changes to the Controller's privacy settings</Li>
        </Section>

        <Section title="3. Categories of Data Subjects">
          <P>The personal data processed relates to the following categories of data subjects:</P>
          <Li>The Controller's employees and field workers using the Koordinate mobile app</Li>
          <Li>The Controller's managers and administrators using the Koordinate web platform</Li>
          <Li>The Controller's account owner(s)</Li>
        </Section>

        <Section title="4. Categories of Personal Data">
          <P>The following categories of personal data are processed:</P>
          
          <Text style={styles.subheading} fontType="bold">Identity and basic data</Text>
          <Li>Full name, email address, phone number (optional), profile avatar (optional)</Li>
          <Li>Employee number (auto-assigned for payroll identification)</Li>
          
          <Text style={styles.subheading} fontType="bold">Authentication data</Text>
          <Li>Hashed passwords, session tokens</Li>
          <Li>Device identifiers and authentication tokens (HMAC-signed, used for secure background location upload)</Li>
          <Li>Device last-seen timestamps</Li>
          <Li>IP addresses, time and technical request data in the server logs of the hosting and authentication providers (Supabase, Vercel)</Li>
          
          <Text style={styles.subheading} fontType="bold">Work and time data</Text>
          <Li>Work session timestamps (check-in and check-out times)</Li>
          <Li>Breaks (start and end of breaks taken with the break button, total break time entered at check-out)</Li>
          <Li>Project and site assignments</Li>
          <Li>Correction records (manual time adjustments by managers)</Li>
          <Li>Check-in and check-out method (manual, automatic check-in on arrival, automatic check-out after leaving the last site)</Li>
          
          <Text style={styles.subheading} fontType="bold">Location data</Text>
          <Li>GPS coordinates collected in the background during active work sessions</Li>
          <Li>Location accuracy measurements (meters)</Li>
          <Li>Location source classification (GPS high/medium, WiFi high/medium/low, cell tower)</Li>
          <Li>Confidence level (HIGH, MEDIUM, LOW, VERY_LOW)</Li>
          <Li>Trust score (0–100), an automated estimate of location data quality. The Controller must not use it alone to decide pay or disciplinary action.</Li>
          <Li>Satellite count (for GPS fixes)</Li>
          <Li>Payroll verification flag (indicates GPS quality suitable for payroll)</Li>
          <Li>A note when the phone reports a fake-GPS app</Li>
          
          <Text style={styles.subheading} fontType="bold">Employment and payroll data</Text>
          <Li>Hourly rates and effective dates (rate timeline per worker)</Li>
          <Li>Time-off records (sick leave, vacation, parental leave, unpaid leave) including hours, reason, approval status, and reviewer identity</Li>
          <Li>Special categories of data (Art. 9 GDPR): sick-leave entries show that a worker was unable to work, which is health data. The app does not ask for a reason or diagnosis for sick leave</Li>
          <Li>Project cost aggregates (time worked per worker per project per day, used for costing reports)</Li>
          
          <Text style={styles.subheading} fontType="bold">Communication data</Text>
          <Li>Project discussion messages (text and image messages between managers and workers)</Li>
          <Li>Message sender identity, timestamp, project association</Li>
          
          <Text style={styles.subheading} fontType="bold">Photos and images</Text>
          <Li>Project photos (uploaded by managers to document work sites)</Li>
          <Li>Message attachments (images shared in project discussions)</Li>
          <Li>Employee avatar images (profile photos)</Li>
          
          <Text style={styles.subheading} fontType="bold">Records of choices and acknowledgements</Text>
          <Li>Automatic check-in and check-out choices (on/off, version of the explanation shown, timestamp)</Li>
          <Li>Worker tracking notice acknowledgements (version, company named in notice, timestamp)</Li>

          <Text style={styles.subheading} fontType="bold">Access log</Text>
          <Li>Which owner or manager replayed a worker's route, and when; changes to the Controller's privacy settings. Visible to the Controller's owner only; deleted after 12 months</Li>
          
          <Text style={styles.subheading} fontType="bold">Billing data (Controller only)</Text>
          <Li>Stripe customer ID, subscription identifiers — not shared with workers</Li>
        </Section>

        <Section title="5. Obligations of the Processor (Koordinate)">
          <P>The Processor undertakes to:</P>
          <NumLi n="5.1">Process personal data only on documented instructions from the Controller, including with regard to transfers of personal data to a third country, unless required to do so by EU or Member State law; in such a case the Processor informs the Controller of that legal requirement before processing, unless that law prohibits this. Transfers to third countries take place only through the sub-processors listed in Section 8 and under the safeguards stated there.</NumLi>
          <NumLi n="5.2">Ensure that persons authorised to process personal data have committed themselves to confidentiality or are under an appropriate statutory obligation of confidentiality.</NumLi>
          <NumLi n="5.3">Implement all technical and organisational measures required under Art. 32 GDPR (see Section 9).</NumLi>
          <NumLi n="5.4">Respect the conditions for engaging sub-processors as set out in Section 8.</NumLi>
          <NumLi n="5.5">Assist the Controller in responding to requests from data subjects exercising their rights under GDPR (Arts. 15–22), taking into account the nature of processing.</NumLi>
          <NumLi n="5.6">Assist the Controller in ensuring compliance with obligations under Arts. 32–36 GDPR (security, breach notification, DPIAs), taking into account the nature of processing and information available to the Processor.</NumLi>
          <NumLi n="5.7">At the choice of the Controller, delete or return all personal data after the end of the service provision, and delete existing copies unless EU or national law requires storage.</NumLi>
          <NumLi n="5.8">Make available to the Controller all information necessary to demonstrate compliance with the obligations laid down in Art. 28 GDPR.</NumLi>
        </Section>

        <Section title="6. Obligations of the Controller (Customer)">
          <P>The Controller undertakes to:</P>
          <NumLi n="6.1">Ensure a lawful basis exists under GDPR Art. 6 for processing employee work and location data, and comply with any additional requirements of national law or collective agreements. Since the judgment of the Court of Justice of the EU of 30 March 2023 (C-34/21), German supervisory authorities advise naming a basis under Art. 6(1) GDPR rather than relying on § 26(1) sentence 1 BDSG alone. Where a works council exists, obtain its agreement on the introduction of location tracking (§ 87(1) no. 6 BetrVG). In Sweden, complete any negotiation with the trade union required under §§11–14 of the Co-Determination Act (MBL, 1976:580) before introducing location monitoring, in particular the live map and location replay features. Consent of workers should not be the only lawful basis for location monitoring, because consent in an employment relationship is often not freely given. The Controller is solely responsible for determining and documenting the lawful basis.</NumLi>
          <NumLi n="6.2">Inform workers about the use of Koordinate and the nature of location monitoring before deploying the app (GDPR Art. 13 obligation). A model worker notice is provided in Annex A of this DPA.</NumLi>
          <NumLi n="6.3">Only instruct the Processor to process data in ways that comply with applicable law.</NumLi>
          <NumLi n="6.4">If the Processor believes that an instruction from the Controller infringes the GDPR or other EU or Member State data protection provisions, the Processor shall immediately inform the Controller of this assessment before carrying out the instruction. The Controller shall then clarify or withdraw the instruction.</NumLi>
          <NumLi n="6.5">The Controller shall promptly notify the Processor if the Controller believes the Processor's current or planned processing activities infringe applicable law.</NumLi>
          <P>
            The DPA, together with the Controller's configuration of workers, projects, assignments, and settings within the Koordinate platform, constitutes the documented instructions for processing under Art. 28(3)(a) GDPR.
          </P>
        </Section>

        <Section title="7. Data Subject Rights">
          <P>
            Where a data subject submits a rights request (access, erasure, restriction, portability, objection) directly to Koordinate, we will forward it to the Controller without undue delay. The Controller remains responsible for responding to such requests.
          </P>
          <P>
            For data subjects whose data is processed solely as part of the Controller's account (i.e., workers), rights requests should in the first instance be directed to the Controller (the employing company). Koordinate will provide reasonable technical assistance to the Controller in fulfilling such requests.
          </P>
          <P>
            Data subjects may also contact Koordinate directly at {CONTACT_EMAIL} if they are unable to reach their employer.
          </P>
        </Section>

        <Section title="8. Sub-Processors">
          <P>
            The Controller generally authorises the use of sub-processors. The Processor will give the Controller reasonable advance notice in writing of any proposed addition or replacement, identifying the sub-processor and the processing it will perform. The Controller must have sufficient time to assess the change and object on data protection grounds before the sub-processor is engaged. The parties will seek to resolve any objection before the proposed sub-processor processes the affected data.
          </P>
          <P>The following sub-processors are currently engaged:</P>

          <View style={styles.table}>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableCell, styles.tableCellHeader, { flex: 1.2 }]} fontType="bold">Sub-Processor</Text>
              <Text style={[styles.tableCell, styles.tableCellHeader, { flex: 1.5 }]} fontType="bold">Purpose</Text>
              <Text style={[styles.tableCell, styles.tableCellHeader, { flex: 1 }]} fontType="bold">Location</Text>
            </View>
            {[
              { name: 'Supabase', purpose: 'Database, authentication, file storage', location: 'Data stored in the EU (Ireland); US-based provider (Standard Contractual Clauses)' },
              { name: 'Stripe Payments Europe, Ltd. / Stripe, Inc.', purpose: 'Payment processing (Controller billing only)', location: 'EU and USA (Data Privacy Framework, Standard Contractual Clauses)' },
              { name: 'Vercel Inc.', purpose: 'Web application hosting', location: 'Global edge network (Standard Contractual Clauses)' },
              { name: 'Resend', purpose: 'Account emails to owners and managers (signup confirmation, password reset, security notices)', location: 'USA (Standard Contractual Clauses)' },
              { name: 'Geoapify', purpose: 'Address search (geocoding) for managers', location: 'EU' },
              { name: 'OpenFreeMap (Hyperknot Software Kft.)', purpose: 'Map images in the web dashboard (no worker location events sent)', location: 'Hungary (EU); Cloudflare CDN' },
              { name: 'Google LLC', purpose: 'Map display in the Android app', location: 'Global infrastructure' },
              { name: 'Apple Inc.', purpose: 'Map display in the iOS app', location: 'Global infrastructure' },
            ].map((row, i) => (
              <View key={i} style={[styles.tableRow, i % 2 === 0 && styles.tableRowAlt]}>
                <Text style={[styles.tableCell, { flex: 1.2 }]} fontType="medium">{row.name}</Text>
                <Text style={[styles.tableCell, { flex: 1.5 }]} fontType="regular">{row.purpose}</Text>
                <Text style={[styles.tableCell, { flex: 1 }]} fontType="regular">{row.location}</Text>
              </View>
            ))}
          </View>

          <P>
            All sub-processors are bound by data processing agreements that impose obligations equivalent to those in this DPA. Where processing takes place outside the EEA, the transfer is covered by EU Standard Contractual Clauses and/or the EU-US Data Privacy Framework. Worker location data is stored only in the EU database.
          </P>
        </Section>

        <Section title="9. Technical and Organisational Measures (Art. 32 GDPR)">
          <P>The Processor implements the following measures to ensure an appropriate level of security:</P>

          <Text style={styles.subheading} fontType="bold">Confidentiality</Text>
          <Li>All data transmissions use TLS 1.2 or higher encryption</Li>
          <Li>Passwords are hashed using bcrypt (via Supabase Auth); plaintext passwords are never stored</Li>
          <Li>Row-level security (RLS) policies ensure each company can only access its own data</Li>
          <Li>Worker check-in uses device-bound authentication tokens to prevent impersonation</Li>
          <Li>Database access is restricted to authorised service accounts only</Li>

          <Text style={styles.subheading} fontType="bold">Integrity</Text>
          <Li>Database-level foreign key constraints and unique constraints prevent data corruption</Li>
          <Li>All API endpoints are authenticated; unauthenticated requests are rejected</Li>

          <Text style={styles.subheading} fontType="bold">Availability</Text>
          <Li>The Service is hosted on Supabase and Vercel infrastructure with high availability SLAs</Li>
          <Li>Regular automated database backups are performed by the infrastructure provider</Li>

          <Text style={styles.subheading} fontType="bold">Data minimisation</Text>
          <Li>Location data is only collected during active work sessions (not 24/7) and not during breaks started with the break button; automatic check-in takes one position reading on arrival to confirm it</Li>
          <Li>On the worker's phone, points are kept until sent and at most 7 days after that; everything stored on the phone is removed at sign-out, and the app does not sign out while data is unsent</Li>
          <Li>A database rule hides location points recorded outside work sessions from owners and managers</Li>
          <Li>Route replay is switched off by default and can only be switched on by the Controller's owner</Li>
          <Li>Route points older than 12 hours (other than arrivals and departures) are only visible to owners and managers when route replay is on</Li>
          <Li>Every route replay in the app is recorded in an access log that the owner can read and that users cannot change</Li>
          <Li>Raw GPS data is automatically deleted after 90 days</Li>
          <Li>Workers can only be added to a company via explicit invite</Li>
        </Section>

        <Section title="10. Personal Data Breaches">
          <P>
            The Processor will notify the Controller without undue delay after becoming aware of a personal data breach (Article 4(12) GDPR). The initial notice will contain the information available at that time. The Processor will provide missing details without undue delay as they become available. The notice and updates will cover the following items.
          </P>
          <Li>A description of the nature of the breach, including categories and approximate number of data subjects and records concerned</Li>
          <Li>The name and contact details of the data protection contact point</Li>
          <Li>A description of the likely consequences of the breach</Li>
          <Li>A description of the measures taken or proposed to address the breach</Li>
          <P>
            The Controller remains responsible for notifying the competent supervisory authority (in Germany the data protection authority of the federal state where the Controller has its main establishment; in Sweden Integritetsskyddsmyndigheten (IMY)) and affected data subjects where required by GDPR Arts. 33–34.
          </P>
        </Section>

        <Section title="11. Deletion and Return of Data">
          <P>
            During the agreement:
          </P>
          <Li>GPS location events are deleted automatically after 90 days</Li>
          <Li>Access log entries are deleted automatically after 12 months</Li>
          <Li>Invitations (name, role, invite code, and the email address for manager invites) are deleted automatically 30 days after they expire</Li>
          <Li>Work session records (hours worked, project assignments, corrections): The Controller is responsible for determining the retention period for these records based on applicable legal obligations (e.g., § 16 ArbZG working-time records: 2 years; § 17 MiLoG records: 2 years; § 41 EStG payroll account: until the end of the sixth calendar year after the last entry; § 28f SGB IV payroll documents: until the end of the calendar year after the last social-insurance audit; § 147 AO tax records: 6, 8 or 10 years depending on the type). By default, the Processor retains these records for 6 years after the end of the calendar year in which they were recorded, unless the Controller requests a different retention period in writing. After this period, the Processor will make the records anonymous by removing the link to the worker identity, or will delete them entirely if the Controller so instructs. For small teams (fewer than 5 workers on a project), the Controller should consider whether anonymization is sufficient or whether full deletion is required to prevent re-identification.</Li>
          <Li>Handling of erasure requests during the retention period: If a data subject (worker) requests erasure (Art. 17 GDPR) while their work records are within the Controller's retention period, the Controller must assess whether a legal obligation (Art. 17(3)(b)) or other exception applies. The Processor will follow the Controller's written instruction to either (a) retain the records and document the refusal, (b) anonymize the records earlier than scheduled, or (c) delete them. The Controller bears all liability for the decision.</Li>
          <P>
            After the agreement ends:
          </P>
          <Li>The Processor deletes all personal data of the Controller (workers, managers, work records, photos, messages, and related account data) 90 days after the subscription ends, unless: (a) the Controller requests earlier deletion in writing, or (b) the Controller requests an extension (up to 6 months) to allow for export of data the Controller is legally required to retain. Any extension beyond 90 days is subject to a separate fee.</Li>
          <Li>The Controller may request return of the data under Section 5.7 before deletion. Reports and in-app exports are available during the retrieval period. Contact the Processor for any remaining personal data. Earlier deletion deadlines still apply.</Li>
          <Li>Deleted data may remain in encrypted backups of the infrastructure provider (Supabase) for up to 90 days after deletion (the backup retention period). These backups are encrypted and inaccessible except for disaster recovery.</Li>
          <P>
            The Processor does not act as an archive for statutory retention periods. The Controller is responsible for exporting and keeping the records it is required to keep (for example working-time and payroll records) before the data is deleted.
          </P>
          <P>The Controller may request confirmation of deletion by contacting {CONTACT_EMAIL}.</P>
        </Section>

        <Section title="12. Audit Rights">
          <P>
            The Processor will provide all information necessary to demonstrate compliance and assist with audits and inspections by the Controller or its appointed auditor. Please give 30 days’ notice of on-site inspections where practicable. Shorter notice is permitted for urgent incidents or supervisory requests. Reports and certifications may support an audit without limiting inspection rights.
          </P>
          <P>
            Each party bears its own audit costs. The Controller pays any auditor it appoints. The Processor may charge reasonable, documented costs for additional services beyond its statutory and contractual audit duties only if the Controller requests those services and agrees to the charges in writing in advance. Audit rights do not depend on agreeing to or paying such charges.
          </P>
        </Section>

        <Section title="13. Liability">
          <NumLi n="13.1">The liability of the parties to each other under this DPA is governed by Section 11 (Limitation of Liability) of the Koordinate Terms of Service.</NumLi>
          <NumLi n="13.2">This does not limit the rights of data subjects under Art. 82 GDPR. Between the parties, each party bears the part of any compensation that corresponds to its share of responsibility for the damage (Art. 82(5) GDPR). The Processor is responsible only where it has not complied with obligations of the GDPR directed specifically to processors, or where it has acted outside or contrary to the Controller's lawful instructions (Art. 82(2) GDPR).</NumLi>
          <NumLi n="13.3">Fines imposed by a supervisory authority are borne by the party on which they are imposed.</NumLi>
        </Section>

        <Section title="14. Governing Law">
          <P>
            This DPA is governed by the laws of the Federal Republic of Germany. Any disputes arising from this DPA shall be subject to the jurisdiction of the courts of Berlin, Germany.
          </P>
        </Section>

        <Section title="Annex A — Model Worker Notice">
          <P>
            The following is a model information notice that Controllers (employers) should provide to workers before deploying the Koordinate app, in fulfilment of GDPR Art. 13 obligations. You may adapt this text to your company's letterhead.
          </P>

          <View style={styles.noticeBox}>
            <Text style={styles.noticeTitle} fontType="bold">INFORMATION NOTICE — WORKFORCE MANAGEMENT APP (KOORDINATE)</Text>
            <Text style={styles.noticeText} fontType="regular">
              {'\n'}Dear [Worker Name],{'\n\n'}
              Your employer [company, address, email] is responsible for your data. Data protection officer, if appointed: [contact].{'\n\n'}
              <Text fontType="bold">What data is collected:{'\n'}</Text>
              • Your name, email address, phone number (if provided), and profile information{'\n'}
              • Employee number (auto-assigned){'\n'}
              • Work session start and end times, project assignments{'\n'}
              • Your GPS location during active work sessions (background location tracking), including location accuracy, source (GPS/WiFi/cell), and quality indicators{'\n'}
              • Hourly rate and effective dates{'\n'}
              • Time-off records (sick leave, vacation, etc.) including hours, reason, and approval status{'\n'}
              • Device authentication tokens (for secure check-in){'\n'}
              • IP address and technical request data in the server logs of the hosting providers{'\n'}
              • Project messages and photos you send{'\n'}
              • Your automatic check-in and check-out settings (on/off, with timestamp), if you use these optional features{'\n\n'}
              <Text fontType="bold">Purpose:{'\n'}</Text>
              We use Koordinate for [list actual purposes]. During work sessions, owners and managers can see location points from the last 12 hours and site arrivals and departures even with route replay off. When enabled, replay also shows older route points. Each replay is logged for 12 months. Optional automatic check-in uses a location reading to confirm arrival before your session starts.{'\n\n'}
              <Text fontType="bold">Legal basis:{'\n'}</Text>
              [Employer: specify a legal basis for each purpose, justify GPS separately and remove inapplicable examples before distribution.{'\n'}
              • "Performance of your employment contract (GDPR Art. 6(1)(b))"{'\n'}
              • "Legitimate interest in workforce management and payroll (Art. 6(1)(f)), balanced against your rights"{'\n'}
              • "Legal obligation to record working time (§ 3(2) no. 1 ArbSchG, § 16(2) ArbZG, § 17 MiLoG) (Art. 6(1)(c))"{'\n'}
              • "Works agreement dated [date] under § 87(1) no. 6 BetrVG (if a works council exists)"{'\n'}
              • Sick-leave entries (health data): "Art. 9(2)(b) GDPR together with [national rule, in Germany § 26(3) BDSG]"{'\n'}
              Document any required union consultation separately. It does not itself supply a legal basis.]{'\n\n'}
              If you have questions about the legal basis, contact [your company's data protection contact].{'\n\n'}
              <Text fontType="bold">Data processor:{'\n'}</Text>
              Koordinate (Milos Bugaric, Einzelunternehmer), Scharnweberstrasse 23, 12459 Berlin — info@koordinate.app{'\n\n'}
              <Text fontType="bold">Recipients:{'\n'}</Text>
              Your data is processed by the following service providers on behalf of [Company]:{'\n'}
              • Supabase (database, authentication, file storage) — EU (Ireland){'\n'}
              • Stripe (payment processing — employer billing only, not your data) — EU and USA, Standard Contractual Clauses{'\n'}
              • Vercel (web hosting) — global edge network, Standard Contractual Clauses{'\n'}
              • Resend (account emails to owners and managers) — USA, Standard Contractual Clauses{'\n'}
              • Geoapify (address lookup for project locations) — EU{'\n'}
              • OpenFreeMap, Google Maps, Apple Maps (map display — your location coordinates are NOT sent to these services; they receive only the map area being viewed){'\n\n'}
              A complete list is in Koordinate's Data Processing Agreement at koordinate.app/dpa.{'\n\n'}
              <Text fontType="bold">Transfers outside the EU:{'\n'}</Text>
              Some of the above providers process technical data (such as your IP address when you use the app or the web platform) on servers in the USA, and Supabase is a US company. These transfers are covered by EU Standard Contractual Clauses and, where applicable, the EU-US Data Privacy Framework. Your GPS location data is stored only in the EU (Ireland).{'\n\n'}
              <Text fontType="bold">Retention:{'\n'}</Text>
              GPS location data is deleted after 90 days. Work hour records are kept for 6 years after the end of the year in which they were recorded (or a different period based on legal requirements) and are then made anonymous or deleted.{'\n\n'}
              <Text fontType="bold">Your rights:{'\n'}</Text>
              You have the right to access, correct, or request deletion of your personal data. Contact [your company's HR contact] or info@koordinate.app. You may also complain to the data protection authority in your country.{'\n\n'}
              <Text fontType="bold">Right to object:{'\n'}</Text>
              If the legal basis for processing your location data is legitimate interest (Art. 6(1)(f) GDPR), you have the right to object to this processing at any time. Contact [your company's HR contact].{'\n\n'}
              <Text fontType="bold">Requirement to provide data:{'\n'}</Text>
              [Employer: specify required data, reasons, consequences of withholding it and available alternatives.] Automatic check-in is optional. You can turn it off and check in manually without disadvantage.{'\n\n'}
              <Text fontType="bold">Source of data:{'\n'}</Text>
              The data we process comes directly from you (via the Koordinate app and your entries) and from your mobile device (GPS location during work sessions).{'\n\n'}
              [Company name]{'\n'}
              [Date]
            </Text>
          </View>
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
    marginBottom: theme.spacing(0.5),
  },
  subtitle: {
    fontSize: 14,
    color: theme.colors.bodyText,
    marginBottom: theme.spacing(1),
    lineHeight: 22,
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
    minWidth: 28,
  },
  listText: {
    flex: 1,
    fontSize: 15,
    color: theme.colors.bodyText,
    lineHeight: 24,
  },
  // Table styles
  table: {
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    marginBottom: theme.spacing(3),
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: theme.colors.primaryMuted,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  tableRowAlt: {
    backgroundColor: theme.colors.pageBackground,
  },
  tableCell: {
    padding: theme.spacing(1.5),
    fontSize: 13,
    color: theme.colors.bodyText,
    lineHeight: 20,
  },
  tableCellHeader: {
    fontSize: 13,
    color: theme.colors.headingText,
  },
  // Notice box
  noticeBox: {
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.radius.md,
    padding: theme.spacing(3),
    backgroundColor: theme.colors.pageBackground,
    marginTop: theme.spacing(2),
  },
  noticeTitle: {
    fontSize: 13,
    color: theme.colors.headingText,
    letterSpacing: 0.5,
    marginBottom: theme.spacing(1),
  },
  noticeText: {
    fontSize: 14,
    color: theme.colors.bodyText,
    lineHeight: 22,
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
