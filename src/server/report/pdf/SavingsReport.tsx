/* eslint-disable jsx-a11y/alt-text -- React PDF Image is not an HTML image. */
import {
  Document,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { savingsReportCopy } from "~/lib/savingsReportCopy";
import { brandBand } from "../brandStyle";
import type { SavingsReportData } from "../savingsReport";

const styles = StyleSheet.create({
  page: {
    padding: 46,
    color: "#171b23",
    fontFamily: "Helvetica",
    fontSize: 11,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 15,
    borderBottomWidth: 2,
  },
  logo: { width: 85, height: 30, objectFit: "contain" },
  name: { fontSize: 14, flexShrink: 1 },
  headline: {
    fontSize: 34,
    letterSpacing: -1.2,
    marginTop: 32,
    marginBottom: 10,
  },
  body: { color: "#505967", lineHeight: 1.4 },
  metrics: {
    marginTop: 24,
    borderBottomWidth: 1,
    borderBottomColor: "#e1e4e9",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#e1e4e9",
  },
  amount: { width: "34%", fontSize: 16, fontFamily: "Helvetica-Bold" },
  label: { flex: 1, color: "#505967" },
  section: { fontSize: 15, marginTop: 25, marginBottom: 9 },
  action: { flex: 1 },
  seats: { width: 70, color: "#505967" },
  actionAmount: {
    width: 100,
    textAlign: "right",
    fontFamily: "Helvetica-Bold",
  },
  footer: {
    marginTop: "auto",
    paddingTop: 20,
    color: "#505967",
    fontSize: 10,
    lineHeight: 1.4,
  },
});

export function SavingsReport({ report }: { report: SavingsReportData }) {
  const copy = savingsReportCopy(report);
  const branding = report.branding;
  return (
    <Document title={copy.headline} author={branding?.name ?? "LicenseMeter"}>
      <Page size="A4" style={styles.page}>
        <View
          style={[
            styles.header,
            {
              borderBottomColor: brandBand(branding?.color ?? null).background,
            },
          ]}
        >
          {branding?.logo && <Image src={branding.logo} style={styles.logo} />}
          <Text style={styles.name}>{branding?.name ?? "LicenseMeter"}</Text>
        </View>
        <Text style={styles.headline}>{copy.headline}</Text>
        <Text style={styles.body}>{copy.explanation}</Text>
        <View style={styles.metrics}>
          {copy.metrics.map(({ amount, label }) => (
            <View style={styles.row} key={label} wrap={false}>
              <Text style={styles.amount}>{amount}</Text>
              <Text style={styles.label}>{label}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.section}>Top savings actions</Text>
        {copy.actions.length === 0 && (
          <Text style={styles.body}>No savings actions in this month.</Text>
        )}
        {copy.actions.map(({ product, seats, amount }, index) => (
          <View style={styles.row} key={index} wrap={false}>
            <Text style={styles.action}>{product}</Text>
            <Text style={styles.seats}>{seats}</Text>
            <Text style={styles.actionAmount}>{amount}</Text>
          </View>
        ))}
        <Text style={styles.footer}>
          {branding?.footer ?? "Generated with LicenseMeter"}
        </Text>
      </Page>
    </Document>
  );
}

export const renderSavingsReportPdf = (report: SavingsReportData) =>
  renderToBuffer(<SavingsReport report={report} />);
