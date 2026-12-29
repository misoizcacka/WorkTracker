import React from 'react';
import { LegalPage, Section, Sub, P, B, Li, NumLi, Table, NoticeBox } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung des Auftragsverarbeitungsvertrags. Inhalt wie in app/(guest)/dpa.tsx. */
export default function DpaDe() {
  return (
    <LegalPage
      title="Auftragsverarbeitungsvertrag"
      subtitle="Gemäß Art. 28 DSGVO – zwischen Koordinate (Auftragsverarbeiter) und dem Kunden (Verantwortlicher)"
      updated="Stand: 28. Dezember 2026 (v2)"
    >
      <P>
        Dieser Auftragsverarbeitungsvertrag („AVV“) wird zwischen dem Unternehmen oder der Einzelperson, die sich für den Dienst Koordinate registriert („Verantwortlicher“ oder „Kunde“), und Milos Bugaric, Einzelunternehmer, handelnd unter Koordinate, Scharnweberstrasse 23, 12459 Berlin, Deutschland („Auftragsverarbeiter“) geschlossen. Dieser AVV ist Bestandteil der Nutzungsbedingungen von Koordinate und gilt mit der Erstellung eines Kontos durch den Kunden als angenommen.
      </P>

      <Section title="1. Gegenstand und Dauer">
        <P>
          Der Auftragsverarbeiter stellt dem Verantwortlichen eine cloudbasierte Plattform für das Arbeitskräftemanagement („der Dienst“) zur Verfügung. Dabei verarbeitet der Auftragsverarbeiter im Auftrag des Verantwortlichen personenbezogene Daten von dessen Beschäftigten und Managern.
        </P>
        <P>
          Dieser AVV gilt für die Dauer des Dienstleistungsvertrags. Seine Schutzpflichten und sonstigen Verpflichtungen gelten nach Vertragsende oder Kontolöschung fort, solange der Auftragsverarbeiter personenbezogene Daten im Auftrag des Verantwortlichen vorhält, einschließlich Sicherungskopien.
        </P>
      </Section>

      <Section title="2. Art und Zweck der Verarbeitung">
        <P>Der Auftragsverarbeiter verarbeitet personenbezogene Daten im Auftrag des Verantwortlichen zu den folgenden Zwecken:</P>
        <Li>Authentifizierung und Kontoverwaltung der Beschäftigten und Manager des Verantwortlichen</Li>
        <Li>Erfassung und Speicherung von Beginn und Ende von Arbeitssitzungen</Li>
        <Li>Erfassung von GPS-Ereignissen während aktiver Arbeitssitzungen und bei aktiviertem automatischem Einchecken Verarbeitung einer Standortmessung zur Bestätigung der Ankunft vor Sitzungsbeginn</Li>
        <Li>Zuordnung von Beschäftigten zu Projekten und Einsatzorten</Li>
        <Li>Erstellung von Berichten zur Lohnabrechnung und Projektkalkulation</Li>
        <Li>Speicherung von Profildaten (Name, E-Mail, Profilbild) für die Konten der Beschäftigten</Li>
        <Li>Führung eines Zugriffsprotokolls darüber, wer die Route eines Beschäftigten abgespielt hat, und über Änderungen an den Datenschutzeinstellungen des Verantwortlichen</Li>
      </Section>

      <Section title="3. Kategorien betroffener Personen">
        <P>Die verarbeiteten personenbezogenen Daten betreffen die folgenden Kategorien betroffener Personen:</P>
        <Li>Beschäftigte und Mitarbeiter im Außendienst des Verantwortlichen, die die mobile App von Koordinate nutzen</Li>
        <Li>Manager und Administratoren des Verantwortlichen, die die Webplattform von Koordinate nutzen</Li>
        <Li>Kontoinhaber des Verantwortlichen</Li>
      </Section>

      <Section title="4. Kategorien personenbezogener Daten">
        <P>Die folgenden Kategorien personenbezogener Daten werden verarbeitet:</P>
        
        <Sub>Identitäts- und Basisdaten</Sub>
        <Li>Vollständiger Name, E-Mail-Adresse, Telefonnummer (optional), Profilbild (optional)</Li>
        <Li>Mitarbeiternummer (automatisch zugewiesen zur Lohnabrechnung)</Li>
        
        <Sub>Authentifizierungsdaten</Sub>
        <Li>Gehashte Passwörter, Sitzungstoken</Li>
        <Li>Gerätekennungen und Authentifizierungstoken (HMAC-signiert, für sichere Hintergrund-Standortübermittlung)</Li>
        <Li>Zeitstempel der letzten Geräteaktivität</Li>
        <Li>IP-Adressen, Zeitpunkt und technische Anfragedaten in den Server-Protokollen der Hosting- und Anmeldedienstleister (Supabase, Vercel)</Li>
        
        <Sub>Arbeits- und Zeitdaten</Sub>
        <Li>Zeitstempel von Arbeitssitzungen (Ein- und Ausstempelzeiten)</Li>
        <Li>Pausen (Beginn und Ende der mit der Pausentaste genommenen Pausen, beim Auschecken eingetragene Pausenzeit)</Li>
        <Li>Projekt- und Standortzuordnungen</Li>
        <Li>Korrekturdatensätze (manuelle Zeitanpassungen durch Manager)</Li>
        <Li>Art des Ein- und Auscheckens (manuell, automatisches Einchecken bei Ankunft, automatisches Auschecken nach Verlassen des letzten Einsatzorts)</Li>
        
        <Sub>Standortdaten</Sub>
        <Li>GPS-Koordinaten, die während aktiver Arbeitssitzungen im Hintergrund erfasst werden</Li>
        <Li>Standortgenauigkeitsmessungen (Meter)</Li>
        <Li>Standortquellenklassifizierung (GPS hoch/mittel, WLAN hoch/mittel/niedrig, Mobilfunkmast)</Li>
        <Li>Konfidenzniveau (HOCH, MITTEL, NIEDRIG, SEHR_NIEDRIG)</Li>
        <Li>Vertrauenswert (0–100) zur automatischen Einschätzung der Standortdatenqualität. Der Verantwortliche darf Entscheidungen über Vergütung oder Disziplinarmaßnahmen nicht allein darauf stützen.</Li>
        <Li>Satellitenanzahl (für GPS-Fixes)</Li>
        <Li>Lohnabrechnungs-Verifikationsflag (zeigt GPS-Qualität für Lohnabrechnung an)</Li>
        <Li>Hinweis, wenn das Handy eine Fake-GPS-App meldet</Li>
        
        <Sub>Beschäftigungs- und Lohndaten</Sub>
        <Li>Stundensätze und Gültigkeitsdaten (Satzverlauf pro Beschäftigtem)</Li>
        <Li>Abwesenheitszeiten (Krankenstand, Urlaub, Elternzeit, unbezahlter Urlaub) einschließlich Stunden, Grund, Genehmigungsstatus und Prüfer-Identität</Li>
        <Li>Besondere Kategorien personenbezogener Daten (Art. 9 DSGVO): Krankmeldungen zeigen, dass ein Beschäftigter arbeitsunfähig war; das sind Gesundheitsdaten. Die App fragt bei Krankheit nicht nach einem Grund oder einer Diagnose</Li>
        <Li>Projektkostenaggregate (Arbeitszeit pro Beschäftigtem pro Projekt pro Tag, für Kostenberichte)</Li>
        
        <Sub>Kommunikationsdaten</Sub>
        <Li>Projektdiskussionsnachrichten (Text- und Bildnachrichten zwischen Managern und Beschäftigten)</Li>
        <Li>Absenderidentität, Zeitstempel, Projektzuordnung</Li>
        
        <Sub>Fotos und Bilder</Sub>
        <Li>Projektfotos (von Managern hochgeladen zur Dokumentation von Arbeitsstätten)</Li>
        <Li>Nachrichtenanhänge (in Projektdiskussionen geteilte Bilder)</Li>
        <Li>Mitarbeiter-Profilbilder</Li>
        
        <Sub>Nachweise von Entscheidungen und Bestätigungen</Sub>
        <Li>Entscheidungen zum automatischen Ein- und Auschecken (ein/aus, Fassung der angezeigten Erläuterung, Zeitstempel)</Li>
        <Li>Bestätigungen der Beschäftigten zur Tracking-Mitteilung (Version, genanntes Unternehmen, Zeitstempel)</Li>

        <Sub>Zugriffsprotokoll</Sub>
        <Li>Welcher Inhaber oder Manager die Route eines Beschäftigten abgespielt hat und wann; Änderungen an den Datenschutzeinstellungen des Verantwortlichen. Nur für den Inhaber des Verantwortlichen sichtbar; wird nach 12 Monaten gelöscht</Li>
        
        <Sub>Abrechnungsdaten (nur Verantwortlicher)</Sub>
        <Li>Stripe-Kunden-ID, Abonnementkennungen – werden nicht mit Beschäftigten geteilt</Li>
      </Section>

      <Section title="5. Pflichten des Auftragsverarbeiters (Koordinate)">
        <P>Der Auftragsverarbeiter verpflichtet sich,</P>
        <NumLi n="5.1">personenbezogene Daten nur auf dokumentierte Weisung des Verantwortlichen zu verarbeiten – auch in Bezug auf die Übermittlung personenbezogener Daten an ein Drittland –, sofern er nicht nach Unionsrecht oder dem Recht der Mitgliedstaaten dazu verpflichtet ist; in einem solchen Fall teilt er dem Verantwortlichen diese rechtlichen Anforderungen vor der Verarbeitung mit, sofern das betreffende Recht eine solche Mitteilung nicht verbietet. Übermittlungen in Drittländer erfolgen nur über die in Abschnitt 8 genannten Unterauftragsverarbeiter und mit den dort genannten Garantien.</NumLi>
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
        <NumLi n="6.1">sicherzustellen, dass für die Verarbeitung von Arbeits- und Standortdaten der Beschäftigten eine Rechtsgrundlage nach Art. 6 DSGVO besteht und zusätzliche Anforderungen des nationalen Rechts oder von Tarifverträgen eingehalten werden. Seit dem Urteil des Gerichtshofs der EU vom 30. März 2023 (C-34/21) empfehlen die deutschen Aufsichtsbehörden, eine Rechtsgrundlage nach Art. 6 Abs. 1 DSGVO zu benennen und sich nicht allein auf § 26 Abs. 1 Satz 1 BDSG zu stützen. Wo ein Betriebsrat besteht, ist seine Zustimmung zur Einführung der Standorterfassung einzuholen (§ 87 Abs. 1 Nr. 6 BetrVG). In Schweden ist vor Einführung der Standortüberwachung, insbesondere der Live-Karte und der Wiedergabe von Standortverläufen, eine nach §§ 11–14 des Mitbestimmungsgesetzes (MBL, 1976:580) erforderliche Verhandlung mit der Gewerkschaft abzuschließen. Die Einwilligung der Beschäftigten sollte nicht die einzige Rechtsgrundlage für die Standortüberwachung sein, da eine Einwilligung im Beschäftigungsverhältnis häufig nicht freiwillig erteilt wird. Der Verantwortliche ist allein verantwortlich für die Bestimmung und Dokumentation der Rechtsgrundlage.</NumLi>
        <NumLi n="6.2">die Beschäftigten vor dem Einsatz der App über die Nutzung von Koordinate und die Art der Standortüberwachung zu informieren (Informationspflicht nach Art. 13 DSGVO). Ein Muster für die Information der Beschäftigten enthält Anlage A dieses AVV.</NumLi>
        <NumLi n="6.3">den Auftragsverarbeiter nur zu Verarbeitungen anzuweisen, die dem geltenden Recht entsprechen.</NumLi>
        <NumLi n="6.4">Wenn der Auftragsverarbeiter glaubt, dass eine Weisung des Verantwortlichen gegen die DSGVO oder andere Datenschutzbestimmungen der Union oder der Mitgliedstaaten verstößt, informiert der Auftragsverarbeiter den Verantwortlichen unverzüglich über diese Einschätzung, bevor er die Weisung ausführt. Der Verantwortliche klärt dann die Weisung oder zieht sie zurück.</NumLi>
        <NumLi n="6.5">Der Verantwortliche informiert den Auftragsverarbeiter unverzüglich, wenn er glaubt, dass die aktuellen oder geplanten Verarbeitungstätigkeiten des Auftragsverarbeiters gegen geltendes Recht verstoßen.</NumLi>
        <P>
          Der AVV bildet zusammen mit der Konfiguration von Beschäftigten, Projekten, Zuordnungen und Einstellungen durch den Verantwortlichen in der Koordinate-Plattform die dokumentierten Weisungen für die Verarbeitung nach Art. 28 Abs. 3 lit. a DSGVO.
        </P>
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
          Der Verantwortliche erteilt eine allgemeine Genehmigung für den Einsatz von Unterauftragsverarbeitern. Der Auftragsverarbeiter informiert den Verantwortlichen mit angemessenem Vorlauf in Textform über jede geplante Hinzuziehung oder Ersetzung und nennt dabei den vorgesehenen Unterauftragsverarbeiter und dessen Verarbeitungstätigkeiten. Dem Verantwortlichen muss vor der Beauftragung ausreichend Zeit bleiben, um die Änderung zu prüfen und aus Datenschutzgründen Einspruch zu erheben. Die Parteien bemühen sich, einen Einspruch zu klären, bevor der vorgesehene Unterauftragsverarbeiter die betroffenen Daten verarbeitet.
        </P>
        <P>Derzeit werden die folgenden Unterauftragsverarbeiter eingesetzt:</P>

        <Table
          flex={[1.2, 1.5, 1]}
          head={['Unterauftragsverarbeiter', 'Zweck', 'Standort']}
          rows={[
            ['Supabase', 'Datenbank, Authentifizierung, Dateispeicher', 'Daten in der EU (Irland); Anbieter mit Sitz in den USA (Standardvertragsklauseln)'],
            ['Stripe Payments Europe, Ltd. / Stripe, Inc.', 'Zahlungsabwicklung (nur Abrechnung des Verantwortlichen)', 'EU und USA (Data Privacy Framework, Standardvertragsklauseln)'],
            ['Vercel Inc.', 'Hosting der Webanwendung', 'Globales Edge-Netzwerk (Standardvertragsklauseln)'],
            ['Resend', 'Konto-E-Mails an Inhaber und Manager (Bestätigung der Registrierung, Zurücksetzen des Passworts, Sicherheitshinweise)', 'USA (Standardvertragsklauseln)'],
            ['Geoapify', 'Adresssuche (Geokodierung) für Manager', 'EU'],
            ['OpenFreeMap (Hyperknot Software Kft.)', 'Kartenbilder im Web-Dashboard (es werden keine Standortereignisse von Beschäftigten übermittelt)', 'Ungarn (EU); Cloudflare CDN'],
            ['Google LLC', 'Kartendarstellung in der Android-App', 'Globale Infrastruktur'],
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
        <Li>Standortdaten werden nur während aktiver Arbeitssitzungen erfasst (nicht rund um die Uhr) und nicht während einer mit der Pausentaste gestarteten Pause; das automatische Einchecken bestimmt beim Ankommen einmal den Standort zur Bestätigung</Li>
        <Li>Auf dem Handy der Beschäftigten bleiben Punkte, bis sie gesendet sind, danach höchstens 7 Tage; beim Abmelden wird alles auf dem Handy Gespeicherte gelöscht, und die App meldet nicht ab, solange Daten noch nicht gesendet sind</Li>
        <Li>Eine Datenbankregel verbirgt außerhalb von Arbeitssitzungen erfasste Standortpunkte vor Inhabern und Managern</Li>
        <Li>Die Routenwiedergabe ist standardmäßig ausgeschaltet und kann nur vom Inhaber des Verantwortlichen eingeschaltet werden</Li>
        <Li>Routenpunkte, die älter als 12 Stunden sind (außer Ankunft und Abfahrt), sind für Inhaber und Manager nur bei eingeschalteter Routenwiedergabe sichtbar</Li>
        <Li>Jedes Abspielen einer Route in der App wird in einem Zugriffsprotokoll festgehalten, das der Inhaber lesen und das Nutzer nicht ändern können</Li>
        <Li>Rohe GPS-Daten werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Beschäftigte können einem Unternehmen nur über eine ausdrückliche Einladung hinzugefügt werden</Li>
      </Section>

      <Section title="10. Verletzungen des Schutzes personenbezogener Daten">
        <P>
          Der Auftragsverarbeiter meldet dem Verantwortlichen jede Verletzung des Schutzes personenbezogener Daten (Art. 4 Nr. 12 DSGVO) unverzüglich nach Bekanntwerden. Die Erstmeldung enthält die zu diesem Zeitpunkt verfügbaren Informationen. Fehlende Angaben werden nach Verfügbarkeit unverzüglich nachgereicht. Die Meldung und ihre Ergänzungen umfassen folgende Punkte.
        </P>
        <Li>eine Beschreibung der Art der Verletzung, einschließlich der Kategorien und der ungefähren Zahl der betroffenen Personen und Datensätze</Li>
        <Li>Name und Kontaktdaten der Anlaufstelle für den Datenschutz</Li>
        <Li>eine Beschreibung der wahrscheinlichen Folgen der Verletzung</Li>
        <Li>eine Beschreibung der ergriffenen oder vorgeschlagenen Maßnahmen zur Behebung der Verletzung</Li>
        <P>
          Der Verantwortliche bleibt dafür verantwortlich, die zuständige Aufsichtsbehörde (in Deutschland die Datenschutzaufsichtsbehörde des Bundeslandes, in dem der Verantwortliche seine Hauptniederlassung hat; in Schweden Integritetsskyddsmyndigheten (IMY)) und die betroffenen Personen zu benachrichtigen, soweit dies nach Art. 33 und 34 DSGVO erforderlich ist.
        </P>
      </Section>

      <Section title="11. Löschung und Rückgabe von Daten">
        <P>
          Während der Vertragslaufzeit:
        </P>
        <Li>GPS-Standortereignisse werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Einträge im Zugriffsprotokoll werden nach 12 Monaten automatisch gelöscht</Li>
        <Li>Einladungen (Name, Rolle, Einladungscode und bei Manager-Einladungen die E-Mail-Adresse) werden 30 Tage nach ihrem Ablauf automatisch gelöscht</Li>
        <Li>Arbeitssitzungen (geleistete Stunden, Projektzuordnungen, Korrekturen): Der Verantwortliche ist verantwortlich für die Festlegung der Aufbewahrungsfrist für diese Aufzeichnungen basierend auf den geltenden rechtlichen Verpflichtungen (z. B. § 16 ArbZG Arbeitszeitnachweise: 2 Jahre; § 17 MiLoG Aufzeichnungen: 2 Jahre; § 41 EStG Lohnkonto: bis zum Ende des sechsten Kalenderjahres nach der letzten Eintragung; § 28f SGB IV Entgeltunterlagen: bis zum Ablauf des auf die letzte Prüfung folgenden Kalenderjahres; § 147 AO Steuerunterlagen: 6, 8 oder 10 Jahre je nach Art). Standardmäßig bewahrt der Auftragsverarbeiter diese Aufzeichnungen für 6 Jahre nach Ende des Kalenderjahres auf, in dem sie erfasst wurden, es sei denn, der Verantwortliche verlangt schriftlich eine andere Aufbewahrungsfrist. Nach Ablauf dieser Frist anonymisiert der Auftragsverarbeiter die Aufzeichnungen durch Entfernen der Verknüpfung zur Beschäftigtenidentität oder löscht sie vollständig, wenn der Verantwortliche dies anweist. Bei kleinen Teams (weniger als 5 Beschäftigte pro Projekt) sollte der Verantwortliche prüfen, ob die Anonymisierung ausreichend ist oder ob eine vollständige Löschung erforderlich ist, um eine erneute Identifizierung zu verhindern.</Li>
        <Li>Umgang mit Löschungsanträgen während der Aufbewahrungsfrist: Wenn eine betroffene Person (Beschäftigter) die Löschung (Art. 17 DSGVO) verlangt, während ihre Arbeitsaufzeichnungen innerhalb der Aufbewahrungsfrist des Verantwortlichen liegen, muss der Verantwortliche prüfen, ob eine gesetzliche Verpflichtung (Art. 17 Abs. 3 lit. b) oder eine andere Ausnahme vorliegt. Der Auftragsverarbeiter befolgt die schriftliche Anweisung des Verantwortlichen, entweder (a) die Aufzeichnungen aufzubewahren und die Ablehnung zu dokumentieren, (b) die Aufzeichnungen früher als geplant zu anonymisieren oder (c) sie zu löschen. Der Verantwortliche trägt die volle Haftung für diese Entscheidung.</Li>
        <P>
          Nach Ende des Vertrags:
        </P>
        <Li>Der Auftragsverarbeiter löscht alle personenbezogenen Daten des Verantwortlichen (Beschäftigte, Manager, Arbeitsaufzeichnungen, Fotos, Nachrichten und zugehörige Kontodaten) 90 Tage nach Ablauf des Abonnements, es sei denn: (a) der Verantwortliche verlangt schriftlich eine frühere Löschung, oder (b) der Verantwortliche beantragt eine Verlängerung (bis zu 6 Monate), um den Export von Daten zu ermöglichen, die der Verantwortliche gesetzlich aufbewahren muss. Jede Verlängerung über 90 Tage hinaus unterliegt einer gesonderten Gebühr.</Li>
        <Li>Der Verantwortliche kann vor der Löschung die Rückgabe gemäß Abschnitt 5.7 verlangen. Während der Abruffrist stehen Berichte und Exporte in der App zur Verfügung. Weitere personenbezogene Daten können beim Auftragsverarbeiter angefordert werden. Kürzere Löschfristen gelten weiterhin.</Li>
        <Li>Gelöschte Daten können bis zu 90 Tage nach der Löschung in verschlüsselten Backups des Infrastrukturanbieters (Supabase) verbleiben (Backup-Aufbewahrungsfrist). Diese Backups sind verschlüsselt und nur für die Notfallwiederherstellung zugänglich.</Li>
        <P>
          Der Auftragsverarbeiter fungiert nicht als Archiv für gesetzliche Aufbewahrungsfristen. Der Verantwortliche ist dafür verantwortlich, die Aufzeichnungen, die er aufbewahren muss (zum Beispiel zu Arbeitszeit und Lohnabrechnung), zu exportieren und aufzubewahren, bevor die Daten gelöscht werden.
        </P>
        <P>Der Verantwortliche kann unter {CONTACT_EMAIL} eine Bestätigung der Löschung anfordern.</P>
      </Section>

      <Section title="12. Kontrollrechte">
        <P>
          Der Auftragsverarbeiter stellt alle erforderlichen Nachweise bereit und unterstützt Prüfungen und Inspektionen durch den Verantwortlichen oder dessen Prüfer. Vor-Ort-Prüfungen sollen nach Möglichkeit 30 Tage vorher angekündigt werden. Bei dringenden Vorfällen oder behördlichen Anforderungen sind kürzere Fristen möglich. Prüfberichte und Zertifikate können Prüfungen unterstützen, ohne Inspektionsrechte einzuschränken.
        </P>
        <P>
          Jede Partei trägt ihre eigenen Prüfungskosten. Der Verantwortliche trägt die Kosten der von ihm beauftragten Prüfer. Für zusätzliche Leistungen, die über die gesetzlichen und vertraglichen Mitwirkungspflichten bei Prüfungen hinausgehen, darf der Auftragsverarbeiter angemessene und nachgewiesene Kosten nur berechnen, wenn der Verantwortliche diese Leistungen anfordert und den Kosten vorab in Textform zustimmt. Die Ausübung der Prüfrechte hängt weder von dieser Zustimmung noch von der Zahlung ab.
        </P>
      </Section>

      <Section title="13. Haftung">
        <NumLi n="13.1">Die Haftung der Parteien untereinander nach diesem AVV richtet sich nach Abschnitt 11 (Haftungsbeschränkung) der Nutzungsbedingungen von Koordinate.</NumLi>
        <NumLi n="13.2">Die Rechte betroffener Personen nach Art. 82 DSGVO bleiben unberührt. Im Innenverhältnis trägt jede Partei den Teil des Schadensersatzes, der ihrem Anteil an der Verantwortung für den Schaden entspricht (Art. 82 Abs. 5 DSGVO). Der Auftragsverarbeiter ist nur verantwortlich, wenn er seinen speziell den Auftragsverarbeitern auferlegten Pflichten aus der DSGVO nicht nachgekommen ist oder unter Nichtbeachtung oder gegen die rechtmäßig erteilten Weisungen des Verantwortlichen gehandelt hat (Art. 82 Abs. 2 DSGVO).</NumLi>
        <NumLi n="13.3">Geldbußen einer Aufsichtsbehörde trägt die Partei, gegen die sie verhängt werden.</NumLi>
      </Section>

      <Section title="14. Anwendbares Recht">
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
          Für Ihre Daten verantwortlich ist Ihr Arbeitgeber [Firma, Anschrift, E-Mail]. Datenschutzbeauftragte Person, falls bestellt: [Kontakt].{'\n\n'}
          <B>Welche Daten erhoben werden:{'\n'}</B>
          • Ihr Name, Ihre E-Mail-Adresse, Telefonnummer (falls angegeben) und Ihre Profilangaben{'\n'}
          • Mitarbeiternummer (automatisch zugewiesen){'\n'}
          • Beginn und Ende Ihrer Arbeitssitzungen, Projektzuordnungen{'\n'}
          • Ihr GPS-Standort während aktiver Arbeitssitzungen (Standorterfassung im Hintergrund), einschließlich Standortgenauigkeit, Quelle (GPS/WLAN/Mobilfunk) und Qualitätsindikatoren{'\n'}
          • Stundensatz und Gültigkeitsdaten{'\n'}
          • Abwesenheitszeiten (Krankenstand, Urlaub usw.) einschließlich Stunden, Grund und Genehmigungsstatus{'\n'}
          • Geräte-Authentifizierungstoken (für sicheres Check-in){'\n'}
          • IP-Adresse und technische Anfragedaten in den Server-Protokollen der Hosting-Anbieter{'\n'}
          • Projektnachrichten und Fotos, die Sie senden{'\n'}
          • Ihre Einstellungen zum automatischen Ein- und Auschecken (ein/aus, mit Zeitstempel), falls Sie diese optionalen Funktionen nutzen{'\n\n'}
          <B>Zweck:{'\n'}</B>
          Wir nutzen Koordinate für [tatsächliche Zwecke]. Inhaber und Manager können auch bei deaktivierter Routenwiedergabe die während der Arbeit erfassten Standortpunkte der letzten 12 Stunden sowie Ankünfte und Abfahrten sehen. Bei aktivierter Wiedergabe sind auch ältere Routenpunkte sichtbar. Jede Wiedergabe wird 12 Monate protokolliert. Das optionale automatische Einchecken bestätigt die Ankunft vor Sitzungsbeginn durch eine Standortmessung.{'\n\n'}
          <B>Rechtsgrundlage:{'\n'}</B>
          [Arbeitgeber: Rechtsgrundlage je Zweck angeben, GPS gesondert begründen und nicht zutreffende Beispiele vor der Ausgabe entfernen.{'\n'}
          • „Erfüllung Ihres Arbeitsvertrags (Art. 6 Abs. 1 lit. b DSGVO)"{'\n'}
          • „Berechtigtes Interesse an Arbeitskräftemanagement und Lohnabrechnung (Art. 6 Abs. 1 lit. f), abgewogen gegen Ihre Rechte"{'\n'}
          • „Gesetzliche Pflicht zur Arbeitszeiterfassung (§ 3 Abs. 2 Nr. 1 ArbSchG, § 16 Abs. 2 ArbZG, § 17 MiLoG) (Art. 6 Abs. 1 lit. c)"{'\n'}
          • „Betriebsvereinbarung vom [Datum] nach § 87 Abs. 1 Nr. 6 BetrVG (falls ein Betriebsrat besteht)"{'\n'}
          • Krankmeldungen (Gesundheitsdaten): „Art. 9 Abs. 2 lit. b DSGVO in Verbindung mit [nationaler Vorschrift, in Deutschland § 26 Abs. 3 BDSG]"{'\n'}
          Erforderliche Gewerkschaftsverhandlungen gesondert dokumentieren. Sie sind selbst keine Rechtsgrundlage.]{'\n\n'}
          Bei Fragen zur Rechtsgrundlage wenden Sie sich an [Datenschutzbeauftragten/Personalverantwortlichen Ihres Unternehmens].{'\n\n'}
          <B>Auftragsverarbeiter:{'\n'}</B>
          Koordinate (Milos Bugaric, Einzelunternehmer), Scharnweberstrasse 23, 12459 Berlin – info@koordinate.app{'\n\n'}
          <B>Empfänger:{'\n'}</B>
          Ihre Daten werden von folgenden Dienstleistern im Auftrag von [Unternehmen] verarbeitet:{'\n'}
          • Supabase (Datenbank, Authentifizierung, Dateispeicherung) – EU (Irland){'\n'}
          • Stripe (Zahlungsabwicklung – nur Arbeitgeber-Abrechnung, nicht Ihre Daten) – EU und USA, Standardvertragsklauseln{'\n'}
          • Vercel (Web-Hosting) – globales Edge-Netzwerk, Standardvertragsklauseln{'\n'}
          • Resend (Konto-E-Mails an Inhaber und Manager) – USA, Standardvertragsklauseln{'\n'}
          • Geoapify (Adresssuche für Projektstandorte) – EU{'\n'}
          • OpenFreeMap, Google Maps, Apple Maps (Kartendarstellung – Ihre Standortkoordinaten werden NICHT an diese Dienste gesendet; sie erhalten nur den angezeigten Kartenausschnitt){'\n\n'}
          Eine vollständige Liste finden Sie im Auftragsverarbeitungsvertrag von Koordinate unter koordinate.app/dpa.{'\n\n'}
          <B>Übermittlungen außerhalb der EU:{'\n'}</B>
          Einige der oben genannten Dienstleister verarbeiten technische Daten (wie Ihre IP-Adresse bei der Nutzung der App oder der Webplattform) auf Servern in den USA; Supabase ist ein US-Unternehmen. Diese Übermittlungen sind durch EU-Standardvertragsklauseln und ggf. das EU-US Data Privacy Framework abgesichert. Ihre GPS-Standortdaten werden ausschließlich in der EU (Irland) gespeichert.{'\n\n'}
          <B>Speicherdauer:{'\n'}</B>
          GPS-Standortdaten werden nach 90 Tagen gelöscht. Arbeitszeitaufzeichnungen werden 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden (oder eine andere Frist je nach gesetzlichen Anforderungen), aufbewahrt und danach anonymisiert oder gelöscht.{'\n\n'}
          <B>Ihre Rechte:{'\n'}</B>
          Sie haben das Recht auf Auskunft, Berichtigung und Löschung Ihrer personenbezogenen Daten. Wenden Sie sich an [Ansprechperson Personal in Ihrem Unternehmen] oder an info@koordinate.app. Sie können sich außerdem bei der Datenschutzaufsichtsbehörde in Ihrem Land beschweren.{'\n\n'}
          <B>Widerspruchsrecht:{'\n'}</B>
          Wenn die Rechtsgrundlage für die Verarbeitung Ihrer Standortdaten das berechtigte Interesse (Art. 6 Abs. 1 lit. f DSGVO) ist, haben Sie das Recht, dieser Verarbeitung jederzeit zu widersprechen. Wenden Sie sich an [Ansprechperson Personal in Ihrem Unternehmen].{'\n\n'}
          <B>Erforderlichkeit der Datenangabe:{'\n'}</B>
          [Arbeitgeber: erforderliche Daten, Gründe, Folgen der Nichtbereitstellung und verfügbare Alternativen angeben.] Automatisches Einchecken ist freiwillig. Sie können es jederzeit ausschalten und sich ohne Nachteile manuell einchecken.{'\n\n'}
          <B>Quelle der Daten:{'\n'}</B>
          Die von uns verarbeiteten Daten stammen direkt von Ihnen (über die Koordinate-App und Ihre Eingaben) und von Ihrem mobilen Gerät (GPS-Standort während Arbeitssitzungen).{'\n\n'}
          [Name des Unternehmens]{'\n'}
          [Datum]
        </NoticeBox>
      </Section>
    </LegalPage>
  );
}
