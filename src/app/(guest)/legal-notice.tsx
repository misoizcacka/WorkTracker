import React from 'react';
import { ScrollView, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '../../components/Themed';
import { theme } from '../../theme';
import { Link } from 'expo-router';
import { GuestHeader } from '~/components/GuestHeader';
import { GuestFooter } from '~/components/GuestFooter';
import { useTranslation } from 'react-i18next';
import LegalNoticeDe from '../../components/legal/LegalNoticeDe';

export default function Impressum() {
  const { i18n } = useTranslation();
  if (i18n.language?.startsWith('de')) return <LegalNoticeDe />;
  return (
    <View style={styles.container}>
      <GuestHeader variant="content" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
        <Text style={styles.pageTitle} fontType="bold">Legal Notice</Text>
        <Text style={styles.subtitle} fontType="regular">Impressum – Information pursuant to §5 DDG (Digitale-Dienste-Gesetz)</Text>

        {/* Provider */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Service Provider</Text>
          <Text style={styles.value} fontType="regular">Milos Bugaric</Text>
          <Text style={styles.value} fontType="regular">Operating as: Einzelunternehmer (sole trader)</Text>
          <Text style={styles.value} fontType="regular">Trading name: Koordinate</Text>
        </View>

        {/* Address */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Registered Address</Text>
          <Text style={styles.value} fontType="regular">Scharnweberstrasse 23</Text>
          <Text style={styles.value} fontType="regular">12459 Berlin</Text>
          <Text style={styles.value} fontType="regular">Germany</Text>
        </View>

        {/* Contact */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Contact</Text>
          <Text style={styles.value} fontType="regular">Phone: +49 176 41700099</Text>
          <Text style={styles.value} fontType="regular">Email: info@koordinate.app</Text>
          <Text style={styles.value} fontType="regular">Website: https://koordinate.app</Text>
        </View>

        {/* Tax */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">VAT ID</Text>
          <Text style={styles.value} fontType="regular">
            VAT identification number pursuant to §27a UStG: DE465727071
          </Text>
        </View>

        {/* Responsible for content */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Responsible for Content (§18 Abs. 2 MStV)</Text>
          <Text style={styles.value} fontType="regular">Milos Bugaric</Text>
          <Text style={styles.value} fontType="regular">Scharnweberstrasse 23, 12459 Berlin, Germany</Text>
        </View>

        {/* Dispute resolution (the EU ODR platform was discontinued on 20 July 2025) */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Consumer Dispute Resolution</Text>
          <Text style={styles.body} fontType="regular">
            We are not obliged to participate in dispute resolution proceedings before a consumer arbitration board and do not voluntarily do so.
          </Text>
        </View>

        {/* Disclaimer */}
        <View style={styles.section}>
          <Text style={styles.label} fontType="bold">Disclaimer</Text>
          <Text style={styles.body} fontType="regular">
            The contents of this website have been prepared with the utmost care. However, we cannot guarantee the accuracy, completeness, or timeliness of the information provided. As a service provider, we are responsible for our own content on these pages in accordance with the general laws. We are not obliged to monitor transmitted or stored third-party information or to investigate circumstances that indicate illegal activity (Art. 8 of Regulation (EU) 2022/2065, Digital Services Act).
          </Text>
        </View>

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
    maxWidth: 640,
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
    fontSize: 13,
    color: theme.colors.disabledText,
    marginBottom: theme.spacing(5),
  },
  section: {
    marginBottom: theme.spacing(4),
    gap: theme.spacing(0.5),
  },
  label: {
    fontSize: 13,
    color: theme.colors.headingText,
    marginBottom: theme.spacing(1),
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  value: {
    fontSize: 15,
    color: theme.colors.bodyText,
    lineHeight: 24,
  },
  body: {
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
