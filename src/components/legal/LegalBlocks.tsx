import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Link } from 'expo-router';
import { Text } from '../Themed';
import { theme } from '../../theme';
import { GuestHeader } from '../GuestHeader';
import { GuestFooter } from '../GuestFooter';

/**
 * Building blocks for the German legal pages. The look matches the English pages
 * (privacy.tsx, terms.tsx, dpa.tsx, legal-notice.tsx in app/(guest)).
 */

export function LegalPage({
  title,
  subtitle,
  updated,
  backLabel = 'Zurück zur Startseite',
  maxWidth = 760,
  children,
}: {
  title: string;
  subtitle?: string;
  updated?: string;
  backLabel?: string;
  maxWidth?: number;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.container}>
      <GuestHeader variant="content" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.inner, { maxWidth }]}>
          <Text style={styles.pageTitle} fontType="bold">{title}</Text>
          {!!subtitle && <Text style={styles.subtitle} fontType="regular">{subtitle}</Text>}
          {!!updated && <Text style={styles.lastUpdated} fontType="regular">{updated}</Text>}
          {children}
          <View style={styles.footer}>
            <Link href="/(guest)" asChild>
              <TouchableOpacity>
                <Text style={styles.footerLink} fontType="regular">{'←'} {backLabel}</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </View>
        <GuestFooter />
      </ScrollView>
    </View>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} fontType="bold">{title}</Text>
      {children}
    </View>
  );
}

export function Sub({ children }: { children: React.ReactNode }) {
  return <Text style={styles.subheading} fontType="bold">{children}</Text>;
}

export function P({ children }: { children: React.ReactNode }) {
  return <Text style={styles.paragraph} fontType="regular">{children}</Text>;
}

export function B({ children }: { children: React.ReactNode }) {
  return <Text fontType="bold">{children}</Text>;
}

export function Li({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.listItem}>
      <Text style={styles.bullet} fontType="regular">{'•'}</Text>
      <Text style={styles.listText} fontType="regular">{children}</Text>
    </View>
  );
}

export function NumLi({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <View style={styles.listItem}>
      <Text style={styles.bullet} fontType="regular">{n}</Text>
      <Text style={styles.listText} fontType="regular">{children}</Text>
    </View>
  );
}

export function InlineLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href as any} asChild>
      <Text style={styles.inlineLink} fontType="regular">{children}</Text>
    </Link>
  );
}

export function Table({
  head,
  rows,
  flex,
}: {
  head: string[];
  rows: string[][];
  flex: number[];
}) {
  return (
    <View style={styles.table}>
      <View style={styles.tableHeader}>
        {head.map((h, i) => (
          <Text key={i} style={[styles.tableCell, styles.tableCellHeader, { flex: flex[i] }]} fontType="bold">{h}</Text>
        ))}
      </View>
      {rows.map((row, r) => (
        <View key={r} style={[styles.tableRow, r % 2 === 0 && styles.tableRowAlt]}>
          {row.map((cell, i) => (
            <Text key={i} style={[styles.tableCell, { flex: flex[i] }]} fontType={i === 0 ? 'medium' : 'regular'}>{cell}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

export function NoticeBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.noticeBox}>
      <Text style={styles.noticeTitle} fontType="bold">{title}</Text>
      <Text style={styles.noticeText} fontType="regular">{children}</Text>
    </View>
  );
}

/** Label and value block used on the Impressum page. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.fieldLabel} fontType="bold">{label}</Text>
      {children}
    </View>
  );
}

export function Value({ children }: { children: React.ReactNode }) {
  return <Text style={styles.value} fontType="regular">{children}</Text>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.pageBackground },
  content: { width: '100%' },
  inner: {
    width: '100%',
    alignSelf: 'center',
    padding: theme.spacing(6),
    paddingBottom: theme.spacing(12),
  },
  pageTitle: { fontSize: 36, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
  subtitle: { fontSize: 14, color: theme.colors.bodyText, marginBottom: theme.spacing(1), lineHeight: 22 },
  lastUpdated: { fontSize: 13, color: theme.colors.disabledText, marginBottom: theme.spacing(5) },
  section: { marginTop: theme.spacing(5) },
  sectionTitle: { fontSize: 18, color: theme.colors.headingText, marginBottom: theme.spacing(2) },
  subheading: { fontSize: 14, color: theme.colors.headingText, marginTop: theme.spacing(2), marginBottom: theme.spacing(1) },
  paragraph: { fontSize: 15, color: theme.colors.bodyText, lineHeight: 24, marginBottom: theme.spacing(2) },
  listItem: { flexDirection: 'row', gap: theme.spacing(1.5), marginBottom: theme.spacing(1.5), paddingLeft: theme.spacing(1) },
  bullet: { fontSize: 15, color: theme.colors.bodyText, lineHeight: 24, minWidth: 28 },
  listText: { flex: 1, fontSize: 15, color: theme.colors.bodyText, lineHeight: 24 },
  inlineLink: { color: theme.colors.primary, textDecorationLine: 'underline' },
  table: {
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    marginBottom: theme.spacing(3),
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: theme.colors.primaryMuted,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderColor,
  },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: theme.colors.borderColor },
  tableRowAlt: { backgroundColor: theme.colors.pageBackground },
  tableCell: { padding: theme.spacing(1.5), fontSize: 13, color: theme.colors.bodyText, lineHeight: 20 },
  tableCellHeader: { fontSize: 13, color: theme.colors.headingText },
  noticeBox: {
    borderWidth: 1,
    borderColor: theme.colors.borderColor,
    borderRadius: theme.radius.md,
    padding: theme.spacing(3),
    backgroundColor: theme.colors.pageBackground,
    marginTop: theme.spacing(2),
  },
  noticeTitle: { fontSize: 13, color: theme.colors.headingText, letterSpacing: 0.5, marginBottom: theme.spacing(1) },
  noticeText: { fontSize: 14, color: theme.colors.bodyText, lineHeight: 22 },
  fieldLabel: { fontSize: 13, color: theme.colors.disabledText, marginBottom: theme.spacing(1), letterSpacing: 0.4 },
  value: { fontSize: 15, color: theme.colors.headingText, lineHeight: 24 },
  footer: { marginTop: theme.spacing(10), alignItems: 'center', gap: theme.spacing(2) },
  footerLink: { fontSize: 14, color: theme.colors.primary },
});
