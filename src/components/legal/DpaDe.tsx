import React from 'react';
import { LegalPage, Section, Sub, P, B, Li, NumLi, Table, NoticeBox } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung des Auftragsverarbeitungsvertrags. Inhalt wie in app/(guest)/dpa.tsx. */
export default function DpaDe() {
  return (
    <LegalPage
      title="Auftragsverarbeitungsvertrag"
      subtitle="Gemäß Art. 28 DSGVO – zwischen Koordinate (Auftragsverarbeiter) und dem Kunden (Verantwortlicher)"
      updated="Stand: 30. November 2026"
    >
      <P>
        Dieser Auftragsverarbeitungsvertrag („AVV“) wird zwischen dem Unternehmen oder der Einzelperson, die sich für den Dienst Koordinate registriert („Verantwortlicher“ oder „Kunde“), und Milos Bugaric, Einzelunternehmer, handelnd unter Koordinate, Scharnweberstrasse 23, 12459 Berlin, Deutschland („Auftragsverarbeiter“) geschlossen. Dieser AVV ist Bestandteil der Nutzungsbedingungen von Koordinate und gilt mit der Erstellung eines Kontos durch den Kunden als angenommen.
      </P>

      <Section title="1. Gegenstand und Dauer">
        <P>
          Der Auftragsverarbeiter stellt dem Verantwortlichen eine cloudbasierte Plattform für das Arbeitskräftemanagement („der Dienst“) zur Verfügung. Dabei verarbeitet der Auftragsverarbeiter im Auftrag des Verantwortlichen personenbezogene Daten von dessen Beschäftigten und Managern.
        </P>
        <P>
          Dieser AVV gilt für die Dauer des Dienstleistungsvertrags und endet automatisch mit der Löschung des Kontos des Verantwortlichen oder dem Ablauf der Nutzungsbedingungen.
        </P>
      </Section>

      <Section title="2. Art und Zweck der Verarbeitung">
        <P>Der Auftragsverarbeiter verarbeitet personenbezogene Daten im Auftrag des Verantwortlichen zu den folgenden Zwecken:</P>
        <Li>Authentifizierung und Kontoverwaltung der Beschäftigten und Manager des Verantwortlichen</Li>
        <Li>Erfassung und Speicherung von Beginn und Ende von Arbeitssitzungen</Li>
        <Li>Erfassung und Speicherung von GPS-Standortereignissen der Beschäftigten während aktiver Arbeitssitzungen</Li>
        <Li>Zuordnung von Beschäftigten zu Projekten und Einsatzorten</Li>
        <Li>Erstellung von Berichten zur Lohnabrechnung und Projektkalkulation</Li>
        <Li>Versand von Einladungs-E-Mails an Beschäftigte im Auftrag des Verantwortlichen</Li>
        <Li>Speicherung von Profildaten (Name, E-Mail, Profilbild) für die Konten der Beschäftigten</Li>
      </Section>

      <Section title="3. Kategorien betroffener Personen">
        <P>Die verarbeiteten personenbezogenen Daten betreffen die folgenden Kategorien betroffener Personen:</P>
        <Li>Beschäftigte und Mitarbeiter im Außendienst des Verantwortlichen, die die mobile App von Koordinate nutzen</Li>
        <Li>Manager und Administratoren des Verantwortlichen, die die Webplattform von Koordinate nutzen</Li>
        <Li>Kontoinhaber des Verantwortlichen</Li>
      </Section>

      <Section title="4. Kategorien personenbezogener Daten">
        <P>Die folgenden Kategorien personenbezogener Daten werden verarbeitet:</P>
        <Li>Identitätsdaten: vollständiger Name, E-Mail-Adresse, Telefonnummer (optional), Profilbild (optional)</Li>
        <Li>Authentifizierungsdaten: gehashte Passwörter, Gerätekennungen, Sitzungstoken</Li>
        <Li>Arbeitsdaten: Zeitstempel von Arbeitssitzungen, Zuordnungen zu Projekten und Einsatzorten, Korrekturdatensätze</Li>
        <Li>Standortdaten: GPS-Koordinaten, die während aktiver Arbeitssitzungen im Hintergrund erfasst werden</Li>
        <Li>Abrechnungsdaten (nur Verantwortlicher): Stripe-Kunden-ID, Abonnementkennungen – werden nicht mit Beschäftigten geteilt</Li>
      </Section>

      <Section title="5. Pflichten des Auftragsverarbeiters (Koordinate)">
        <P>Der Auftragsverarbeiter verpflichtet sich,</P>
        <NumLi n="5.1">personenbezogene Daten nur auf dokumentierte Weisung des Verantwortlichen zu verarbeiten, es sei denn, er ist nach Unionsrecht oder nationalem Recht dazu verpflichtet.</NumLi>
        <NumLi n="5.2">zu gewährleisten, dass die zur Verarbeitung personenbezogener Daten befugten Personen zur Vertraulichkeit verpflichtet sind oder einer angemessenen gesetzlichen Verschwiegenheitspflicht unterliegen.</NumLi>
        <NumLi n="5.3">alle nach Art. 32 DSGVO erforderlichen technischen und organisatorischen Maßnahmen umzusetzen (siehe Abschnitt 9).</NumLi>
        <NumLi n="5.4">die in Abschnitt 8 genannten Bedingungen für die Inanspruchnahme von Unterauftragsverarbeitern einzuhalten.</NumLi>
        <NumLi n="5.5">den Verantwortlichen unter Berücksichtigung der Art der Verarbeitung bei der Beantwortung von Anträgen betroffener Personen zur Wahrnehmung ihrer Rechte nach der DSGVO (Art. 15–22) zu unterstützen.</NumLi>
        <NumLi n="5.6">den Verantwortlichen unter Berücksichtigung der Art der Verarbeitung und der ihm zur Verfügung stehenden Informationen bei der Einhaltung der Pflichten nach Art. 32–36 DSGVO (Sicherheit, Meldung von Verletzungen, Datenschutz-Folgenabschätzung) zu unterstützen.</NumLi>
        <NumLi n="5.7">nach Wahl des Verantwortlichen nach Abschluss der Erbringung der Leistungen alle personenbezogenen Daten zu löschen oder zurückzugeben und vorhandene Kopien zu löschen, sofern nicht nach Unionsrecht oder nationalem Recht eine Pflicht zur Speicherung besteht.</NumLi>
        <NumLi n="5.8">dem Verantwortlichen alle erforderlichen Informationen zum Nachweis der Einhaltung der in Art. 28 DSGVO niedergelegten Pflichten zur Verfügung zu stellen.</NumLi>
      </Section>

      <Section title="6. Pflichten des Verantwortlichen (Kunde)">
        <P>Der Verantwortliche verpflichtet sich,</P>
        <NumLi n="6.1">sicherzustellen, dass für die Verarbeitung von Standort- und Arbeitsdaten der Beschäftigten eine Rechtsgrundlage nach Art. 6 DSGVO besteht und, in Deutschland, nach § 26 BDSG oder einer Betriebsvereinbarung nach § 87 BetrVG.</NumLi>
        <NumLi n="6.2">die Beschäftigten vor dem Einsatz der App über die Nutzung von Koordinate und die Art der Standortüberwachung zu informieren (Informationspflicht nach Art. 13 DSGVO). Ein Muster für die Information der Beschäftigten enthält Anlage A dieses AVV.</NumLi>
        <NumLi n="6.3">den Auftragsverarbeiter nur zu Verarbeitungen anzuweisen, die dem geltenden Recht entsprechen.</NumLi>
        <NumLi n="6.4">den Auftragsverarbeiter unverzüglich zu informieren, wenn eine Weisung nach Auffassung des Verantwortlichen gegen geltendes Recht verstößt.</NumLi>
      </Section>

      <Section title="7. Rechte betroffener Personen">
        <P>
          Wendet sich eine betroffene Person mit einem Antrag zur Ausübung ihrer Rechte (Auskunft, Löschung, Einschränkung, Übertragbarkeit, Widerspruch) unmittelbar an Koordinate, leiten wir diesen unverzüglich an den Verantwortlichen weiter. Der Verantwortliche bleibt für die Beantwortung solcher Anträge verantwortlich.
        </P>
        <P>
          Bei betroffenen Personen, deren Daten ausschließlich im Rahmen des Kontos des Verantwortlichen verarbeitet werden (d. h. Beschäftigte), sollten Anträge zunächst an den Verantwortlichen (das beschäftigende Unternehmen) gerichtet werden. Koordinate unterstützt den Verantwortlichen bei der Erfüllung solcher Anträge in angemessenem technischem Umfang.
        </P>
        <P>
          Betroffene Personen können sich auch direkt unter {CONTACT_EMAIL} an Koordinate wenden, wenn sie ihren Arbeitgeber nicht erreichen können.
        </P>
      </Section>

      <Section title="8. Unterauftragsverarbeiter">
        <P>
          Der Verantwortliche erteilt dem Auftragsverarbeiter hiermit die allgemeine Genehmigung, Unterauftragsverarbeiter einzusetzen. Der Auftragsverarbeiter informiert den Verantwortlichen über jede Änderung (Hinzufügung oder Ersetzung von Unterauftragsverarbeitern) mit angemessener Frist und gibt ihm die Möglichkeit, Einspruch zu erheben.
        </P>
        <P>Derzeit werden die folgenden Unterauftragsverarbeiter eingesetzt:</P>

        <Table
          flex={[1.2, 1.5, 1]}
          head={['Unterauftragsverarbeiter', 'Zweck', 'Standort']}
          rows={[
            ['Supabase Pte. Ltd.', 'Datenbank, Authentifizierung, Dateispeicher', 'EU (Irland)'],
            ['Stripe Payments Europe, Ltd. / Stripe, Inc.', 'Zahlungsabwicklung (nur Abrechnung des Verantwortlichen)', 'EU und USA (Data Privacy Framework, Standardvertragsklauseln)'],
            ['Vercel Inc.', 'Hosting der Webanwendung', 'Globales Edge-Netzwerk (Standardvertragsklauseln)'],
            ['Resend', 'Transaktionale Einladungs- und Konto-E-Mails', 'USA (Standardvertragsklauseln)'],
            ['Geoapify', 'Adresssuche (Geokodierung) für Manager', 'EU'],
            ['OpenFreeMap (Hyperknot Software Kft.)', 'Kartenbilder im Web-Dashboard (es werden keine Standortereignisse von Beschäftigten übermittelt)', 'Ungarn (EU); Cloudflare CDN'],
            ['Google LLC', 'Kartendarstellung in der Android-App; eingebettete Kartenvorschau auf Manager-Seiten', 'Globale Infrastruktur'],
            ['Apple Inc.', 'Kartendarstellung in der iOS-App', 'Globale Infrastruktur'],
          ]}
        />

        <P>
          Alle Unterauftragsverarbeiter sind durch Auftragsverarbeitungsverträge gebunden, die Pflichten auferlegen, die denen dieses AVV gleichwertig sind. Findet eine Verarbeitung außerhalb des EWR statt, ist die Übermittlung durch EU-Standardvertragsklauseln und/oder das EU-US Data Privacy Framework abgesichert. Standortdaten von Beschäftigten werden ausschließlich in der EU-Datenbank gespeichert.
        </P>
      </Section>

      <Section title="9. Technische und organisatorische Maßnahmen (Art. 32 DSGVO)">
        <P>Der Auftragsverarbeiter setzt die folgenden Maßnahmen um, um ein angemessenes Sicherheitsniveau zu gewährleisten:</P>

        <Sub>Vertraulichkeit</Sub>
        <Li>Alle Datenübertragungen erfolgen mit TLS 1.2 oder höher verschlüsselt</Li>
        <Li>Passwörter werden mit bcrypt gehasht (über Supabase Auth); Klartext-Passwörter werden niemals gespeichert</Li>
        <Li>Row-Level-Security-Richtlinien (RLS) stellen sicher, dass jedes Unternehmen nur auf seine eigenen Daten zugreifen kann</Li>
        <Li>Das Einchecken der Beschäftigten verwendet gerätegebundene Authentifizierungstoken, um Identitätsmissbrauch zu verhindern</Li>
        <Li>Der Datenbankzugriff ist auf autorisierte Dienstkonten beschränkt</Li>

        <Sub>Integrität</Sub>
        <Li>Fremdschlüssel- und Eindeutigkeitsbeschränkungen auf Datenbankebene verhindern Datenbeschädigungen</Li>
        <Li>Alle API-Endpunkte sind authentifiziert; nicht authentifizierte Anfragen werden abgelehnt</Li>

        <Sub>Verfügbarkeit</Sub>
        <Li>Der Dienst wird auf der Infrastruktur von Supabase und Vercel mit hochverfügbaren Service-Level-Zusagen betrieben</Li>
        <Li>Der Infrastrukturanbieter erstellt regelmäßig automatisierte Datenbank-Backups</Li>

        <Sub>Datenminimierung</Sub>
        <Li>Standortdaten werden nur während aktiver Arbeitssitzungen erfasst (nicht rund um die Uhr)</Li>
        <Li>Rohe GPS-Daten werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Beschäftigte können einem Unternehmen nur über eine ausdrückliche Einladung hinzugefügt werden</Li>
      </Section>

      <Section title="10. Verletzungen des Schutzes personenbezogener Daten">
        <P>
          Im Fall einer Verletzung des Schutzes personenbezogener Daten im Sinne von Art. 4 Nr. 12 DSGVO informiert der Auftragsverarbeiter den Verantwortlichen unverzüglich und, soweit möglich, spätestens 72 Stunden, nachdem ihm die Verletzung bekannt geworden ist. Die Mitteilung enthält:
        </P>
        <Li>eine Beschreibung der Art der Verletzung, einschließlich der Kategorien und der ungefähren Zahl der betroffenen Personen und Datensätze</Li>
        <Li>Name und Kontaktdaten der Anlaufstelle für den Datenschutz</Li>
        <Li>eine Beschreibung der wahrscheinlichen Folgen der Verletzung</Li>
        <Li>eine Beschreibung der ergriffenen oder vorgeschlagenen Maßnahmen zur Behebung der Verletzung</Li>
        <P>
          Der Verantwortliche bleibt dafür verantwortlich, die zuständige Aufsichtsbehörde (z. B. den BfDI oder die zuständige Landesbehörde in Deutschland) und die betroffenen Personen zu benachrichtigen, soweit dies nach Art. 33 und 34 DSGVO erforderlich ist.
        </P>
      </Section>

      <Section title="11. Löschung und Rückgabe von Daten">
        <P>
          Während der Vertragslaufzeit:
        </P>
        <Li>GPS-Standortereignisse werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Arbeitssitzungen (geleistete Stunden, einschließlich der Stunden pro Projekt) werden bis 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden, aufbewahrt und danach anonymisiert, indem die Verknüpfung mit dem Beschäftigten und dessen Stundensatz entfernt wird</Li>
        <P>
          Nach Ende des Vertrags:
        </P>
        <Li>Der Auftragsverarbeiter löscht alle personenbezogenen Daten des Verantwortlichen (Beschäftigte, Manager, Arbeitsaufzeichnungen, Fotos, Nachrichten und zugehörige Kontodaten) 90 Tage nach Vertragsende oder auf schriftliches Verlangen des Verantwortlichen früher</Li>
        <Li>In diesem Zeitraum kann der Verantwortliche seine Daten mit den Berichten und Exporten der App exportieren</Li>
        <Li>Gelöschte Daten können in verschlüsselten Backups des Infrastrukturanbieters verbleiben, bis diese Backups ablaufen</Li>
        <P>
          Der Auftragsverarbeiter fungiert nicht als Archiv für gesetzliche Aufbewahrungsfristen. Der Verantwortliche ist dafür verantwortlich, die Aufzeichnungen, die er aufbewahren muss (zum Beispiel zu Arbeitszeit und Lohnabrechnung), zu exportieren und aufzubewahren, bevor die Daten gelöscht werden.
        </P>
        <P>Der Verantwortliche kann unter {CONTACT_EMAIL} eine Bestätigung der Löschung anfordern.</P>
      </Section>

      <Section title="12. Kontrollrechte">
        <P>
          Der Verantwortliche ist berechtigt, die Einhaltung dieses AVV zu überprüfen. Der Auftragsverarbeiter stellt alle Informationen zur Verfügung, die zum Nachweis der Einhaltung vernünftigerweise erforderlich sind. Wird eine Vor-Ort-Prüfung verlangt, muss der Verantwortliche diese mindestens 30 Tage im Voraus ankündigen und die damit verbundenen Kosten tragen. Der Auftragsverarbeiter kann Prüfanfragen durch die Vorlage einschlägiger Zertifizierungen oder Prüfberichte Dritter erfüllen, soweit vorhanden.
        </P>
      </Section>

      <Section title="13. Anwendbares Recht">
        <P>
          Dieser AVV unterliegt dem Recht der Bundesrepublik Deutschland. Für Streitigkeiten aus diesem AVV sind die Gerichte in Berlin, Deutschland, zuständig.
        </P>
      </Section>

      <Section title="Anlage A – Muster für die Information der Beschäftigten">
        <P>
          Das folgende Muster ist eine Informationsschrift, die Verantwortliche (Arbeitgeber) ihren Beschäftigten vor dem Einsatz der Koordinate-App zur Erfüllung der Pflichten aus Art. 13 DSGVO zur Verfügung stellen sollten. Sie können den Text auf Ihr Briefpapier übertragen und anpassen.
        </P>

        <NoticeBox title="INFORMATION ZUR VERARBEITUNG PERSONENBEZOGENER DATEN – APP FÜR DAS ARBEITSKRÄFTEMANAGEMENT (KOORDINATE)">
          {'\n'}Sehr geehrte/r [Name der/des Beschäftigten],{'\n\n'}
          im Rahmen unseres Arbeitskräftemanagements nutzt unser Unternehmen die App Koordinate (koordinate.app), um Arbeitseinsätze zu verwalten, Arbeitszeiten zu erfassen und den Standort der Beschäftigten während der Arbeitssitzungen einzusehen.{'\n\n'}
          <B>Welche Daten erhoben werden:{'\n'}</B>
          • Ihr Name, Ihre E-Mail-Adresse und Ihre Profilangaben{'\n'}
          • Beginn und Ende Ihrer Arbeitssitzungen{'\n'}
          • Ihr GPS-Standort während aktiver Arbeitssitzungen (Standorterfassung im Hintergrund){'\n\n'}
          <B>Zweck:{'\n'}</B>
          Diese Daten werden für das Arbeitskräftemanagement, die Lohnabrechnung und die Projektkalkulation verwendet. Ihr Standort wird nur erfasst, solange Sie in eine Arbeitssitzung eingecheckt sind.{'\n\n'}
          <B>Rechtsgrundlage:{'\n'}</B>
          Die Verarbeitung beruht auf unserem berechtigten Interesse an der Steuerung des Arbeitsbetriebs (Art. 6 Abs. 1 lit. f DSGVO) sowie auf der Erfüllung arbeits- und buchhaltungsrechtlicher Pflichten.{'\n\n'}
          <B>Auftragsverarbeiter:{'\n'}</B>
          Koordinate (Milos Bugaric, Einzelunternehmer), Scharnweberstrasse 23, 12459 Berlin – info@koordinate.app{'\n\n'}
          <B>Speicherdauer:{'\n'}</B>
          GPS-Standortdaten werden nach 90 Tagen gelöscht. Arbeitszeitaufzeichnungen werden bis 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden, aufbewahrt und danach anonymisiert.{'\n\n'}
          <B>Ihre Rechte:{'\n'}</B>
          Sie haben das Recht auf Auskunft, Berichtigung und Löschung Ihrer personenbezogenen Daten. Wenden Sie sich an [Ansprechperson Personal in Ihrem Unternehmen] oder an info@koordinate.app. Sie können sich außerdem bei der Datenschutzaufsichtsbehörde in Ihrem Land beschweren.{'\n\n'}
          [Name des Unternehmens]{'\n'}
          [Datum]
        </NoticeBox>
      </Section>
    </LegalPage>
  );
}
