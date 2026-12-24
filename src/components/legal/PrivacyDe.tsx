import React from 'react';
import { LegalPage, Section, Sub, P, B, Li, InlineLink } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung der Datenschutzerklärung. Inhalt wie in app/(guest)/privacy.tsx. */
export default function PrivacyDe() {
  return (
    <LegalPage title="Datenschutzerklärung" updated="Stand: 24. Dezember 2026">
      <P>
        Diese Datenschutzerklärung erklärt, wie Koordinate („wir“, „uns“) personenbezogene Daten erhebt, verwendet und schützt, wenn Sie unsere Plattform für das Arbeitskräftemanagement („der Dienst“) unter koordinate.app nutzen. Wir verpflichten uns, Ihre Privatsphäre zu schützen und die Datenschutz-Grundverordnung (DSGVO) sowie das Bundesdatenschutzgesetz (BDSG) einzuhalten.
      </P>

      <Section title="1. Verantwortlicher">
        <P>
          Koordinate (betrieben von Milos Bugaric, Einzelunternehmer) ist Verantwortlicher für die personenbezogenen Daten von Unternehmensinhabern und Managern, die sich für den Dienst registrieren.{'\n\n'}
          Für personenbezogene Daten von Beschäftigten, die im Auftrag eines Unternehmens verarbeitet werden, das Koordinate nutzt, ist das jeweilige Unternehmen der Verantwortliche. Koordinate handelt dann als Auftragsverarbeiter auf Grundlage eines Auftragsverarbeitungsvertrags (AVV). Unseren AVV finden Sie unter koordinate.app/dpa.
        </P>
        <P>Kontakt: {CONTACT_EMAIL}</P>
      </Section>

      <Section title="2. Welche Daten wir erheben">
        <P>Wir erheben die folgenden Kategorien personenbezogener Daten:</P>

        <Sub>Kontodaten (Inhaber und Manager)</Sub>
        <Li>Vollständiger Name</Li>
        <Li>E-Mail-Adresse</Li>
        <Li>Passwort (als Hash gespeichert, niemals im Klartext)</Li>
        <Li>Unternehmensname und Land</Li>
        <Li>Stripe-Kunden- und Abonnementkennungen</Li>

        <Sub>Mitarbeiterdaten (Beschäftigte und Manager)</Sub>
        <Li>Vollständiger Name</Li>
        <Li>E-Mail-Adresse</Li>
        <Li>Telefonnummer (optional)</Li>
        <Li>Rolle und Beschäftigungsstatus im Unternehmen</Li>
        <Li>Profilbild (optional)</Li>
        <Li>Stundensätze (wenn der Mitarbeiter Projekten zugeordnet ist, die Stundensätze verwenden)</Li>

        <Sub>Arbeits- und Standortdaten (Beschäftigte)</Sub>
        <Li>Beginn und Ende von Arbeitssitzungen (Zeitstempel, Projektzuordnung, Check-in-Methode)</Li>
        <Li>Zuordnungen zu Projekten und Einsatzorten</Li>
        <Li>GPS-Standortereignisse, die während aktiver Arbeitssitzungen im Hintergrund erfasst werden (Breitengrad, Längengrad, Genauigkeit, Zeitstempel)</Li>
        <Li>Gerätekennungen, die für die sichere Authentifizierung beim Einchecken verwendet werden (eindeutige Geräte-ID, Betriebssystem, Registrierungsdatum)</Li>
        <Li>Push-Benachrichtigungstoken (zur Versendung von Schicht- oder Nachrichtenwarnungen auf dem Gerät)</Li>
        <Li>IP-Adresse und ungefähre Stadt, die beim Check-in oder bei der Nutzung der Web-App aufgezeichnet werden</Li>
        <Li>Urlaubsanträge (Daten, Art, Genehmigungsstatus)</Li>

        <Sub>Kommunikationsdaten (Beschäftigte und Manager)</Sub>
        <Li>Nachrichten, die innerhalb von Projektdiskussionen gesendet werden (Textinhalt, Absender, Zeitstempel)</Li>
        <Li>Von Beschäftigten hochgeladene Fotos (z.B. vom Arbeitsort; mit Metadaten wie Zeitstempel und Urheber)</Li>

        <Sub>Einwilligungs- und Nachweisdaten</Sub>
        <Li>Einwilligungsprotokoll (z.B. zur Standortüberwachung) mit Zeitstempel und Einwilligungsversion</Li>
        <Li>Änderungshistorie von Mitarbeiterdaten zu Prüfzwecken (wer welche Daten wann geändert hat)</Li>
      </Section>

      <Section title="3. Warum wir diese Daten erheben und auf welcher Rechtsgrundlage">
        <P>
          <B>Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO):{'\n'}</B>
          Kontodaten werden verarbeitet, um den Dienst bereitzustellen, für den Sie sich registriert haben.
        </P>
        <P>
          <B>Berechtigte Interessen (Art. 6 Abs. 1 lit. f DSGVO):{'\n'}</B>
          Arbeitssitzungs- und Standortdaten werden im Auftrag des beschäftigenden Unternehmens für das Arbeitskräftemanagement, die Vorbereitung der Lohnabrechnung und die Projektkalkulation verarbeitet. Das Unternehmen ist dafür verantwortlich, dass es für die Standortüberwachung seiner Beschäftigten über eine Rechtsgrundlage nach dem geltenden Arbeitsrecht verfügt (in Deutschland: § 26 BDSG oder eine Betriebsvereinbarung nach § 87 BetrVG) und dass es jede gesetzlich vorgeschriebene Beteiligung der Arbeitnehmervertretung durchgeführt hat (in Schweden: Verhandlung mit der Gewerkschaft nach §§ 11–14 des Mitbestimmungsgesetzes, MBL).
        </P>
        <P>
          <B>Rechtliche Verpflichtung (Art. 6 Abs. 1 lit. c DSGVO):{'\n'}</B>
          Arbeitszeitaufzeichnungen werden aufbewahrt, um Aufzeichnungs- und Aufbewahrungspflichten zur Arbeitszeit und zur Lohnabrechnung nach deutschem Recht zu erfüllen (§ 16 ArbZG, § 17 MiLoG, § 41 EStG).
        </P>
      </Section>

      <Section title="4. Standorterfassung im Hintergrund">
        <P>
          Die mobile App von Koordinate erfasst GPS-Standortdaten im Hintergrund, solange ein Beschäftigter in eine Arbeitssitzung eingecheckt ist. Standortdaten können also auch dann erfasst werden, wenn die App nicht aktiv auf dem Bildschirm geöffnet ist.
        </P>
        <P>
          Die Standorterfassung findet nur während aktiver Arbeitssitzungen statt. Beschäftigte werden in der App über diese Erfassung informiert, bevor die Standortberechtigung des Geräts angefragt wird. Die Standortdaten sind für den Arbeitgeber des Beschäftigten (Manager und Inhaber seines Unternehmens) sichtbar und werden ausschließlich für das Arbeitskräftemanagement verwendet.
        </P>

        <Sub>Automatisches Einchecken per Geofence</Sub>
        <P>
          In bestimmten Projekten können Manager automatisches Einchecken aktivieren. Dabei wird der Beschäftigte automatisch eingecheckt, wenn er sich einem Geofence-Radius um einen konfigurierten Einsatzort nähert (und noch nicht eingecheckt ist). Jeder Beschäftigte entscheidet selbst, ob er das automatische Einchecken einschaltet. Er kann es jederzeit in den App-Einstellungen ausschalten und stattdessen manuell einchecken, ohne dass ihm daraus Nachteile entstehen. Die Entscheidung wird mit Zeitstempel protokolliert. Die Rechtsgrundlage der Verarbeitung legt der Arbeitgeber fest (siehe Abschnitt 3); die Aktivierung durch den Beschäftigten ist eine zusätzliche Schutzmaßnahme.
        </P>
        <P>
          Die automatische Prüfung auf Einchecken erfolgt nur, solange die Standortberechtigung des Geräts aktiviert ist und der Beschäftigte mindestens einem Projekt mit automatischem Einchecken zugeordnet ist. Die App sendet erst dann Check-in-Daten, wenn sich das Gerät tatsächlich im Geofence befindet.
        </P>

        <P>
          Arbeitgeber, die Koordinate bei ihren Beschäftigten einsetzen, sind dafür verantwortlich, ihre Informationspflichten nach Art. 13 DSGVO gegenüber ihren Beschäftigten zu erfüllen, einschließlich des Hinweises auf die Standortüberwachung. Ein Muster für die Information der Beschäftigten finden Sie in unserem AVV unter koordinate.app/dpa.
        </P>
        <P>Rohe GPS-Standortdaten werden nach 90 Tagen automatisch gelöscht.</P>
      </Section>

      <Section title="5. Wie lange wir Ihre Daten speichern">
        <Li>GPS-Standortereignisse: werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Arbeitssitzungen (geleistete Stunden, einschließlich der Stunden pro Projekt): werden bis 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden, aufbewahrt, um die Dokumentation von Arbeitszeit und Lohnabrechnung zu unterstützen. Danach werden sie anonymisiert: Die Verknüpfung mit Name und Stundensatz des Beschäftigten wird entfernt</Li>
        <Li>Personenbezogene Mitarbeiterdaten: werden zusammen mit den Unternehmensdaten (siehe unten) gelöscht, auf berechtigtes Verlangen auch früher, sofern keine gesetzliche Aufbewahrungspflicht entgegensteht</Li>
        <Li>Abgelaufene Einladungen: werden 30 Tage nach Ablauf gelöscht</Li>
        <Li>Unternehmensdaten (Mitarbeiter, Projekte, Arbeitsaufzeichnungen, Fotos, Nachrichten und alle weiteren Daten eines Unternehmens): werden 90 Tage nach Ende des Abonnements gelöscht. Inhaber können unter {CONTACT_EMAIL} eine frühere Löschung verlangen. Kunden sollten die Aufzeichnungen, die sie aufbewahren müssen, vorher exportieren</Li>
        <Li>Backups: Gelöschte Daten können in verschlüsselten Backups unseres Hosting-Anbieters bis zu 90 Tage nach der Löschung verbleiben, bis diese Backups ablaufen</Li>
      </Section>

      <Section title="6. An wen wir Daten weitergeben">
        <P>Wir setzen die folgenden Drittanbieter (Unterauftragsverarbeiter) ein, um den Dienst zu betreiben:</P>
        <Li>Supabase (Datenbank, Authentifizierung und Dateispeicher) – Daten werden in der EU (Irland) gespeichert</Li>
        <Li>Stripe (Zahlungsabwicklung) – es gelten die eigenen DSGVO-Zusagen von Stripe</Li>
        <Li>Vercel (Web-Hosting) – verarbeitet Anfragedaten wie IP-Adressen, wenn Sie die Web-App nutzen</Li>
        <Li>Resend (Versand von Einladungs- und Konto-E-Mails) – erhält E-Mail-Adresse und Name des Empfängers; die Verarbeitung findet überwiegend in den USA statt</Li>
        <Li>Geoapify (Adresssuche, wenn Manager Projekte und Orte anlegen) – erhält die eingegebene Adresse und die IP-Adresse der Anfrage; Hosting in der EU</Li>
        <Li>Kartendarstellung – im Web werden Kartenbilder vom Kartendienst OpenFreeMap (tiles.openfreemap.org, betrieben von der Hyperknot Software Kft., Ungarn) geladen. Dieser verwendet keine Cookies und speichert in seinen Zugriffsprotokollen keine IP-Adressen. Auf einigen Manager-Seiten ist zusätzlich eine Google-Maps-Vorschau eingebettet. In der Android-App stammen die Karten von Google Maps, in der iOS-App von Apple Karten. Diese Anbieter erhalten technische Daten wie die IP-Adresse und den angezeigten Kartenausschnitt. Standortereignisse von Beschäftigten werden nicht an sie übermittelt.</Li>
        <P>Wir verkaufen keine personenbezogenen Daten an Dritte. Die vollständige Liste der Unterauftragsverarbeiter finden Sie in unserem AVV unter koordinate.app/dpa.</P>
      </Section>

      <Section title="7. Ihre Rechte nach der DSGVO">
        <P>Wenn Sie sich im Europäischen Wirtschaftsraum befinden, haben Sie die folgenden Rechte:</P>
        <Li>Auskunftsrecht (Art. 15) – eine Kopie Ihrer personenbezogenen Daten anfordern</Li>
        <Li>Recht auf Berichtigung (Art. 16) – unrichtige Daten korrigieren lassen</Li>
        <Li>Recht auf Löschung (Art. 17) – die Löschung Ihrer Daten verlangen („Recht auf Vergessenwerden“)</Li>
        <Li>Recht auf Datenübertragbarkeit (Art. 20) – Ihre Daten in einem maschinenlesbaren Format erhalten</Li>
        <Li>Widerspruchsrecht (Art. 21) – der Verarbeitung auf Grundlage berechtigter Interessen widersprechen</Li>
        <Li>Recht auf Einschränkung der Verarbeitung (Art. 18) – verlangen, dass wir die Nutzung Ihrer Daten einschränken</Li>
        <P>
          Um eines dieser Rechte auszuüben, kontaktieren Sie uns unter {CONTACT_EMAIL}. Wir antworten innerhalb von 30 Tagen.
        </P>
        <P>
          Sie haben außerdem das Recht, bei Ihrer nationalen Aufsichtsbehörde Beschwerde einzulegen (Art. 77 DSGVO):{'\n'}
          • Deutschland: Bundesbeauftragte für den Datenschutz und die Informationsfreiheit (BfDI) – https://www.bfdi.bund.de{'\n'}
          • Landesbehörde Berlin: Berliner Beauftragte für Datenschutz und Informationsfreiheit – https://www.datenschutz-berlin.de{'\n'}
          • Schweden: Integritetsskyddsmyndigheten (IMY) – https://www.imy.se, imy@imy.se{'\n'}
          Sie können sich bei der Aufsichtsbehörde des EU-Landes beschweren, in dem Sie wohnen oder arbeiten oder in dem der mutmaßliche Verstoß stattgefunden hat.
        </P>
      </Section>

      <Section title="8. Cookies und Web-Tracking">
        <P>
          Die Web-App von Koordinate verwendet ausschließlich technisch notwendige Cookies, die für die Anmeldung und die Sitzungsverwaltung erforderlich sind. Wir setzen keine Werbe- oder Analyse-Cookies ein. Für unbedingt erforderliche Cookies ist nach der ePrivacy-Richtlinie und § 25 TDDDG (früher TTDSG) kein Cookie-Banner nötig.
        </P>
      </Section>

      <Section title="9. Datensicherheit">
        <P>
          Wir setzen geeignete technische und organisatorische Maßnahmen (TOMs) zum Schutz personenbezogener Daten ein, darunter verschlüsselte Datenübertragung (TLS 1.2+), Row-Level-Security (RLS) auf allen Datenbanktabellen, gehashte Passwörter (bcrypt über Supabase Auth) und gerätebasierte Authentifizierungstoken für das Einchecken der Beschäftigten.
        </P>
      </Section>

      <Section title="10. Internationale Datenübermittlungen">
        <P>
          Unsere Datenbank und unser Dateispeicher befinden sich in der Europäischen Union (Irland). Einige der in Abschnitt 6 genannten Anbieter haben ihren Sitz außerhalb des EWR oder können technische Daten wie IP-Adressen dort verarbeiten. In diesen Fällen ist die Übermittlung durch den Auftragsverarbeitungsvertrag des Anbieters mit den EU-Standardvertragsklauseln und/oder durch die Zertifizierung des Anbieters nach dem EU-US Data Privacy Framework abgesichert. Standortdaten von Beschäftigten werden ausschließlich in der EU-Datenbank gespeichert.
        </P>
      </Section>

      <Section title="11. Auftragsverarbeitungsvertrag">
        <P>
          Unternehmen, die Koordinate zur Verarbeitung personenbezogener Daten ihrer Beschäftigten einsetzen, handeln als Verantwortliche. Koordinate handelt als Auftragsverarbeiter nach Art. 28 DSGVO. Unser Standard-Auftragsverarbeitungsvertrag, der Bestandteil der Nutzungsbedingungen ist, ist abrufbar unter{' '}
          <InlineLink href="/(guest)/dpa">koordinate.app/dpa</InlineLink>
          .
        </P>
      </Section>

      <Section title="12. Änderungen dieser Erklärung">
        <P>
          Wir können diese Datenschutzerklärung von Zeit zu Zeit aktualisieren. Über wesentliche Änderungen informieren wir Sie mindestens 14 Tage vor ihrem Inkrafttreten per E-Mail oder durch einen Hinweis in der App.
        </P>
      </Section>

      <Section title="13. Kontakt">
        <P>
          Bei Fragen zum Datenschutz oder zur Ausübung Ihrer Rechte:{'\n'}{CONTACT_EMAIL}{'\n'}koordinate.app
        </P>
      </Section>
    </LegalPage>
  );
}
