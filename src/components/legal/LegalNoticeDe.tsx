import React from 'react';
import { LegalPage, Field, Value } from './LegalBlocks';
import { Text } from '../Themed';
import { StyleSheet } from 'react-native';
import { theme } from '../../theme';

/** Deutsche Fassung des Impressums. Inhalt wie in app/(guest)/legal-notice.tsx. */
export default function LegalNoticeDe() {
  return (
    <LegalPage
      title="Impressum"
      subtitle="Angaben gemäß § 5 DDG (Digitale-Dienste-Gesetz)"
      maxWidth={640}
    >
      <Field label="Diensteanbieter">
        <Value>Milos Bugaric</Value>
        <Value>Rechtsform: Einzelunternehmer</Value>
        <Value>Handelsname: Koordinate</Value>
      </Field>

      <Field label="Anschrift">
        <Value>Scharnweberstrasse 23</Value>
        <Value>12459 Berlin</Value>
        <Value>Deutschland</Value>
      </Field>

      <Field label="Kontakt">
        <Value>Telefon: +49 176 41700099</Value>
        <Value>E-Mail: info@koordinate.app</Value>
        <Value>Website: https://koordinate.app</Value>
      </Field>

      <Field label="Umsatzsteuer-ID">
        <Value>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: DE465727071</Value>
      </Field>

      <Field label="Verantwortlich für den Inhalt (§ 18 Abs. 2 MStV)">
        <Value>Milos Bugaric</Value>
        <Value>Scharnweberstrasse 23, 12459 Berlin, Deutschland</Value>
      </Field>

      <Field label="Verbraucherstreitbeilegung">
        <Text style={styles.body} fontType="regular">
          Wir sind weder verpflichtet noch bereit, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.
        </Text>
      </Field>

      <Field label="Haftungsausschluss">
        <Text style={styles.body} fontType="regular">
          Die Inhalte dieser Website wurden mit größter Sorgfalt erstellt. Für die Richtigkeit, Vollständigkeit und Aktualität der Inhalte können wir jedoch keine Gewähr übernehmen. Als Diensteanbieter sind wir für eigene Inhalte auf diesen Seiten nach den allgemeinen Gesetzen verantwortlich. Wir sind nicht verpflichtet, übermittelte oder gespeicherte fremde Informationen zu überwachen oder nach Umständen zu forschen, die auf eine rechtswidrige Tätigkeit hinweisen (Art. 8 der Verordnung (EU) 2022/2065, Gesetz über digitale Dienste).
        </Text>
      </Field>
    </LegalPage>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, color: theme.colors.bodyText, lineHeight: 24 },
});
