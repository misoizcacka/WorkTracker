import React, { useState, useEffect, useContext, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Platform, Pressable } from 'react-native';
import { Text } from '../../../components/Themed';
import AnimatedScreen from '../../../components/AnimatedScreen';
import { theme } from '../../../theme';
import { supabase } from '../../../utils/supabase';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import moment from 'moment';
import * as XLSX from 'xlsx-js-style';
import { exportWorkbookToExcel } from '../../../utils/exportHelpers';
import { EmployeesContext, EmployeesContextType } from '../../../context/EmployeesContext';
import { useSession } from '../../../context/AuthContext';
import { Button } from '../../../components/Button';
import { SkeletonBlock, SkeletonGroup } from '../../../components/Skeleton';
import CrossPlatformDatePicker from '../../../components/CrossPlatformDatePicker';
import { getCurrencySymbol } from '../../../utils/currency';
import { useTranslation } from 'react-i18next';

interface PayrollReportItem {
  worker_id: string;
  employee_number: string | null;  // Human-readable employee number (e.g., "1001", "E-0042")
  worker_name: string;
  total_work_hours: number;
  time_off_hours: number;           // Time off hours (sick leave, vacation, etc.)
  total_break_minutes: number;
  total_correction_minutes: number;
  payable_hours: number;
  effective_hourly_rate: number | null; // null if no rate set for this month
  total_pay: number | null;             // null if no rate set for this month
}

const PayrollReport = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { employees } = useContext(EmployeesContext) as EmployeesContextType;
  const { userCompanyName, userCompanyCountry, userRole } = useSession();
  // Hourly rates and pay are owner-only (the database also blanks them for managers).
  const showPay = userRole === 'owner';
  const currency = getCurrencySymbol(userCompanyCountry);
  const visibleWorkerIds = useMemo(() => new Set(employees.filter(employee => employee.role === 'worker').map(employee => employee.id)), [employees]);
  const showDATEVExport = userCompanyCountry === 'DE' || userCompanyCountry === 'AT';
  
  // The dashboard's "Run payroll" opens a month with ?year=2026&month=11 (1-12).
  const params = useLocalSearchParams<{ year?: string; month?: string }>();
  const paramMonth = (() => {
    const year = Number(params.year);
    const month = Number(params.month);
    return Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12 && year >= 2000
      ? { year, month }
      : null;
  })();

  // Date range mode: 'month' or 'custom'
  const [dateMode, setDateMode] = useState<'month' | 'custom'>('month');
  const [selectedSegmentIndex, setSelectedSegmentIndex] = useState(0);
  const [selectedMonth, setSelectedMonth] = useState(paramMonth?.month ?? moment().month() + 1);
  const [selectedYear, setSelectedYear] = useState(paramMonth?.year ?? moment().year());
  const [startDate, setStartDate] = useState(moment().startOf('month').toDate());
  const [endDate, setEndDate] = useState(moment().endOf('month').toDate());

  useEffect(() => {
    if (!paramMonth) return;
    setDateMode('month');
    setSelectedSegmentIndex(0);
    setSelectedYear(paramMonth.year);
    setSelectedMonth(paramMonth.month);
  }, [params.year, params.month]);
  
  const [reportData, setReportData] = useState<PayrollReportItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  useEffect(() => {
    const fetchReportData = async () => {
      setLoading(true);
      
      let data, error;
      
      if (dateMode === 'month') {
        const result = await supabase.rpc('get_monthly_payroll_report', {
          report_year: selectedYear,
          report_month: selectedMonth,
        });
        data = result.data;
        error = result.error;
      } else {
        // Custom date range
        const workerIds = Array.from(visibleWorkerIds);
        const result = await supabase.rpc('get_monthly_payroll_report', {
          p_worker_ids: workerIds,
          p_start_date: moment(startDate).format('YYYY-MM-DD'),
          p_end_date: moment(endDate).format('YYYY-MM-DD'),
        });
        data = result.data;
        error = result.error;
      }

      if (error) {
        console.error('Error fetching payroll report:', error);
        setReportData([]);
      } else {
        // Map the data to ensure consistent field names (custom range returns worker_full_name)
        const normalizedData = (data || []).map((row: any) => ({
          ...row,
          worker_name: row.worker_name || row.worker_full_name,
        }));
        setReportData(
          normalizedData.filter((row: PayrollReportItem) => visibleWorkerIds.has(row.worker_id))
        );
      }
      setLoading(false);
    };

    fetchReportData();
  }, [dateMode, selectedMonth, selectedYear, startDate, endDate, visibleWorkerIds]);

  const handlePrevMonth = () => {
    const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).subtract(1, 'month');
    setSelectedYear(newDate.year());
    setSelectedMonth(newDate.month() + 1);
  };

  const handleNextMonth = () => {
    const newDate = moment({ year: selectedYear, month: selectedMonth - 1 }).add(1, 'month');
    setSelectedYear(newDate.year());
    setSelectedMonth(newDate.month() + 1);
  };

  const totalWorkHours = reportData.reduce((sum: number, item) => sum + (item.total_work_hours || 0), 0);
  const totalTimeOffHours = reportData.reduce((sum: number, item) => sum + (item.time_off_hours || 0), 0);
  const totalBreakMinutes = reportData.reduce((sum: number, item) => sum + (item.total_break_minutes || 0), 0);
  const totalCorrectionMinutes = reportData.reduce((sum: number, item) => sum + (item.total_correction_minutes || 0), 0);
  const totalPayableHours = reportData.reduce((sum: number, item) => sum + (item.payable_hours || 0), 0);
  const totalPayableMoney = reportData.reduce((sum: number, item) => sum + (item.total_pay || 0), 0);
  
  const period = dateMode === 'month' 
    ? moment({ year: selectedYear, month: selectedMonth - 1 })
    : null;
  const periodLabel = dateMode === 'month' 
    ? period!.format('MMMM YYYY')
    : `${moment(startDate).format('MMM D, YYYY')} - ${moment(endDate).format('MMM D, YYYY')}`;
  const generatedAt = moment().format('MMM D, YYYY HH:mm');
  const reportCompanyName = userCompanyName || 'Company';

  const columnDefinitions = [
    ['Employee Name', 'Worker included in this payroll period.'],
    ['Total Work Hours', 'Total clocked work time before break deductions and manual corrections.'],
    ['Time Off Hours', 'Paid time off hours (sick leave, vacation, holidays, etc.).'],
    ['Break Time (min)', 'Total unpaid break minutes recorded during the period.'],
    ['Correction (min)', 'Manual adjustment minutes. Positive values add payable time; negative values remove payable time.'],
    ['Payable Hours', 'Final payable hours after breaks and corrections. This is the main payroll figure.'],
    ...(showPay ? [
      ['Hourly Rate', 'Enter the hourly pay rate for this worker (manual entry).'],
      ['Total Pay', 'Calculated total pay for the period (Payable Hours × Hourly Rate).'],
    ] : []),
  ];

  const excelColors = {
    primary: '1A1A1C',   // Deep charcoal (headingText)
    primaryMuted: 'F3F4F6', // Very light gray for subtle headers
    accent: 'BEBEBE',    // App border color
    dark: '1A1A1C',      // Deep charcoal
    slate: '3A3A3C',     // bodyText
    border: 'D1D5DB',    // Standard clean border
    page: 'F9FAFB',      // Near-white background
    success: '16A34A',   // App success green
    danger: 'DC2626',    // App danger red
    white: 'FFFFFF',
  };

  const thinBorder = {
    top: { style: 'thin', color: { rgb: excelColors.border } },
    bottom: { style: 'thin', color: { rgb: excelColors.border } },
    left: { style: 'thin', color: { rgb: excelColors.border } },
    right: { style: 'thin', color: { rgb: excelColors.border } },
  };

  const mergeStyle = (...styles: any[]) => Object.assign({}, ...styles);

  const solidFill = (rgb: string) => ({ patternType: 'solid', fgColor: { rgb } });

  const setCellStyle = (sheet: XLSX.WorkSheet, address: string, style: any) => {
    if (!sheet[address]) return;
    sheet[address].s = mergeStyle(sheet[address].s || {}, style);
  };

  const styleRow = (sheet: XLSX.WorkSheet, rowIndex: number, fromCol: number, toCol: number, style: any) => {
    for (let col = fromCol; col <= toCol; col += 1) {
      setCellStyle(sheet, XLSX.utils.encode_cell({ r: rowIndex, c: col }), style);
    }
  };

  const styleColumn = (sheet: XLSX.WorkSheet, colIndex: number, fromRow: number, toRow: number, style: any) => {
    for (let row = fromRow; row <= toRow; row += 1) {
      setCellStyle(sheet, XLSX.utils.encode_cell({ r: row, c: colIndex }), style);
    }
  };

  const applyWorkbookStyling = (summarySheet: XLSX.WorkSheet, payrollSheet: XLSX.WorkSheet, definitionsSheet: XLSX.WorkSheet) => {
    // Use a single standard system font to avoid file corruption
    const fontName = 'Segoe UI';
    
    const titleStyle = {
      font: { bold: true, sz: 20, color: { rgb: excelColors.primary }, name: fontName },
      alignment: { horizontal: 'left', vertical: 'center' },
    };
    const labelStyle = {
      font: { bold: true, color: { rgb: excelColors.slate }, sz: 10, name: fontName },
      fill: solidFill(excelColors.page),
      border: thinBorder,
      alignment: { vertical: 'center', indent: 1 },
    };
    const valueStyle = {
      font: { color: { rgb: excelColors.dark }, sz: 10, name: fontName },
      border: thinBorder,
      alignment: { vertical: 'center', indent: 1 },
    };
    const sectionHeaderStyle = {
      font: { bold: true, color: { rgb: excelColors.primary }, sz: 11, name: fontName },
      fill: solidFill(excelColors.primaryMuted),
      border: {
        bottom: { style: 'thin', color: { rgb: excelColors.primary } },
      },
      alignment: { vertical: 'center', indent: 1 },
    };
    const tableHeaderStyle = {
      font: { bold: true, color: { rgb: excelColors.primary }, sz: 10, name: fontName },
      fill: solidFill(excelColors.primaryMuted),
      border: {
        top: { style: 'thin', color: { rgb: excelColors.border } },
        bottom: { style: 'medium', color: { rgb: excelColors.primary } },
      },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    };
    const tableCellStyle = {
      border: {
        bottom: { style: 'thin', color: { rgb: excelColors.border } },
      },
      alignment: { vertical: 'center', indent: 1 },
      font: { sz: 10, color: { rgb: excelColors.dark }, name: fontName },
    };
    const numericStyle = {
      ...tableCellStyle,
      alignment: { horizontal: 'right', vertical: 'center', indent: 1 },
      numFmt: '0.00',
    };
    const integerStyle = {
      ...tableCellStyle,
      alignment: { horizontal: 'right', vertical: 'center', indent: 1 },
      numFmt: '0',
    };
    const decimalStyle = {
      ...numericStyle,
      numFmt: '#,##0.00',
    };

    // --- Summary Sheet Styling ---
    summarySheet['!rows'] = [
      { hpt: 40 }, { hpt: 25 }, { hpt: 25 }, { hpt: 25 }, { hpt: 15 },
      { hpt: 30 }, { hpt: 25 }, { hpt: 25 }, { hpt: 25 }, { hpt: 25 }, { hpt: 30 }, { hpt: 35 },
      { hpt: 15 }, { hpt: 30 }, { hpt: 25 }, { hpt: 25 }, { hpt: 25 },
    ];
    styleRow(summarySheet, 0, 0, 1, titleStyle);
    [1, 2, 3].forEach(row => {
      setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: row, c: 0 }), labelStyle);
      setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: row, c: 1 }), valueStyle);
    });
    styleRow(summarySheet, 5, 0, 1, sectionHeaderStyle);
    [6, 7, 8, 9].forEach(row => {
      setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: row, c: 0 }), labelStyle);
      setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: row, c: 1 }), valueStyle);
    });
    // Totals in Summary
    setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: 10, c: 0 }), {
      ...labelStyle,
      fill: solidFill(excelColors.primary),
      font: { bold: true, color: { rgb: excelColors.white }, name: fontName },
    });
    setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: 10, c: 1 }), {
      ...valueStyle,
      font: { bold: true, sz: 12, color: { rgb: excelColors.primary }, name: fontName },
      fill: solidFill(excelColors.primaryMuted),
      numFmt: '#,##0.00',
    });
    
    // Total Payable Amount in Summary
    setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: 11, c: 0 }), {
      ...labelStyle,
      fill: solidFill(excelColors.success),
      font: { bold: true, color: { rgb: excelColors.white }, sz: 11, name: fontName },
    });
    setCellStyle(summarySheet, XLSX.utils.encode_cell({ r: 11, c: 1 }), {
      ...valueStyle,
      font: { bold: true, sz: 14, color: { rgb: excelColors.success }, name: fontName },
      fill: solidFill('#E8F5E9'),
      alignment: { horizontal: 'right', vertical: 'center', indent: 1 },
    });

    styleRow(summarySheet, 12, 0, 1, sectionHeaderStyle);
    [13, 14, 15].forEach(row => {
      styleRow(summarySheet, row, 0, 1, {
        font: { color: { rgb: excelColors.slate }, italic: true, sz: 9, name: fontName },
        border: { bottom: { style: 'hair', color: { rgb: excelColors.border } } },
        alignment: { wrapText: true, vertical: 'center', indent: 1 },
      });
    });

    // --- Payroll Sheet Styling ---
    if (!payrollSheet['!rows']) payrollSheet['!rows'] = [];
    payrollSheet['!rows'][0] = { hpt: 35 };
    styleRow(payrollSheet, 0, 0, 7, tableHeaderStyle);
    const payrollRange = XLSX.utils.decode_range(payrollSheet['!ref'] || 'A1:H1');
    
    for (let row = 1; row <= payrollRange.e.r; row += 1) {
      payrollSheet['!rows'][row] = { hpt: 28 };
      
      const cellAddress = XLSX.utils.encode_cell({ r: row, c: 0 });
      const cellValue = payrollSheet[cellAddress]?.v;
      const isSpacer = !cellValue;
      const isTotals = cellValue === 'Totals';
      if (isSpacer) continue;

      const rowFill = isTotals 
        ? solidFill(excelColors.primaryMuted) 
        : (row % 2 === 0 ? solidFill(excelColors.white) : solidFill(excelColors.page));
      
      const rowFontColor = excelColors.dark;

      styleRow(payrollSheet, row, 0, 7, {
        ...tableCellStyle,
        fill: rowFill,
        font: { bold: isTotals, color: { rgb: rowFontColor }, sz: 10, name: fontName },
        border: isTotals ? { top: { style: 'medium', color: { rgb: excelColors.primary } } } : tableCellStyle.border
      });

      styleColumn(payrollSheet, 1, row, row, { ...numericStyle, fill: rowFill });
      styleColumn(payrollSheet, 2, row, row, { ...numericStyle, fill: rowFill });
      styleColumn(payrollSheet, 3, row, row, { ...integerStyle, fill: rowFill });
      styleColumn(payrollSheet, 4, row, row, { ...integerStyle, fill: rowFill });
      styleColumn(payrollSheet, 5, row, row, { 
        ...numericStyle, 
        fill: isTotals ? rowFill : solidFill(excelColors.page),
        font: { bold: true, color: { rgb: excelColors.primary }, name: fontName } 
      });

      styleColumn(payrollSheet, 6, row, row, { ...decimalStyle, fill: rowFill });
      styleColumn(payrollSheet, 7, row, row, {
        ...decimalStyle,
        font: { bold: true, color: { rgb: isTotals ? excelColors.primary : excelColors.success }, name: fontName },
        fill: rowFill
      });

      if (!isTotals) {
        const correctionValue = Number(payrollSheet[XLSX.utils.encode_cell({ r: row, c: 4 })]?.v || 0);
        setCellStyle(payrollSheet, XLSX.utils.encode_cell({ r: row, c: 4 }), {
          ...integerStyle,
          font: { color: { rgb: correctionValue < 0 ? excelColors.danger : excelColors.success }, name: fontName },
          fill: rowFill
        });
      }
    }
    payrollSheet['!autofilter'] = { ref: showPay ? 'A1:H1' : 'A1:F1' };

    // --- Column Guide Styling ---
    styleRow(definitionsSheet, 0, 0, 1, tableHeaderStyle);
    definitionsSheet['!rows'] = [{ hpt: 30 }];
    const definitionsRange = XLSX.utils.decode_range(definitionsSheet['!ref'] || 'A1:B1');
    for (let row = 1; row <= definitionsRange.e.r; row += 1) {
      definitionsSheet['!rows'][row] = { hpt: 25 };
      styleRow(definitionsSheet, row, 0, 1, {
        ...tableCellStyle,
        fill: solidFill(row % 2 === 0 ? excelColors.page : excelColors.white),
        alignment: { wrapText: true, vertical: 'center', indent: 1 },
      });
      setCellStyle(definitionsSheet, XLSX.utils.encode_cell({ r: row, c: 0 }), {
        ...tableCellStyle,
        font: { bold: true, color: { rgb: excelColors.dark }, sz: 10, name: fontName },
        fill: solidFill(row % 2 === 0 ? excelColors.page : excelColors.white),
      });
    }
  };

  const handleExportDATEV = async () => {
    if (reportData.length === 0) return;

    // DATEV CSV Format Requirements:
    // - Semicolon delimiter (;)
    // - German decimal separator (comma)
    // - German date format (DD.MM.YYYY)
    // - Text fields in quotes
    // - CR/LF line endings (\r\n)
    
    const periodStart = dateMode === 'month'
      ? moment({ year: selectedYear, month: selectedMonth - 1 }).startOf('month')
      : moment(startDate);
    const periodEnd = dateMode === 'month'
      ? moment({ year: selectedYear, month: selectedMonth - 1 }).endOf('month')
      : moment(endDate);

    // DATEV Column Headers (German)
    const headers = [
      'Personalnummer',       // Employee ID
      'Name',                 // Employee Name
      'Datum Von',            // Period Start Date
      'Datum Bis',            // Period End Date
      'Arbeitsstunden',       // Total Work Hours
      'Freistellungsstunden', // Time Off Hours
      'Pausenminuten',        // Break Minutes
      'Korrekturminuten',     // Correction Minutes
      'Abrechnungsstunden',   // Payable Hours
      ...(showPay ? [
        'Stundenlohn',        // Hourly Rate
        'Gesamtbetrag',       // Total Pay
      ] : []),
    ];

    // Helper function to format numbers German-style (comma as decimal separator)
    const formatGermanNumber = (num: number | null): string => {
      if (num === null) return '';
      return num.toFixed(2).replace('.', ',');
    };

    // Helper function to format dates German-style (DD.MM.YYYY)
    const formatGermanDate = (date: moment.Moment): string => {
      return date.format('DD.MM.YYYY');
    };

    // Build CSV rows
    const rows = reportData.map((item) => {
      // Use employee_number if available, fallback to worker_id if not set
      const personalnummer = item.employee_number || item.worker_id;
      
      return [
        `"${personalnummer}"`,
        `"${item.worker_name}"`,
        `"${formatGermanDate(periodStart)}"`,
        `"${formatGermanDate(periodEnd)}"`,
        formatGermanNumber(item.total_work_hours),
        formatGermanNumber(item.time_off_hours || 0),
        item.total_break_minutes.toString(),
        item.total_correction_minutes.toString(),
        formatGermanNumber(item.payable_hours),
        ...(showPay ? [
          formatGermanNumber(item.effective_hourly_rate),
          formatGermanNumber(item.total_pay),
        ] : []),
      ].join(';');
    });

    // Combine headers and data
    const csvContent = [
      headers.map(h => `"${h}"`).join(';'),
      ...rows
    ].join('\r\n');

    // Create blob with BOM for proper Excel import
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });

    // Generate filename
    const fileName = `DATEV_Lohnabrechnung_${dateMode === 'month' 
      ? moment({ year: selectedYear, month: selectedMonth - 1 }).format('YYYY_MM')
      : `${moment(startDate).format('YYYY-MM-DD')}_bis_${moment(endDate).format('YYYY-MM-DD')}`}.csv`;

    // Download file
    if (Platform.OS === 'web') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(link.href);
    } else {
      // For mobile, use the same sharing logic as Excel export
      const FileSystem = require('expo-file-system');
      const Sharing = require('expo-sharing');
      
      const fileUri = `${FileSystem.documentDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, BOM + csvContent, {
        encoding: FileSystem.EncodingType.UTF8
      });
      
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: 'Export DATEV CSV'
        });
      }
    }
  };

  const handleExportExcel = async () => {
    if (reportData.length === 0) return;

    const wb = XLSX.utils.book_new();

    const summaryRows = [
      ['KOORDINATE OFFICIAL PAYROLL REPORT'],
      ['Organization', reportCompanyName],
      ['Reporting Period', periodLabel],
      ['Generated On', generatedAt],
      [],
      ['PAYROLL SUMMARY'],
      ['Total Employees', reportData.length],
      ['Total Cumulative Hours', Number(totalWorkHours.toFixed(2))],
      ['Total Time Off Hours', Number(totalTimeOffHours.toFixed(2))],
      ['Total Break Deductions (min)', totalBreakMinutes],
      ['Total Manual Corrections (min)', totalCorrectionMinutes],
      ['FINAL PAYABLE HOURS', Number(totalPayableHours.toFixed(2))],
      ['TOTAL PAYABLE AMOUNT', showPay ? `${currency}${totalPayableMoney.toFixed(2)}` : 'Visible to the company owner only'],
      [],
      ['ADMINISTRATIVE NOTES'],
      ['• Payable Hours = (Work Hours) - (Break Time) + (Corrections).'],
      [showPay
        ? '• Hourly Rate and Total Pay are pre-filled from the rate timeline set per worker. Workers without a rate show blank — set their rate in the Team page.'
        : '• Hourly rates and pay are only included in reports exported by the company owner.'],
      ['• Please ensure all entries comply with local labor regulations before processing payment.'],
    ];
    const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
    summarySheet['!cols'] = [{ wch: 28 }, { wch: 42 }];
    summarySheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

    const payrollRows = [
      ['Employee Name', 'Work Hours', 'Time Off', 'Break (min)', 'Corr (min)', 'Payable Hours', ...(showPay ? ['Rate', 'Total Pay'] : [])],
      ...reportData.map((item, index) => {
        const rowNum = index + 2;
        const rate = item.effective_hourly_rate ?? null;
        const totalPay = item.total_pay ?? null;
        return [
          item.worker_name,
          Number(item.total_work_hours.toFixed(2)),
          Number((item.time_off_hours || 0).toFixed(2)),
          item.total_break_minutes,
          item.total_correction_minutes,
          Number(item.payable_hours.toFixed(2)),
          ...(showPay ? [
            rate !== null ? rate : '',
            totalPay !== null
              ? Number(totalPay.toFixed(2))
              : { f: `F${rowNum}*G${rowNum}`, t: 'n' },
          ] : []),
        ];
      }),
      [],
      [
        'Totals',
        Number(totalWorkHours.toFixed(2)),
        Number(totalTimeOffHours.toFixed(2)),
        totalBreakMinutes,
        totalCorrectionMinutes,
        Number(totalPayableHours.toFixed(2)),
        ...(showPay ? ['', { f: `SUM(H2:H${reportData.length + 1})`, t: 'n' }] : []),
      ],
    ];
    const payrollSheet = XLSX.utils.aoa_to_sheet(payrollRows);
    payrollSheet['!cols'] = [{ wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 13 }, { wch: 12 }, { wch: 15 }, { wch: 12 }, { wch: 15 }];
    payrollSheet['!freeze'] = { xSplit: 0, ySplit: 1 };
    XLSX.utils.book_append_sheet(wb, payrollSheet, 'Payroll');

    const definitionsSheet = XLSX.utils.aoa_to_sheet([
      ['Column', 'Meaning'],
      ...columnDefinitions,
    ]);
    definitionsSheet['!cols'] = [{ wch: 24 }, { wch: 86 }];
    definitionsSheet['!freeze'] = { xSplit: 0, ySplit: 1 };
    XLSX.utils.book_append_sheet(wb, definitionsSheet, 'Column Guide');

    applyWorkbookStyling(summarySheet, payrollSheet, definitionsSheet);

    const fileName = `Koordinate_Payroll_Report_${dateMode === 'month' 
      ? moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM_YYYY')
      : `${moment(startDate).format('YYYY-MM-DD')}_to_${moment(endDate).format('YYYY-MM-DD')}`}`;
    await exportWorkbookToExcel(wb, fileName);
  };

  const tableMinWidth = showPay ? 1040 : 860;

  const openTimesheet = (workerId: string) => {
    const startOfPeriod = dateMode === 'month'
      ? moment({ year: selectedYear, month: selectedMonth - 1 }).startOf('month')
      : moment(startDate);
    router.push(`/reports/worker-timesheet?workerId=${workerId}&month=${startOfPeriod.format('YYYY-MM')}`);
  };

  const stats = [
    { key: 'work', label: t('manager.reports.totalWorkHours'), value: `${totalWorkHours.toFixed(2)}h` },
    { key: 'off', label: t('manager.reports.timeOffHours'), value: `${totalTimeOffHours.toFixed(2)}h` },
    { key: 'break', label: t('manager.reports.totalBreak'), value: `${totalBreakMinutes}m` },
    {
      key: 'corr',
      label: t('manager.reports.totalCorrection'),
      value: `${totalCorrectionMinutes > 0 ? '+' : ''}${totalCorrectionMinutes}m`,
      color: totalCorrectionMinutes > 0 ? theme.statusColors.successText : totalCorrectionMinutes < 0 ? theme.colors.errorText : undefined,
    },
    { key: 'payable', label: t('manager.reports.payableHours'), value: `${totalPayableHours.toFixed(2)}h`, strong: true },
    ...(showPay ? [{ key: 'pay', label: t('manager.reports.totalPayable'), value: `${currency}${totalPayableMoney.toFixed(2)}`, strong: true }] : []),
  ];

  const TableHeader = () => (
    <View style={styles.tableHeader}>
      <Text style={[styles.tableHeaderText, styles.colEmployee]} fontType="bold">{t('manager.reports.employeeName')}</Text>
      <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.workedHours')}</Text>
      <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.timeOffHours')}</Text>
      <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.breakMin')}</Text>
      <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.correctionMin')}</Text>
      <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.payableHours')}</Text>
      {showPay && <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.hourlyRate')}</Text>}
      {showPay && <Text style={[styles.tableHeaderText, styles.colNumeric]} fontType="bold">{t('manager.reports.totalPay')}</Text>}
      <View style={styles.colChevron} />
    </View>
  );

  return (
    <AnimatedScreen>
      <View style={styles.pageHeader}>
        <Pressable onPress={() => router.push('/reports')} style={(state: any) => [styles.backLink, state.hovered && styles.backLinkHovered]}>
          <Ionicons name="chevron-back" size={16} color={theme.colors.bodyText} />
          <Text style={styles.backLinkText} fontType="medium">{t('manager.reports.title')}</Text>
        </Pressable>
        <Text style={styles.pageTitle} fontType="bold">{t('manager.reports.payrollPageTitle')}</Text>
        <Text style={styles.pageSubtitle}>{t('manager.reports.payrollPageSubtitle')}</Text>
      </View>

      <View style={styles.page}>
        {/* Totals for the period, as small cards on the gray page. */}
        <View style={styles.statsRow}>
          {stats.map(stat => (
            <View key={stat.key} style={[styles.statCard, stat.strong && styles.statCardStrong]}>
              <Text style={styles.statLabel} fontType="regular" numberOfLines={1}>{stat.label}</Text>
              {loading ? (
                <SkeletonGroup><SkeletonBlock width={70} height={20} style={{ marginTop: 6 }} /></SkeletonGroup>
              ) : (
                <Text style={[styles.statValue, stat.color ? { color: stat.color } : null]} fontType="bold" numberOfLines={1}>{stat.value}</Text>
              )}
            </View>
          ))}
        </View>

        <View style={styles.card}>
          {/* Period and export */}
          <View style={styles.controlBar}>
            <View style={styles.periodControls}>
              <View style={styles.segmented}>
                {[t('manager.reports.monthly'), t('manager.reports.customRange')].map((label, index) => {
                  const isActive = selectedSegmentIndex === index;
                  return (
                    <Pressable
                      key={label}
                      onPress={() => {
                        setSelectedSegmentIndex(index);
                        setDateMode(index === 0 ? 'month' : 'custom');
                      }}
                      style={(state: any) => [styles.segment, state.hovered && !isActive && styles.segmentHovered, isActive && styles.segmentActive]}
                    >
                      <Text style={[styles.segmentText, isActive && styles.segmentTextActive]} fontType="medium">{label}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {dateMode === 'month' ? (
                <View style={styles.monthNavigator}>
                  <TouchableOpacity style={styles.monthNavButton} onPress={handlePrevMonth}>
                    <Ionicons name="chevron-back" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                  <Text style={styles.monthDisplayText} fontType="bold">
                    {moment({ year: selectedYear, month: selectedMonth - 1 }).format('MMMM YYYY')}
                  </Text>
                  <TouchableOpacity style={styles.monthNavButton} onPress={handleNextMonth}>
                    <Ionicons name="chevron-forward" size={18} color={theme.colors.headingText} />
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.rangeRow}>
                  <Text style={styles.rangeLabel}>{t('manager.reports.from')}</Text>
                  <CrossPlatformDatePicker
                    date={startDate}
                    onDateChange={(date) => setStartDate(date)}
                    maxDate={endDate}
                    radius={CARD_INNER_RADIUS}
                  />
                  <Text style={styles.rangeLabel}>{t('manager.reports.to')}</Text>
                  <CrossPlatformDatePicker
                    date={endDate}
                    onDateChange={(date) => setEndDate(date)}
                    minDate={startDate}
                    radius={CARD_INNER_RADIUS}
                  />
                </View>
              )}
            </View>

            <View style={styles.exportSection}>
              <Button
                type="outline"
                title={t('manager.reports.export')}
                onPress={() => setExportMenuOpen(!exportMenuOpen)}
                disabled={reportData.length === 0}
                radius={CARD_INNER_RADIUS}
                icon={<Ionicons name="download-outline" size={16} color={reportData.length === 0 ? theme.colors.disabledText : theme.colors.headingText} />}
              />
              {exportMenuOpen && reportData.length > 0 && (
                <View style={styles.exportDropdown}>
                  <Pressable
                    style={(state: any) => [styles.exportDropdownItem, state.hovered && styles.exportDropdownItemHovered]}
                    onPress={() => {
                      handleExportExcel();
                      setExportMenuOpen(false);
                    }}
                  >
                    <Ionicons name="document-outline" size={18} color={theme.colors.iconColor} />
                    <View style={styles.exportDropdownTextContainer}>
                      <Text style={styles.exportDropdownTitle} fontType="medium">{t('manager.reports.excelReport')}</Text>
                      <Text style={styles.exportDropdownDesc} fontType="regular">{t('manager.reports.excelReportDesc')}</Text>
                    </View>
                  </Pressable>
                  {showDATEVExport && (
                    <Pressable
                      style={(state: any) => [styles.exportDropdownItem, styles.exportDropdownItemBorder, state.hovered && styles.exportDropdownItemHovered]}
                      onPress={() => {
                        handleExportDATEV();
                        setExportMenuOpen(false);
                      }}
                    >
                      <Ionicons name="document-text-outline" size={18} color={theme.colors.iconColor} />
                      <View style={styles.exportDropdownTextContainer}>
                        <Text style={styles.exportDropdownTitle} fontType="medium">{t('manager.reports.datevCsv')}</Text>
                        <Text style={styles.exportDropdownDesc} fontType="regular">{t('manager.reports.datevCsvDesc')}</Text>
                      </View>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          </View>

          {/* Payroll table; a row opens that worker's timesheet. */}
          <View style={styles.tableContainer}>
            <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ flexGrow: 1 }}>
              <View style={{ minWidth: tableMinWidth, flex: 1 }}>
                <TableHeader />
                {loading ? (
                  <SkeletonGroup>
                    {[0, 1, 2, 3, 4].map(i => (
                      <View key={i} style={styles.tableRow}>
                        <View style={styles.colEmployee}><SkeletonBlock width={140} height={12} /></View>
                        {Array.from({ length: showPay ? 7 : 5 }).map((_, c) => (
                          <View key={c} style={styles.colNumeric}><SkeletonBlock width={40} height={12} /></View>
                        ))}
                        <View style={styles.colChevron} />
                      </View>
                    ))}
                  </SkeletonGroup>
                ) : reportData.length === 0 ? (
                  <View style={styles.noData}>
                    <Text style={styles.noDataText} fontType="regular">{t('manager.reports.noLaborData')}</Text>
                  </View>
                ) : (
                  <ScrollView style={{ flex: 1 }}>
                    {reportData.map((item) => {
                      const rate = item.effective_hourly_rate ?? null;
                      const totalPay = item.total_pay ?? null;
                      const correction = item.total_correction_minutes || 0;
                      return (
                        <Pressable
                          key={item.worker_id}
                          onPress={() => openTimesheet(item.worker_id)}
                          style={(state: any) => [styles.tableRow, state.hovered && styles.tableRowHovered]}
                        >
                          <View style={[styles.colEmployee, styles.employeeCell]}>
                            <Text style={styles.employeeName} fontType="medium" numberOfLines={1}>{item.worker_name}</Text>
                            {item.employee_number ? <Text style={styles.employeeNumber}>#{item.employee_number}</Text> : null}
                          </View>
                          <Text style={[styles.tableCell, styles.colNumeric]}>{item.total_work_hours.toFixed(2)}</Text>
                          <Text style={[styles.tableCell, styles.colNumeric, !item.time_off_hours && styles.cellEmpty]}>
                            {item.time_off_hours ? item.time_off_hours.toFixed(2) : '—'}
                          </Text>
                          <Text style={[styles.tableCell, styles.colNumeric, !item.total_break_minutes && styles.cellEmpty]}>
                            {item.total_break_minutes || '—'}
                          </Text>
                          <View style={styles.colNumeric}>
                            {correction ? (
                              <View style={[styles.correctionPill, correction > 0 ? styles.correctionPlus : styles.correctionMinus]}>
                                <Text style={[styles.correctionPillText, { color: correction > 0 ? theme.statusColors.successText : theme.colors.errorText }]} fontType="medium">
                                  {correction > 0 ? '+' : ''}{correction}
                                </Text>
                              </View>
                            ) : (
                              <Text style={[styles.tableCell, styles.cellEmpty]}>—</Text>
                            )}
                          </View>
                          <Text style={[styles.tableCell, styles.colNumeric, styles.cellStrong]} fontType="bold">{item.payable_hours.toFixed(2)}</Text>
                          {showPay && (
                            <Text style={[styles.tableCell, styles.colNumeric, rate === null && styles.cellEmpty]}>
                              {rate !== null ? `${currency}${rate.toFixed(2)}` : '—'}
                            </Text>
                          )}
                          {showPay && (
                            <Text style={[styles.tableCell, styles.colNumeric, totalPay !== null ? styles.cellStrong : styles.cellEmpty]} fontType={totalPay !== null ? 'bold' : 'regular'}>
                              {totalPay !== null ? `${currency}${totalPay.toFixed(2)}` : '—'}
                            </Text>
                          )}
                          <View style={styles.colChevron}>
                            <Ionicons name="chevron-forward" size={16} color={theme.colors.disabledText} />
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </View>
    </AnimatedScreen>
  );
};

// Concentric corners: the card is radius.lg with spacing(2) padding, so controls in it get 24 - 16 = 8.
const CARD_INNER_RADIUS = theme.nestedRadius(theme.radius.lg, theme.spacing(2));

const styles = StyleSheet.create({
  pageHeader: {
    paddingTop: theme.spacing(3),
    paddingBottom: theme.spacing(3),
    paddingHorizontal: theme.spacing(2),
    alignItems: 'flex-start',
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  backLinkHovered: { opacity: 0.7 },
  backLinkText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  pageTitle: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginBottom: theme.spacing(0.5) },
  pageSubtitle: { fontSize: theme.fontSizes.lg, color: theme.colors.bodyText },
  page: { flex: 1, marginHorizontal: theme.spacing(2), marginBottom: theme.spacing(2), gap: theme.spacing(2) },
  // Stats
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing(2) },
  statCard: {
    flex: 1,
    minWidth: 150,
    paddingVertical: theme.spacing(2),
    paddingHorizontal: theme.spacing(2),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  statCardStrong: { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primaryMuted },
  statLabel: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statValue: { fontSize: theme.fontSizes.xl, color: theme.colors.headingText, marginTop: 6 },
  // Main card
  card: {
    flex: 1,
    padding: theme.spacing(2),
    backgroundColor: theme.colors.cardBackground,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  controlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(1),
    zIndex: 100,
  },
  periodControls: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: theme.spacing(1.5) },
  segmented: {
    flexDirection: 'row',
    height: 40,
    padding: 3,
    gap: 2,
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: CARD_INNER_RADIUS,
  },
  segment: {
    paddingHorizontal: theme.spacing(1.5),
    justifyContent: 'center',
    borderRadius: theme.nestedRadius(CARD_INNER_RADIUS, 3),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  segmentHovered: { backgroundColor: theme.colors.pageBackground },
  segmentActive: { backgroundColor: theme.colors.primaryMuted },
  segmentText: { fontSize: theme.fontSizes.sm, color: theme.colors.bodyText },
  segmentTextActive: { color: theme.colors.primary },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingHorizontal: theme.spacing(0.5),
    backgroundColor: theme.colors.cardBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: CARD_INNER_RADIUS,
  },
  monthNavButton: { padding: theme.spacing(1), borderRadius: theme.nestedRadius(CARD_INNER_RADIUS, theme.spacing(0.5)) },
  monthDisplayText: { fontSize: theme.fontSizes.md, color: theme.colors.headingText, width: 140, textAlign: 'center' },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing(1) },
  rangeLabel: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText },
  exportSection: { position: 'relative', zIndex: 101 },
  exportDropdown: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: theme.spacing(0.5),
    minWidth: 260,
    backgroundColor: theme.colors.cardBackground,
    borderRadius: CARD_INNER_RADIUS,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    overflow: 'hidden',
    ...theme.shadow.soft,
    zIndex: 9999,
  },
  exportDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    paddingVertical: theme.spacing(1.5),
    paddingHorizontal: theme.spacing(2),
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  exportDropdownItemBorder: { borderTopWidth: 1, borderTopColor: theme.colors.divider },
  exportDropdownItemHovered: { backgroundColor: theme.colors.pageBackground },
  exportDropdownTextContainer: { flex: 1 },
  exportDropdownTitle: { fontSize: theme.fontSizes.sm, color: theme.colors.headingText, marginBottom: 2 },
  exportDropdownDesc: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText },
  // Table
  tableContainer: { flex: 1 },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(2),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  tableHeaderText: {
    fontSize: theme.fontSizes.xs,
    color: theme.colors.bodyText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingHorizontal: theme.spacing(1.5),
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing(1.75),
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
    ...Platform.select({ web: { cursor: 'pointer' } as any }),
  },
  tableRowHovered: { backgroundColor: theme.colors.pageBackground },
  tableCell: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText },
  cellEmpty: { color: theme.colors.disabledText },
  cellStrong: { color: theme.colors.headingText },
  colEmployee: { flex: 2.5, paddingHorizontal: theme.spacing(1.5) },
  colNumeric: { flex: 1.2, paddingHorizontal: theme.spacing(1.5), alignItems: 'flex-start' },
  colChevron: { width: 40, alignItems: 'center' },
  employeeCell: { justifyContent: 'center' },
  employeeName: { fontSize: theme.fontSizes.md, color: theme.colors.headingText },
  employeeNumber: { fontSize: theme.fontSizes.xs, color: theme.colors.bodyText, marginTop: 2 },
  correctionPill: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: theme.radius.pill },
  correctionPlus: { backgroundColor: theme.statusColors.successBackground },
  correctionMinus: { backgroundColor: theme.colors.errorBackground },
  correctionPillText: { fontSize: theme.fontSizes.sm },
  noData: { alignItems: 'center', justifyContent: 'center', paddingVertical: theme.spacing(6) },
  noDataText: { fontSize: theme.fontSizes.md, color: theme.colors.bodyText, textAlign: 'center' },
});

export default PayrollReport;
