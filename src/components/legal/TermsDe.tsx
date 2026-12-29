import React from 'react';
import { LegalPage, Section, P, B, Li, NumLi, InlineLink } from './LegalBlocks';

const CONTACT_EMAIL = 'info@koordinate.app';

/** Deutsche Fassung der Nutzungsbedingungen. Inhalt wie in app/(guest)/terms.tsx. */
export default function TermsDe() {
  return (
    <LegalPage title="Nutzungsbedingungen" updated="Stand: 28. Dezember 2026 (v2)">
      <P>
        Bitte lesen Sie diese Nutzungsbedingungen („Bedingungen“) sorgfältig, bevor Sie Koordinate („der Dienst“) unter koordinate.app nutzen. Mit der Erstellung eines Kontos oder der Nutzung des Dienstes erklären Sie sich an diese Bedingungen gebunden. Wenn Sie nicht einverstanden sind, nutzen Sie den Dienst nicht.
      </P>

      <Section title="1. Wer wir sind">
        <P>
          Koordinate ist eine Plattform für das Arbeitskräftemanagement, mit der Unternehmen („Kunden“) die Arbeitszeiten, Einsatzzuweisungen und die Standorterfassung ihrer Beschäftigten verwalten können. Der Dienst wird von Milos Bugaric (Einzelunternehmer) unter der Bezeichnung Koordinate betrieben, Scharnweberstrasse 23, 12459 Berlin, Deutschland. Kontakt: {CONTACT_EMAIL}
        </P>
      </Section>

      <Section title="2. Voraussetzungen">
        <P>Der Dienst richtet sich ausschließlich an Unternehmer im Sinne von § 14 BGB, also zum Beispiel Unternehmen und Selbstständige, die in Ausübung ihrer gewerblichen oder selbstständigen beruflichen Tätigkeit handeln. Verbrauchern wird der Dienst nicht angeboten.</P>
        <P>Sie müssen mindestens 18 Jahre alt sein und berechtigt sein, diese Bedingungen für Ihr Unternehmen abzuschließen. Mit Ihrer Registrierung bestätigen Sie beides.</P>
      </Section>

      <Section title="3. Ihr Konto">
        <Li>Sie sind dafür verantwortlich, Ihre Zugangsdaten vertraulich zu behandeln.</Li>
        <Li>Sie müssen bei der Registrierung richtige und vollständige Angaben machen.</Li>
        <Li>Sie sind für alle Aktivitäten verantwortlich, die unter Ihrem Konto stattfinden.</Li>
        <Li>Informieren Sie uns unverzüglich unter {CONTACT_EMAIL}, wenn Sie einen unbefugten Zugriff vermuten.</Li>
      </Section>

      <Section title="4. Zulässige Nutzung">
        <P>Sie verpflichten sich, Folgendes zu unterlassen:</P>
        <Li>den Dienst für rechtswidrige Zwecke oder unter Verstoß gegen geltendes Recht zu nutzen.</Li>
        <Li>Beschäftigte ohne deren Wissen oder ohne Rechtsgrundlage nach dem geltenden Arbeits- und Datenschutzrecht zu überwachen.</Li>
        <Li>zu versuchen, den Dienst zurückzuentwickeln (Reverse Engineering), zu hacken oder zu stören.</Li>
        <Li>den Zugang zum Dienst ohne unsere schriftliche Zustimmung weiterzuverkaufen oder in Unterlizenz zu vergeben.</Li>
      </Section>

      <Section title="5. Beschäftigtendaten und DSGVO">
        <P>
          Wenn Sie Koordinate nutzen, um personenbezogene Daten von Beschäftigten im Europäischen Wirtschaftsraum (EWR) zu verarbeiten, handeln Sie als Verantwortlicher und wir als Auftragsverarbeiter im Sinne der Datenschutz-Grundverordnung (DSGVO) und, soweit anwendbar, des Bundesdatenschutzgesetzes (BDSG).
        </P>
        <P>
          Sie sind dafür verantwortlich, dass Sie über eine Rechtsgrundlage für die Erhebung und Verarbeitung von Beschäftigtendaten, einschließlich Standortdaten, verfügen und dass die Beschäftigten gemäß Art. 13 und 14 DSGVO ordnungsgemäß informiert wurden. In Deutschland kann zusätzlich eine Betriebsvereinbarung nach § 87 BetrVG erforderlich sein, sofern ein Betriebsrat besteht.
        </P>
        <P>
          Unsere Verarbeitung personenbezogener Daten in Ihrem Auftrag richtet sich nach unserem Auftragsverarbeitungsvertrag (AVV), abrufbar unter{' '}
          <InlineLink href="/(guest)/dpa">koordinate.app/dpa</InlineLink>
          . Er ist Bestandteil dieser Bedingungen und gilt mit der Erstellung eines Kontos als angenommen.
        </P>
      </Section>

      <Section title="6. Standorterfassung">
        <P>
          Koordinate erfasst GPS-Standortdaten im Hintergrund von Beschäftigten, die die mobile App installiert haben und in eine Arbeitssitzung eingecheckt sind. Indem Sie die Koordinate-App bei Ihren Beschäftigten einsetzen, bestätigen Sie, dass:
        </P>
        <Li>die Beschäftigten gemäß Art. 13 DSGVO darüber informiert wurden, dass ihr Standort während der Arbeitssitzungen erfasst wird.</Li>
        <Li>Sie für jede Standortfunktion die Erforderlichkeit und Verhältnismäßigkeit geprüft, mildere Mittel erwogen und für jeden Zweck eine Rechtsgrundlage dokumentiert haben. Die Pflicht zur Arbeitszeiterfassung allein rechtfertigt keine GPS-Überwachung.</Li>
        <Li>Sie jede Beteiligung oder Verhandlung mit Arbeitnehmervertretungen abgeschlossen haben, die das nationale Recht vor Einführung einer Standortüberwachung vorschreibt. In Deutschland kann dies eine Betriebsvereinbarung nach § 87 BetrVG sein, in Schweden eine Verhandlung mit der Gewerkschaft nach §§ 11–14 des Mitbestimmungsgesetzes (MBL, 1976:580). Dies gilt insbesondere für die Live-Karte und die Wiedergabe von Standortverläufen.</Li>
        <Li>die Standortdaten ausschließlich für das Arbeitskräftemanagement verwendet werden.</Li>
        <Li>Sie den Beschäftigten auf Verlangen eine Kopie der Datenschutzerklärung von Koordinate oder einen Verweis darauf zur Verfügung stellen.</Li>

        <P>
          <B>Automatisches Ein- und Auschecken (optional):</B> Koordinate bietet ein optionales automatisches Einchecken, das eine Arbeitssitzung startet, wenn das Gerät eines Beschäftigten den Bereich (Geofence) eines ihm für den Tag zugewiesenen Einsatzorts betritt, ohne dass die App geöffnet werden muss. Beim Ankommen wird einmal der Standort bestimmt, um die Ankunft zu bestätigen. Ebenso optional ist das automatische Auschecken etwa 5 Minuten nach Verlassen des letzten Einsatzorts des Tages. Jeder Beschäftigte schaltet diese Funktionen in der App selbst ein. Wenn Sie diese Funktionen bei Ihren Beschäftigten einsetzen, bestätigen Sie, dass:
        </P>
        <Li>die Beschäftigten vor der Nutzung gesondert über das automatische Ein- und Auschecken informiert wurden,</Li>
        <Li>Sie eine eigene Rechtsgrundlage für diese Verarbeitung haben; die Aktivierung durch den Beschäftigten ist eine zusätzliche Schutzmaßnahme und sollte nicht Ihre einzige Rechtsgrundlage sein, da eine Einwilligung im Beschäftigungsverhältnis häufig nicht freiwillig erteilt wird,</Li>
        <Li>die Beschäftigten die Funktionen jederzeit in der App ausschalten und stattdessen manuell ein- und auschecken können, ohne dass ihnen daraus Nachteile entstehen, und</Li>
        <Li>die Nutzung mit dem geltenden Arbeits- und Datenschutzrecht sowie etwaigen Betriebsvereinbarungen vereinbar ist.</Li>
      </Section>

      <Section title="7. Abonnement und Zahlung">
        <Li>Der Zugang zum Dienst setzt ein kostenpflichtiges Abonnement voraus, das monatlich über Stripe abgerechnet wird.</Li>
        <Li>Der monatliche Preis umfasst eine Grundgebühr und einen Betrag je gebuchtem Mitarbeiterplatz gemäß koordinate.app/pricing.</Li>
        <Li>Zusätzliche Plätze stehen sofort zur Verfügung und werden für den Rest des Abrechnungszeitraums anteilig berechnet. Eine Verringerung der Platzzahl wird bei der nächsten Verlängerung wirksam.</Li>
        <Li>Höhe, Dauer und Umfang eines Rabatts ergeben sich aus dem Angebot. Dort steht auch, ob zusätzliche Plätze erfasst sind. Nach Ablauf des Rabatts gelten automatisch die regulären Abonnementpreise, sofern Sie nicht vor der Verlängerung kündigen.</Li>
        <Li>Abonnements verlängern sich automatisch, sofern sie nicht vor dem Verlängerungsdatum gekündigt werden.</Li>
        <Li>Wir behalten uns vor, die Preise mit einer Frist von 30 Tagen zu ändern.</Li>
        <Li>Für angebrochene Monate werden keine Erstattungen gewährt.</Li>
      </Section>

      <Section title="8. Datenspeicherung und Löschung">
        <P>
          Rohe GPS-Standortdaten werden nach 90 Tagen automatisch gelöscht. Arbeitssitzungen (geleistete Stunden) werden standardmäßig bis 6 Jahre nach Ablauf des Jahres, in dem sie erfasst wurden, aufbewahrt und danach anonymisiert oder gelöscht. Wenn Sie aufgrund Ihrer gesetzlichen Pflichten eine andere Aufbewahrungsfrist benötigen, teilen Sie uns dies schriftlich unter {CONTACT_EMAIL} mit.
        </P>
        <P>
          Wenn Ihr Abonnement endet, löschen wir Ihre Unternehmensdaten 90 Tage später, sofern Sie nicht eine frühere Löschung oder eine Verlängerung für den Datenexport verlangen. In dieser Zeit können Sie Ihre Daten aus der App exportieren oder uns schriftlich um eine frühere Löschung bitten. Gelöschte Daten können bis zu 90 Tage in verschlüsselten Backups unseres Hosting-Anbieters verbleiben. Koordinate ist kein Archiv: Sie sind dafür verantwortlich, Aufzeichnungen, die das Gesetz Ihnen zu führen vorschreibt, etwa zu Arbeitszeit und Lohnabrechnung, zu exportieren und aufzubewahren.
        </P>
      </Section>

      <Section title="9. Geistiges Eigentum">
        <P>
          Alle Rechte am Dienst, einschließlich Software, Design und Inhalten, stehen Koordinate zu oder sind an Koordinate lizenziert. Diese Bedingungen räumen Ihnen keine Rechte an unserem geistigen Eigentum ein, die über das beschränkte Recht zur Nutzung des Dienstes in dem hier beschriebenen Umfang hinausgehen.
        </P>
      </Section>

      <Section title="10. Gewährleistung">
        <P>
          Wir bemühen uns um eine hohe Verfügbarkeit des Dienstes. Wir können jedoch nicht garantieren, dass der Dienst ununterbrochen, fehlerfrei und frei von schädlichen Bestandteilen zur Verfügung steht. Gesetzliche Gewährleistungsrechte bleiben unberührt, soweit sie nicht wirksam beschränkt werden können.
        </P>
        <P>
          Koordinate erfasst Arbeitszeiten, Abwesenheiten und die von Ihnen eingegebenen Stunden. Koordinate berechnet keine Löhne, Entgeltfortzahlung im Krankheitsfall, Urlaubsentgelte, Abzüge oder Steuern und prüft nicht, ob Ihre Arbeitszeit- und Abwesenheitsregeln rechtmäßig sind. Als Arbeitgeber bleiben Sie für die Lohnabrechnung und für die Einhaltung der für Sie geltenden arbeits-, arbeitszeit- und tarifrechtlichen Vorschriften verantwortlich, in Deutschland etwa des Arbeitszeitgesetzes (ArbZG), des Entgeltfortzahlungsgesetzes (EFZG) und des Bundesurlaubsgesetzes (BUrlG), in Schweden etwa des Arbeitszeitgesetzes (Arbetstidslag 1982:673), des Krankenlohngesetzes (Lag om sjuklön 1991:1047) und des Urlaubsgesetzes (Semesterlag 1977:480).
        </P>
      </Section>

      <Section title="11. Haftungsbeschränkung">
        <NumLi n="11.1">Wir haften unbeschränkt für Vorsatz und grobe Fahrlässigkeit, für Schäden aus der Verletzung des Lebens, des Körpers oder der Gesundheit, nach dem Produkthaftungsgesetz, im Rahmen einer von uns ausdrücklich übernommenen Garantie sowie in allen anderen Fällen, in denen die Haftung gesetzlich nicht beschränkt werden kann.</NumLi>
        <NumLi n="11.2">Bei leichter Fahrlässigkeit haften wir nur bei Verletzung einer wesentlichen Vertragspflicht. Wesentliche Vertragspflichten sind solche, deren Erfüllung die ordnungsgemäße Durchführung des Vertrags überhaupt erst ermöglicht und auf deren Einhaltung Sie regelmäßig vertrauen dürfen, etwa die Bereitstellung des Dienstes und der Schutz Ihrer Daten. In diesen Fällen ist unsere Haftung auf den vorhersehbaren, vertragstypischen Schaden begrenzt.</NumLi>
        <NumLi n="11.3">In den Fällen von 11.2 ist unsere Gesamthaftung für alle in einem Vertragsjahr entstehenden Ansprüche auf den höheren der folgenden Beträge begrenzt: (a) die Entgelte, die Sie in den 12 Monaten vor dem schadensbegründenden Ereignis an uns gezahlt haben, oder (b) 25.000 EUR.</NumLi>
        <NumLi n="11.4">Im Übrigen ist unsere Haftung für leichte Fahrlässigkeit ausgeschlossen.</NumLi>
        <NumLi n="11.5">Diese Beschränkungen gelten auch für die persönliche Haftung unserer gesetzlichen Vertreter, Mitarbeiter und Erfüllungsgehilfen.</NumLi>
      </Section>

      <Section title="12. Vertragsübernahme">
        <P>
          Wir können diese Bedingungen einschließlich des AVV mit allen Rechten und Pflichten auf einen Rechtsnachfolger übertragen, der den Dienst weiter betreibt (zum Beispiel eine von uns gegründete Gesellschaft oder ein Unternehmen, das das Geschäft von Koordinate übernimmt). Wir informieren Sie mindestens 30 Tage vor der Übertragung schriftlich. Der Rechtsnachfolger muss mindestens das gleiche Datenschutzniveau gewährleisten. Wenn Sie der Übertragung widersprechen, können Sie Ihr Abonnement zum Zeitpunkt der Übertragung kündigen; im Voraus gezahlte Entgelte für den Zeitraum danach erstatten wir Ihnen. Sie dürfen diese Bedingungen nur mit unserer schriftlichen Zustimmung übertragen.
        </P>
      </Section>

      <Section title="13. Beendigung">
        <P>
          Wir können Ihren Zugang zum Dienst jederzeit sperren oder beenden, wenn Sie gegen diese Bedingungen verstoßen. Sie können Ihr Abonnement jederzeit über die Kontoeinstellungen kündigen.
        </P>
      </Section>

      <Section title="14. Anwendbares Recht und Gerichtsstand">
        <P>
          Diese Bedingungen unterliegen dem Recht der Bundesrepublik Deutschland. Gerichtsstand für alle Streitigkeiten aus oder im Zusammenhang mit diesen Bedingungen ist, soweit gesetzlich zulässig, Berlin. Verbraucherschutzvorschriften der EU bleiben unberührt.
        </P>
      </Section>

      <Section title="15. Änderungen dieser Bedingungen">
        <P>
          Wir können diese Bedingungen von Zeit zu Zeit aktualisieren. Über wesentliche Änderungen informieren wir Sie mindestens 14 Tage vor ihrem Inkrafttreten per E-Mail oder durch einen Hinweis in der App. Die weitere Nutzung des Dienstes nach diesem Zeitpunkt gilt als Zustimmung zu den geänderten Bedingungen.
        </P>
      </Section>

      <Section title="16. Sprache">
        <P>
          Diese Bedingungen sind auf Deutsch und auf Englisch verfügbar. Bei Abweichungen ist die deutsche Fassung maßgeblich.
        </P>
      </Section>

      <Section title="17. Kontakt">
        <P>
          Bei Fragen zu diesen Bedingungen erreichen Sie uns unter:{'\n'}{CONTACT_EMAIL}{'\n'}koordinate.app
        </P>
      </Section>
    </LegalPage>
  );
}
