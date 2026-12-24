import React from 'react';
import { LegalPage, Section, Sub, P, B, Li, NumLi, Table, NoticeBox } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung des Auftragsverarbeitungsvertrags. Inhalt wie in app/(guest)/dpa.tsx. */
export default function DpaDe() {
  return (
    <LegalPage
      title="Auftragsverarbeitungsvertrag"
      subtitle="Gemäß Art. 28 DSGVO – zwischen Koordinate (Auftragsverarbeiter) und dem Kunden (Verantwortlicher)"
      updated="Stand: 24. Dezember 2026"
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
        
        <Sub>Identitäts- und Basisdaten</Sub>
        <Li>Vollständiger Name, E-Mail-Adresse, Telefonnummer (optional), Profilbild (optional)</Li>
        <Li>Mitarbeiternummer (automatisch zugewiesen zur Lohnabrechnung)</Li>
        
        <Sub>Authentifizierungsdaten</Sub>
        <Li>Gehashte Passwörter, Sitzungstoken</Li>
        <Li>Gerätekennungen und Authentifizierungstoken (HMAC-signiert, für sichere Hintergrund-Standortübermittlung)</Li>
        <Li>Zeitstempel der letzten Geräteaktivität</Li>
        <Li>IP-Adressen (erfasst bei Kontoerstellung, Einwilligungsprotokollierung und Anmeldung)</Li>
        <Li>User-Agent-Strings (Browser-/App-Identifikation bei Einwilligungsprotokollierung)</Li>
        
        <Sub>Arbeits- und Zeitdaten</Sub>
        <Li>Zeitstempel von Arbeitssitzungen (Ein- und Ausstempelzeiten)</Li>
        <Li>Projekt- und Standortzuordnungen</Li>
        <Li>Korrekturdatensätze (manuelle Zeitanpassungen durch Manager)</Li>
        <Li>Einstempelmethode (manuelle Schaltfläche vs. automatischer Geofence-Eintritt)</Li>
        
        <Sub>Standortdaten</Sub>
        <Li>GPS-Koordinaten, die während aktiver Arbeitssitzungen im Hintergrund erfasst werden</Li>
        <Li>Standortgenauigkeitsmessungen (Meter)</Li>
        <Li>Standortquellenklassifizierung (GPS hoch/mittel, WLAN hoch/mittel/niedrig, Mobilfunkmast)</Li>
        <Li>Konfidenzniveau (HOCH, MITTEL, NIEDRIG, SEHR_NIEDRIG)</Li>
        <Li>Vertrauenspunktzahl (0-100, algorithmusbasierter Qualitätsindikator)</Li>
        <Li>Satellitenanzahl (für GPS-Fixes)</Li>
        <Li>Lohnabrechnungs-Verifikationsflag (zeigt GPS-Qualität für Lohnabrechnung an)</Li>
        
        <Sub>Beschäftigungs- und Lohndaten</Sub>
        <Li>Stundensätze und Gültigkeitsdaten (Satzverlauf pro Beschäftigtem)</Li>
        <Li>Abwesenheitszeiten (Krankenstand, Urlaub, Elternzeit, unbezahlter Urlaub) einschließlich Stunden, Grund, Genehmigungsstatus und Prüfer-Identität</Li>
        <Li>Projektkostenaggregate (Arbeitszeit pro Beschäftigtem pro Projekt pro Tag, für Kostenberichte)</Li>
        
        <Sub>Kommunikationsdaten</Sub>
        <Li>Projektdiskussionsnachrichten (Text- und Bildnachrichten zwischen Managern und Beschäftigten)</Li>
        <Li>Absenderidentität, Zeitstempel, Projektzuordnung</Li>
        
        <Sub>Fotos und Bilder</Sub>
        <Li>Projektfotos (von Managern hochgeladen zur Dokumentation von Arbeitsstätten)</Li>
        <Li>Nachrichtenanhänge (in Projektdiskussionen geteilte Bilder)</Li>
        <Li>Mitarbeiter-Profilbilder</Li>
        
        <Sub>Einwilligungs- und Bestätigungsdatensätze</Sub>
        <Li>Auto-Check-in-Einwilligungsdatensätze und Zeitstempel</Li>
        <Li>Bestätigungen der Beschäftigten zur Tracking-Mitteilung (Version, genanntes Unternehmen, Zeitstempel)</Li>
        <Li>Zustimmungsdatensätze zu Nutzungsbedingungen und Datenschutzerklärung</Li>
        
        <Sub>Abrechnungsdaten (nur Verantwortlicher)</Sub>
        <Li>Stripe-Kunden-ID, Abonnementkennungen – werden nicht mit Beschäftigten geteilt</Li>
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
        <NumLi n="6.1">sicherzustellen, dass für die Verarbeitung von Arbeits- und Standortdaten der Beschäftigten eine Rechtsgrundlage nach Art. 6 DSGVO besteht und zusätzliche Anforderungen des nationalen Rechts (z.B. § 26 BDSG in Deutschland) oder Tarifverträge eingehalten werden. Wo ein Betriebsrat existiert, ist eine erforderliche Mitbestimmungsvereinbarung (§ 87 BetrVG) einzuholen. In Schweden ist vor Einführung der Standortüberwachung, insbesondere der Live-Karte und der Wiedergabe von Standortverläufen, eine nach §§ 11–14 des Mitbestimmungsgesetzes (MBL, 1976:580) erforderliche Verhandlung mit der Gewerkschaft abzuschließen. Die Einwilligung der Beschäftigten sollte nicht die einzige Rechtsgrundlage für die Standortüberwachung sein, da eine Einwilligung im Beschäftigungsverhältnis häufig nicht freiwillig erteilt wird. Der Verantwortliche ist allein verantwortlich für die Bestimmung und Dokumentation der Rechtsgrundlage.</NumLi>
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
          Im Fall einer Verletzung des Schutzes personenbezogener Daten im Sinne von Art. 4 Nr. 12 DSGVO informiert der Auftragsverarbeiter den Verantwortlichen unverzüglich und, soweit möglich, spätestens 24 Stunden, nachdem ihm die Verletzung bekannt geworden ist. Ist dies aufgrund der Notwendigkeit zur Verifizierung des Vorfalls nicht innerhalb von 24 Stunden möglich, erfolgt eine erste Benachrichtigung innerhalb von 24 Stunden und eine detaillierte Benachrichtigung innerhalb von 48 Stunden. Die Mitteilung enthält:
        </P>
        <Li>eine Beschreibung der Art der Verletzung, einschließlich der Kategorien und der ungefähren Zahl der betroffenen Personen und Datensätze</Li>
        <Li>Name und Kontaktdaten der Anlaufstelle für den Datenschutz</Li>
        <Li>eine Beschreibung der wahrscheinlichen Folgen der Verletzung</Li>
        <Li>eine Beschreibung der ergriffenen oder vorgeschlagenen Maßnahmen zur Behebung der Verletzung</Li>
        <P>
          Der Verantwortliche bleibt dafür verantwortlich, die zuständige Aufsichtsbehörde (z. B. die zuständige Landesbehörde oder den BfDI in Deutschland oder Integritetsskyddsmyndigheten (IMY) in Schweden) und die betroffenen Personen zu benachrichtigen, soweit dies nach Art. 33 und 34 DSGVO erforderlich ist.
        </P>
      </Section>

      <Section title="11. Löschung und Rückgabe von Daten">
        <P>
          Während der Vertragslaufzeit:
        </P>
        <Li>GPS-Standortereignisse werden nach 90 Tagen automatisch gelöscht</Li>
        <Li>Arbeitssitzungen (geleistete Stunden, Projektzuordnungen, Korrekturen): Der Verantwortliche ist verantwortlich für die Festlegung der Aufbewahrungsfrist für diese Aufzeichnungen basierend auf den geltenden rechtlichen Verpflichtungen (z.B. § 16 ArbZG Arbeitszeitaufzeichnungen: 2 Jahre; § 41 EStG Lohnabrechnungsunterlagen: 6 Jahre; § 28f SGB IV Sozialversicherung: bis zu 6 Jahre; § 147 AO Steuerunterlagen: 6-10 Jahre je nach Art). Standardmäßig bewahrt der Auftragsverarbeiter diese Aufzeichnungen für 6 Jahre nach Ende des Kalenderjahres auf, in dem sie erfasst wurden, es sei denn, der Verantwortliche verlangt schriftlich eine andere Aufbewahrungsfrist. Nach Ablauf dieser Frist anonymisiert der Auftragsverarbeiter die Aufzeichnungen durch Entfernen der Verknüpfung zur Beschäftigtenidentität oder löscht sie vollständig, wenn der Verantwortliche dies anweist. Bei kleinen Teams (weniger als 5 Beschäftigte pro Projekt) sollte der Verantwortliche prüfen, ob die Anonymisierung ausreichend ist oder ob eine vollständige Löschung erforderlich ist, um eine erneute Identifizierung zu verhindern.</Li>
        <Li>Umgang mit Löschungsanträgen während der Aufbewahrungsfrist: Wenn eine betroffene Person (Beschäftigter) die Löschung (Art. 17 DSGVO) verlangt, während ihre Arbeitsaufzeichnungen innerhalb der Aufbewahrungsfrist des Verantwortlichen liegen, muss der Verantwortliche prüfen, ob eine gesetzliche Verpflichtung (Art. 17 Abs. 3 lit. b) oder eine andere Ausnahme vorliegt. Der Auftragsverarbeiter befolgt die schriftliche Anweisung des Verantwortlichen, entweder (a) die Aufzeichnungen aufzubewahren und die Ablehnung zu dokumentieren, (b) die Aufzeichnungen früher als geplant zu anonymisieren oder (c) sie zu löschen. Der Verantwortliche trägt die volle Haftung für diese Entscheidung.</Li>
        <P>
          Nach Ende des Vertrags:
        </P>
        <Li>Der Auftragsverarbeiter löscht alle personenbezogenen Daten des Verantwortlichen (Beschäftigte, Manager, Arbeitsaufzeichnungen, Fotos, Nachrichten und zugehörige Kontodaten) 90 Tage nach Ablauf des Abonnements, es sei denn: (a) der Verantwortliche verlangt schriftlich eine frühere Löschung, oder (b) der Verantwortliche beantragt eine Verlängerung (bis zu 6 Monate), um den Export von Daten zu ermöglichen, die der Verantwortliche gesetzlich aufbewahren muss. Jede Verlängerung über 90 Tage hinaus unterliegt einer gesonderten Gebühr.</Li>
        <Li>Während der 90-Tage-Frist (oder jeder vereinbarten Verlängerung) kann der Verantwortliche seine Daten mit den Berichten und Export-Funktionen der App exportieren.</Li>
        <Li>Gelöschte Daten können bis zu 90 Tage nach der Löschung in verschlüsselten Backups des Infrastrukturanbieters (Supabase) verbleiben (Backup-Aufbewahrungsfrist). Diese Backups sind verschlüsselt und nur für die Notfallwiederherstellung zugänglich.</Li>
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
          im Rahmen unseres Arbeitskräftemanagements nutzt unser Unternehmen die App Koordinate (koordinate.app), um Arbeitseinsätze zu verwalten, Arbeitszeiten zu erfassen und den Standort der Beschäftigten während der Arbeitssitzungen einzusehen.{'\n\n'}
          <B>Welche Daten erhoben werden:{'\n'}</B>
          • Ihr Name, Ihre E-Mail-Adresse, Telefonnummer (falls angegeben) und Ihre Profilangaben{'\n'}
          • Mitarbeiternummer (automatisch zugewiesen){'\n'}
          • Beginn und Ende Ihrer Arbeitssitzungen, Projektzuordnungen{'\n'}
          • Ihr GPS-Standort während aktiver Arbeitssitzungen (Standorterfassung im Hintergrund), einschließlich Standortgenauigkeit, Quelle (GPS/WLAN/Mobilfunk) und Qualitätsindikatoren{'\n'}
          • Stundensatz und Gültigkeitsdaten{'\n'}
          • Abwesenheitszeiten (Krankenstand, Urlaub usw.) einschließlich Stunden, Grund und Genehmigungsstatus{'\n'}
          • Geräte-Authentifizierungstoken (für sicheres Check-in){'\n'}
          • IP-Adresse und Browser-Informationen (bei Anmeldung und Einwilligungsprotokollierung){'\n'}
          • Projektnachrichten und Fotos, die Sie senden{'\n'}
          • Ihre Einstellung zum automatischen Einchecken (ein/aus, mit Zeitstempel), falls Sie diese optionale Funktion nutzen{'\n\n'}
          <B>Zweck:{'\n'}</B>
          Diese Daten werden für das Arbeitskräftemanagement, die Lohnabrechnung, die Projektkalkulation, die Abwesenheitsverwaltung und die Koordination von Außendienstarbeiten verwendet. Ihr Standort wird nur erfasst, solange Sie in eine Arbeitssitzung eingecheckt sind.{'\n\n'}
          <B>Rechtsgrundlage:{'\n'}</B>
          [ARBEITGEBER AUSFÜLLEN: Fügen Sie Ihre Rechtsgrundlage ein. Beispiele:{'\n'}
          • „Erfüllung Ihres Arbeitsvertrags (Art. 6 Abs. 1 lit. b DSGVO)"{'\n'}
          • „Berechtigtes Interesse an Arbeitskräftemanagement und Lohnabrechnung (Art. 6 Abs. 1 lit. f), abgewogen gegen Ihre Rechte"{'\n'}
          • „Gesetzliche Verpflichtung zur Arbeitszeiterfassung nach § 17 MiLoG und § 16 ArbZG (Art. 6 Abs. 1 lit. c)"{'\n'}
          • „§ 26 BDSG (Verarbeitung für das Beschäftigungsverhältnis)"{'\n'}
          • „Betriebsvereinbarung vom [Datum] gemäß § 87 BetrVG (falls zutreffend)"{'\n'}
          • Schweden: „Verhandlung mit [Gewerkschaft] nach §§ 11–14 MBL abgeschlossen am [Datum]"]{'\n\n'}
          Bei Fragen zur Rechtsgrundlage wenden Sie sich an [Datenschutzbeauftragten/Personalverantwortlichen Ihres Unternehmens].{'\n\n'}
          <B>Auftragsverarbeiter:{'\n'}</B>
          Koordinate (Milos Bugaric, Einzelunternehmer), Scharnweberstrasse 23, 12459 Berlin – info@koordinate.app{'\n\n'}
          <B>Empfänger:{'\n'}</B>
          Ihre Daten werden von folgenden Dienstleistern im Auftrag von [Unternehmen] verarbeitet:{'\n'}
          • Supabase (Datenbank, Authentifizierung, Dateispeicherung) – EU (Irland){'\n'}
          • Stripe (Zahlungsabwicklung – nur Arbeitgeber-Abrechnung, nicht Ihre Daten) – EU und USA, Standardvertragsklauseln{'\n'}
          • Vercel (Web-Hosting) – globales Edge-Netzwerk, Standardvertragsklauseln{'\n'}
          • Resend (Versand von Registrierungsbestätigungs-E-Mails) – USA, Standardvertragsklauseln{'\n'}
          • Geoapify (Adresssuche für Projektstandorte) – EU{'\n'}
          • OpenFreeMap, Google Maps, Apple Maps (Kartendarstellung – Ihre Standortkoordinaten werden NICHT an diese Dienste gesendet; sie erhalten nur den angezeigten Kartenausschnitt){'\n\n'}
          Eine vollständige Liste finden Sie im Auftragsverarbeitungsvertrag von Koordinate unter koordinate.app/dpa.{'\n\n'}
          <B>Übermittlungen außerhalb der EU:{'\n'}</B>
          Einige der oben genannten Dienstleister verarbeiten technische Daten (wie Ihre IP-Adresse beim Zugriff auf die Webplattform oder Ihre E-Mail-Adresse beim Versand von Einladungen) auf Servern in den USA. Diese Übermittlungen sind durch EU-Standardvertragsklauseln und ggf. das EU-US Data Privacy Framework abgesichert. Ihre GPS-Standortdaten werden ausschließlich in der EU (Irland) gespeichert.{'\n\n'}
          <B>Speicherdauer:{'\n'}</B>
          GPS-Standortdaten werden nach 90 Tagen gelöscht. Arbeitszeitaufzeichnungen werden 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden (oder eine andere Frist je nach gesetzlichen Anforderungen), aufbewahrt und danach anonymisiert oder gelöscht.{'\n\n'}
          <B>Ihre Rechte:{'\n'}</B>
          Sie haben das Recht auf Auskunft, Berichtigung und Löschung Ihrer personenbezogenen Daten. Wenden Sie sich an [Ansprechperson Personal in Ihrem Unternehmen] oder an info@koordinate.app. Sie können sich außerdem bei der Datenschutzaufsichtsbehörde in Ihrem Land beschweren.{'\n\n'}
          <B>Widerspruchsrecht:{'\n'}</B>
          Wenn die Rechtsgrundlage für die Verarbeitung Ihrer Standortdaten das berechtigte Interesse (Art. 6 Abs. 1 lit. f DSGVO) ist, haben Sie das Recht, dieser Verarbeitung jederzeit zu widersprechen. Wenden Sie sich an [Ansprechperson Personal in Ihrem Unternehmen].{'\n\n'}
          <B>Erforderlichkeit der Datenangabe:{'\n'}</B>
          Die Angabe Ihres Namens, Ihrer E-Mail-Adresse und Ihrer Standortdaten während Arbeitssitzungen ist für Ihr Beschäftigungsverhältnis erforderlich, weil [Unternehmen] Koordinate zur Arbeitszeiterfassung und zur Organisation von Einsätzen nutzt. Wenn Sie diese Daten nicht bereitstellen, vereinbart [Unternehmen] mit Ihnen eine andere Form der Arbeitszeiterfassung. Das automatische Einchecken ist freiwillig: Sie können es jederzeit ausschalten und stattdessen manuell einchecken, ohne dass Ihnen daraus Nachteile entstehen.{'\n\n'}
          <B>Quelle der Daten:{'\n'}</B>
          Die von uns verarbeiteten Daten stammen direkt von Ihnen (über die Koordinate-App und Ihre Eingaben) und von Ihrem mobilen Gerät (GPS-Standort während Arbeitssitzungen).{'\n\n'}
          [Name des Unternehmens]{'\n'}
          [Datum]
        </NoticeBox>
      </Section>
    </LegalPage>
  );
}
