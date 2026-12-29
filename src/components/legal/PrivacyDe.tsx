import React from 'react';
import { LegalPage, Section, Sub, P, B, Li, InlineLink } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung der Datenschutzerklärung. Inhalt wie in app/(guest)/privacy.tsx. */
export default function PrivacyDe() {
  return (
    <LegalPage title="Datenschutzerklärung" updated="Stand: 28. Dezember 2026 (v2)">
      <P>
        Diese Datenschutzerklärung erklärt, wie Koordinate („wir“, „uns“) personenbezogene Daten erhebt, verwendet und schützt, wenn Sie unsere Plattform für das Arbeitskräftemanagement („der Dienst“) unter koordinate.app nutzen. Wir verarbeiten personenbezogene Daten nach der Datenschutz-Grundverordnung (DSGVO) und dem Bundesdatenschutzgesetz (BDSG).
      </P>

      <Section title="1. Verantwortlicher">
        <P>
          Koordinate (betrieben von Milos Bugaric, Einzelunternehmer) ist Verantwortlicher für die personenbezogenen Daten von Unternehmensinhabern und Managern, die sich für den Dienst registrieren.{'\n\n'}
          Für personenbezogene Daten von Beschäftigten, die im Auftrag eines Unternehmens verarbeitet werden, das Koordinate nutzt, ist das jeweilige Unternehmen der Verantwortliche. Koordinate handelt dann als Auftragsverarbeiter auf Grundlage eines Auftragsverarbeitungsvertrags (AVV). Unseren AVV finden Sie unter koordinate.app/dpa.
        </P>
        <P>
          Milos Bugaric, Koordinate{'\n'}Scharnweberstrasse 23, 12459 Berlin, Deutschland{'\n'}E-Mail: {CONTACT_EMAIL}{'\n'}Telefon: +49 176 41700099{'\n'}
          Weitere Angaben finden Sie im <InlineLink href="/(guest)/legal-notice">Impressum</InlineLink>.
        </P>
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
        <Li>Mitarbeiternummer (automatisch vergeben, zur Zuordnung in der Lohnabrechnung)</Li>
        <Li>Rolle und Beschäftigungsstatus im Unternehmen</Li>
        <Li>Profilbild (optional)</Li>
        <Li>Stundensätze und deren Gültigkeitsdaten</Li>

        <Sub>Arbeits- und Standortdaten (Beschäftigte)</Sub>
        <Li>Beginn und Ende von Arbeitssitzungen</Li>
        <Li>Pausen (Beginn und Ende jeder mit der Pausentaste genommenen Pause sowie die beim Auschecken eingetragene Pausenzeit)</Li>
        <Li>Zuordnungen zu Projekten und Einsatzorten</Li>
        <Li>Korrekturen (manuelle Zeitanpassungen)</Li>
        <Li>Art des Ein- und Auscheckens (manuell, automatisches Einchecken bei Ankunft, automatisches Auschecken nach Verlassen des letzten Einsatzorts)</Li>
        <Li>GPS-Standortereignisse, die während aktiver Arbeitssitzungen im Hintergrund erfasst werden</Li>
        <Li>Angaben zur Standortqualität (Genauigkeit, Quelle, Konfidenz, Vertrauenswert, Satellitenanzahl, Kennzeichen für lohnabrechnungstaugliche GPS-Qualität, Hinweis auf eine Fake-GPS-App)</Li>
        <Li>Gerätekennungen und Authentifizierungstoken (HMAC-signiert, für das sichere Einchecken und Übermitteln von Standorten)</Li>
        <Li>Zeitpunkt der letzten Geräteaktivität</Li>

        <Sub>Abwesenheiten (Beschäftigte)</Sub>
        <Li>Abwesenheitseinträge (Krankheit, Urlaub, Elternzeit, unbezahlter Urlaub)</Li>
        <Li>Stunden, Grund, Notizen und Genehmigungsstatus</Li>
        <Li>Wer den Eintrag geprüft hat</Li>

        <Sub>Kommunikationsdaten</Sub>
        <Li>Nachrichten in Projektdiskussionen (Text und Bilder)</Li>
        <Li>Absender, Zeitstempel, Projektzuordnung</Li>

        <Sub>Fotos und Bilder</Sub>
        <Li>Projektfotos, die Manager hochladen</Li>
        <Li>Bildanhänge in Projektdiskussionen</Li>
        <Li>Profilbilder</Li>

        <Sub>Nachweise von Entscheidungen und Bestätigungen</Sub>
        <Li>Automatisches Ein- und Auschecken: wann ein Beschäftigter es ein- oder ausgeschaltet hat und welche Fassung der Erläuterung angezeigt wurde</Li>
        <Li>Bestätigungen der Beschäftigtenhinweise zur Standorterfassung (Fassung, genannter Arbeitgeber, Zeitpunkt)</Li>
        <Li>Annahme der Nutzungsbedingungen und des AVV bei der Registrierung sowie die Anzeige der Datenschutzerklärung (Fassung, Zeitpunkt)</Li>

        <Sub>Zugriffsprotokoll</Sub>
        <Li>Welcher Inhaber oder Manager die Route eines Beschäftigten abgespielt hat und wann</Li>
        <Li>Änderungen an den Datenschutzeinstellungen des Unternehmens (zum Beispiel das Ein- oder Ausschalten der Routenwiedergabe)</Li>

        <Sub>Technische Protokolldaten</Sub>
        <Li>Unsere Hosting- und Anmeldedienstleister (Supabase, Vercel) speichern bei der Nutzung von App und Website IP-Adressen, Zeitpunkt und technische Anfragedaten in ihren Server-Protokollen</Li>
      </Section>

      <Section title="3. Warum wir diese Daten erheben und auf welcher Rechtsgrundlage">
        <P>
          <B>Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO):{'\n'}</B>
          Wenn Sie selbst Vertragspartner sind, verarbeiten wir die für die Bereitstellung des Dienstes erforderlichen Kontodaten.
        </P>
        <P>
          <B>Rechtliche Verpflichtung (Art. 6 Abs. 1 lit. c DSGVO):{'\n'}</B>
          Rechnungen und Abrechnungsunterlagen bewahren wir auf, soweit Steuer- und Handelsrecht dies verlangen (§ 147 AO, § 257 HGB).
        </P>
        <P>
          <B>Berechtigte Interessen (Art. 6 Abs. 1 lit. f DSGVO):{'\n'}</B>
          Wenn Sie einen Geschäftskunden vertreten, nutzen wir Ihre geschäftlichen Kontaktdaten zur Kontoverwaltung und zur Kommunikation mit befugten Ansprechpersonen. Wir speichern Nachweise über Vereinbarungen und Bestätigungen sowie technische Protokolle zur Sicherheit des Dienstes und zur Missbrauchserkennung. Sie können dieser Verarbeitung widersprechen (Abschnitt 7).
        </P>
        <P>
          <B>Daten von Beschäftigten (wir handeln als Auftragsverarbeiter):{'\n'}</B>
          Arbeitssitzungs-, Pausen-, Abwesenheits- und Standortdaten von Beschäftigten werden im Auftrag des beschäftigenden Unternehmens zur Arbeitszeiterfassung, für das Arbeitskräftemanagement, die Vorbereitung der Lohnabrechnung und die Projektkalkulation verarbeitet. Die Rechtsgrundlage bestimmt das Unternehmen als Verantwortlicher. Es ist dafür verantwortlich, dass eine Rechtsgrundlage besteht (in der Regel Art. 6 Abs. 1 lit. b, c oder f DSGVO; in Deutschland ist für die Einführung der Standorterfassung, wo ein Betriebsrat besteht, zusätzlich dessen Zustimmung nach § 87 Abs. 1 Nr. 6 BetrVG nötig), dass Aufzeichnungspflichten erfüllt werden (in Deutschland zum Beispiel die Pflicht zur Arbeitszeiterfassung nach § 3 Abs. 2 Nr. 1 ArbSchG laut Bundesarbeitsgericht, § 16 Abs. 2 ArbZG und § 17 MiLoG) und dass jede gesetzlich vorgeschriebene Beteiligung der Arbeitnehmervertretung durchgeführt wurde (in Schweden: Verhandlung mit der Gewerkschaft nach §§ 11–14 des Mitbestimmungsgesetzes, MBL).
        </P>
        <P>
          Krankmeldungen zeigen, dass ein Beschäftigter arbeitsunfähig war; das sind Gesundheitsdaten (Art. 9 DSGVO). Die App fragt bei Krankheit nicht nach einem Grund oder einer Diagnose. Der Arbeitgeber braucht dafür eine eigene Rechtsgrundlage (Art. 9 Abs. 2 lit. b DSGVO in Verbindung mit nationalem Recht).
        </P>
      </Section>

      <Section title="4. Standorterfassung im Hintergrund">
        <P>
          Die mobile App von Koordinate erfasst GPS-Standortdaten im Hintergrund, solange ein Beschäftigter in eine Arbeitssitzung eingecheckt ist. Standortdaten können also auch dann erfasst werden, wenn die App nicht aktiv auf dem Bildschirm geöffnet ist.
        </P>
        <P>
          Die Standorterfassung findet nur während aktiver Arbeitssitzungen statt und ruht während einer mit der Pausentaste gestarteten Pause. Beschäftigte werden in der App über diese Erfassung informiert, bevor die Standortberechtigung des Geräts angefragt wird. Die Standortdaten sind für den Arbeitgeber des Beschäftigten (Manager und Inhaber seines Unternehmens) sichtbar und werden ausschließlich für das Arbeitskräftemanagement verwendet. Punkte bleiben auf dem Handy des Beschäftigten, bis sie gesendet sind, danach höchstens 7 Tage, und werden beim Abmelden gelöscht; die App meldet nicht ab, solange Punkte oder Stunden noch nicht gesendet sind.
        </P>

        <Sub>Automatisches Einchecken (optional)</Sub>
        <P>
          Beschäftigte können das automatische Einchecken einschalten. Dann startet die App eine Arbeitssitzung, wenn das Gerät den Bereich (Geofence) eines für den Tag zugewiesenen Einsatzorts betritt, auch wenn die App nicht geöffnet ist. Dafür wird die Geofence-Funktion des Geräts genutzt. Beim Ankommen bestimmt das Gerät einmal den Standort (bis zu einer Minute lang), um zu bestätigen, dass der Beschäftigte vor Ort ist; dieser Standort wird als Check-in-Standort gespeichert. Sonst wird vor dem Einchecken nichts erfasst.
        </P>
        <P>
          Jeder Beschäftigte entscheidet selbst, ob er das automatische Einchecken einschaltet. Er kann es jederzeit in den App-Einstellungen ausschalten und stattdessen manuell einchecken, ohne dass ihm daraus Nachteile entstehen. Die Entscheidung wird mit Zeitstempel protokolliert. Die Rechtsgrundlage der Verarbeitung legt der Arbeitgeber fest (siehe Abschnitt 3); die Aktivierung durch den Beschäftigten ist eine zusätzliche Schutzmaßnahme.
        </P>
        <P>
          Die fortlaufende Standorterfassung im Hintergrund ist auf die Arbeitssitzung beschränkt (vom automatischen oder manuellen Einchecken bis zum Auschecken), und GPS-Standortereignisse werden nach 90 Tagen gelöscht.
        </P>

        <Sub>Automatisches Auschecken (optional)</Sub>
        <P>
          Beschäftigte können auch das automatische Auschecken einschalten. Solange sie eingecheckt sind, erkennt die App dann, wann sie den letzten Einsatzort ihrer Tagesliste verlassen, und checkt sie etwa 5 Minuten später mit der Uhrzeit des Verlassens aus. Es gelten dieselben Regeln wie beim automatischen Einchecken: Es ist freiwillig, kann jederzeit ausgeschaltet werden, und die Entscheidung wird mit Zeitstempel protokolliert.
        </P>

        <Sub>Wer Standortdaten sehen kann</Sub>
        <P>
          Inhaber und Manager des Unternehmens des Beschäftigten sehen nur Standortpunkte, die während einer Arbeitssitzung erfasst wurden. Sie sehen die aktuelle Position und die Punkte der letzten 12 Stunden, zum Beispiel auf der Live-Karte, sowie Ankunft und Abfahrt an den Einsatzorten. Ältere Routenpunkte sind nur sichtbar, wenn die Routenwiedergabe eingeschaltet ist. Die Routenwiedergabe ist standardmäßig ausgeschaltet und kann nur vom Inhaber des Unternehmens eingeschaltet werden. Jedes Abspielen einer Route in der App wird in einem Zugriffsprotokoll festgehalten, das der Inhaber des Unternehmens einsehen kann.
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
        <Li>Zugriffsprotokoll: wird nach 12 Monaten gelöscht</Li>
        <Li>Nachweise über angenommene Bedingungen, Bestätigungen und Entscheidungen: werden aufbewahrt, solange das Nutzerkonto besteht, und mit ihm gelöscht</Li>
        <Li>Technische Server-Protokolle: werden von den Hosting-Anbietern für die in deren Bedingungen festgelegte Dauer gespeichert</Li>
        <Li>Rechnungen und Abrechnungsunterlagen: für die nach Steuer- und Handelsrecht vorgeschriebenen Fristen (§ 147 AO, § 257 HGB)</Li>
        <Li>Wir löschen Unternehmensdaten einschließlich Arbeitsaufzeichnungen, Fotos und Nachrichten 90 Tage nach Ende des Abonnements, sofern keine kürzere Frist gilt. Inhaber können unter {CONTACT_EMAIL} die Rückgabe oder frühere Löschung verlangen oder für den Export eine kostenpflichtige Verlängerung von bis zu sechs Monaten gemäß Abschnitt 11 des AVV vereinbaren.</Li>
        <Li>Backups: Gelöschte Daten können in verschlüsselten Backups unseres Hosting-Anbieters (Supabase) bis zu 90 Tage nach der Löschung verbleiben. Diese Backups sind nur für die Notfallwiederherstellung zugänglich</Li>
      </Section>

      <Section title="6. An wen wir Daten weitergeben">
        <P>Wir setzen die folgenden Dienstleister (Unterauftragsverarbeiter) ein, um den Dienst zu betreiben:</P>
        <Li>Supabase (Datenbank, Authentifizierung und Dateispeicher) – Daten werden in der EU (Irland) gespeichert; der Anbieter hat seinen Sitz in den USA (siehe Abschnitt 10)</Li>
        <Li>Stripe (Zahlungsabwicklung) – es gelten die eigenen DSGVO-Zusagen von Stripe</Li>
        <Li>Vercel (Web-Hosting) – verarbeitet Anfragedaten wie IP-Adressen, wenn Sie die Web-App nutzen</Li>
        <Li>Resend (Versand von Konto-E-Mails: Bestätigung der Registrierung, Zurücksetzen des Passworts und Hinweise, wenn Passwort oder E-Mail-Adresse geändert wurden) – erhält die E-Mail-Adresse des Empfängers; die Verarbeitung findet überwiegend in den USA statt</Li>
        <Li>Geoapify (Adresssuche, wenn Manager Projekte und Orte anlegen) – erhält die eingegebene Adresse und die IP-Adresse der Anfrage; Hosting in der EU</Li>
        <Li>Kartendarstellung – im Web werden Kartenbilder vom Kartendienst OpenFreeMap (tiles.openfreemap.org, betrieben von der Hyperknot Software Kft., Ungarn) geladen. Dieser verwendet keine Cookies und speichert in seinen Zugriffsprotokollen keine IP-Adressen. In der Android-App stammen die Karten von Google Maps, in der iOS-App von Apple Karten. Diese Anbieter erhalten technische Daten wie die IP-Adresse und den angezeigten Kartenausschnitt. Standortereignisse von Beschäftigten werden nicht an sie übermittelt.</Li>
        <P>Wir verkaufen keine personenbezogenen Daten an Dritte. Die vollständige Liste der Unterauftragsverarbeiter finden Sie in unserem AVV unter koordinate.app/dpa.</P>
      </Section>

      <Section title="7. Ihre Rechte nach der DSGVO">
        <P>Sie haben die folgenden Rechte:</P>
        <Li>Auskunftsrecht (Art. 15) – eine Kopie Ihrer personenbezogenen Daten anfordern</Li>
        <Li>Recht auf Berichtigung (Art. 16) – unrichtige Daten korrigieren lassen</Li>
        <Li>Recht auf Löschung (Art. 17) – die Löschung Ihrer Daten verlangen</Li>
        <Li>Recht auf Einschränkung der Verarbeitung (Art. 18) – verlangen, dass wir die Nutzung Ihrer Daten einschränken</Li>
        <Li>Recht auf Datenübertragbarkeit (Art. 20) – Ihre Daten in einem maschinenlesbaren Format erhalten</Li>
        <Li>Widerspruchsrecht (Art. 21) – der Verarbeitung auf Grundlage berechtigter Interessen widersprechen</Li>
        <Li>Recht auf Widerruf einer Einwilligung (Art. 7 Abs. 3) – beruht eine Verarbeitung auf Ihrer Einwilligung, können Sie sie jederzeit widerrufen; die bis dahin erfolgte Verarbeitung bleibt rechtmäßig</Li>
        <P>
          Um eines dieser Rechte auszuüben, kontaktieren Sie uns unter {CONTACT_EMAIL}. Wir antworten unverzüglich, spätestens innerhalb eines Monats (Art. 12 Abs. 3 DSGVO).
        </P>
        <P>
          Wenn Sie Beschäftigter sind, ist Ihr Arbeitgeber der Verantwortliche für Ihre Arbeits- und Standortdaten. Bitte richten Sie Anfragen zu diesen Daten zuerst an Ihren Arbeitgeber. Wenn Sie sie an uns senden, leiten wir sie an Ihren Arbeitgeber weiter und unterstützen ihn bei der Antwort.
        </P>
        <P>
          Wir treffen keine ausschließlich automatisierten Entscheidungen, die Ihnen gegenüber rechtliche Wirkung entfalten oder Sie in ähnlicher Weise erheblich beeinträchtigen (Art. 22 DSGVO). Angaben wie der Vertrauenswert der GPS-Qualität werden dem Arbeitgeber nur zur Information angezeigt.
        </P>
        <P>
          Die Angabe der Kontodaten ist für den Abschluss und die Durchführung des Vertrags erforderlich; ohne sie können wir den Dienst nicht bereitstellen.
        </P>
        <P>
          Sie haben außerdem das Recht, sich bei einer Aufsichtsbehörde zu beschweren (Art. 77 DSGVO). Für uns zuständig ist:{'\n'}
          • Berliner Beauftragte für Datenschutz und Informationsfreiheit – https://www.datenschutz-berlin.de{'\n'}
          Für Personen in Schweden:{'\n'}
          • Integritetsskyddsmyndigheten (IMY) – https://www.imy.se, imy@imy.se{'\n'}
          Sie können sich bei der Aufsichtsbehörde des EU-Landes beschweren, in dem Sie wohnen oder arbeiten oder in dem der mutmaßliche Verstoß stattgefunden hat.
        </P>
      </Section>

      <Section title="8. Cookies und Web-Tracking">
        <P>
          Die Web-App von Koordinate speichert im lokalen Speicher Ihres Browsers nur, was sie braucht: Ihre Anmeldesitzung, einen Geräteschlüssel für das sichere Einchecken und Ihre Spracheinstellung. Wir setzen keine Werbe- oder Analyse-Cookies und kein Tracking ein. Für Speicherungen, die für einen von Ihnen gewünschten Dienst unbedingt erforderlich sind, ist nach § 25 Abs. 2 Nr. 2 TDDDG keine Einwilligung nötig.
        </P>
      </Section>

      <Section title="9. Datensicherheit">
        <P>
          Wir setzen geeignete technische und organisatorische Maßnahmen (TOMs) zum Schutz personenbezogener Daten ein, darunter verschlüsselte Datenübertragung (TLS 1.2+), Row-Level-Security (RLS) auf allen Datenbanktabellen, gehashte Passwörter (bcrypt über Supabase Auth), gerätebasierte Authentifizierungstoken für das Einchecken der Beschäftigten, eine Datenbankregel, die außerhalb von Arbeitssitzungen erfasste Standortpunkte verbirgt, und ein Zugriffsprotokoll über das Abspielen von Routen in der App.
        </P>
      </Section>

      <Section title="10. Internationale Datenübermittlungen">
        <P>
          Unsere Datenbank und unser Dateispeicher befinden sich in der Europäischen Union (Irland). Supabase ist ein US-Unternehmen; seine Mitarbeiter oder Systeme können für Support und Betrieb von außerhalb des EWR auf Daten zugreifen. Dies ist durch den Auftragsverarbeitungsvertrag von Supabase mit den EU-Standardvertragsklauseln abgesichert. Einige der weiteren in Abschnitt 6 genannten Anbieter haben ihren Sitz außerhalb des EWR oder können technische Daten wie IP-Adressen dort verarbeiten. In diesen Fällen ist die Übermittlung durch den Auftragsverarbeitungsvertrag des Anbieters mit den EU-Standardvertragsklauseln und/oder durch die Zertifizierung des Anbieters nach dem EU-US Data Privacy Framework abgesichert. Standortdaten von Beschäftigten werden ausschließlich in der EU-Datenbank gespeichert.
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
