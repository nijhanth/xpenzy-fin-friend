// Reports download layout (PDF + Excel/CSV).
// Plain labels only: "this period" = selected dates, "today" = current
// snapshot. No "snapshot/period" jargon, no duplicate summary rows.
// PDF amounts use "Rs" because jsPDF's built-in font cannot render ₹.

export type ReportExportType = 'overview' | 'expenses' | 'income' | 'savings' | 'investments' | 'payments';

export interface BreakdownLike { name: string; value: number; pct: number; count: number }
export interface ReportExportData {
  reportType: ReportExportType;
  reportLabel: string;
  periodLabel: string; // e.g. "1 Dec 2026 - 31 Dec 2026"
  generatedLabel: string; // e.g. "29 Dec 2026"
  totals: {
    income: number; expenses: number; savingsAdded: number; investmentsAdded: number;
    cashLeft: number; savingsRatePercent: number | null;
    accountsBalance: number; savings: number; freeBalance: number;
    investments: number; investmentsInvested: number; investmentsProfit: number; netWorth: number;
  };
  expenses: { date: string; category: string; subcategory: string; paymentMode: string; amount: number; notes: string }[];
  income: { date: string; category: string; paymentMode: string; amount: number; notes: string }[];
  expensesByCategory: BreakdownLike[];
  incomeByCategory: BreakdownLike[];
  savingsGoals: { name: string; saved: number; used: number; available: number; target: number }[];
  savingsTarget: number;
  savingsGoalProgress: number;
  investments: { name: string; type: string; invested: number; current: number }[];
  investmentsByType: (BreakdownLike & { invested: number; gain: number })[];
  paymentMethods: BreakdownLike[];
  accountWise: { name: string; income: number; expenses: number; net: number; pct: number; count: number }[];
}

export const rs = (amount: number) =>
  `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: Number.isInteger(amount) ? 0 : 2, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount)}`;
const pct = (value: number) => `${value}%`;
const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);

export interface ExportSection {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  /** Numeric totals row (CSV/Excel numbers, PDF formatted). */
  totalRow?: (string | number)[];
  /** Column indexes that hold money, for PDF Rs formatting + right align. */
  moneyCols?: number[];
}

const summarySections = (d: ReportExportData): ExportSection[] => {
  const t = d.totals;
  const period: [string, string | number][] = [
    ['Income received', t.income],
    ['Expenses', t.expenses],
    ['Moved to savings goals', t.savingsAdded],
    ['Moved to investments', t.investmentsAdded],
    ['Left from this period (income - expenses - savings - investments)', t.cashLeft],
    ['Savings rate (saved + invested / income)', t.savingsRatePercent === null ? '—' : pct(Math.round(t.savingsRatePercent))],
  ];
  const today: [string, string | number][] = [
    ['Money in accounts', t.accountsBalance],
    ['Kept inside accounts for goals', t.savings],
    ['Free to spend (accounts - goals)', t.freeBalance],
    ['Investments value', t.investments],
    ['Net worth (accounts + investments + to receive - to pay)', t.netWorth],
  ];
  switch (d.reportType) {
    case 'overview':
      return [
        { title: 'Summary - this period', headers: ['Item', 'Amount (Rs)'], rows: period, moneyCols: [1] },
        { title: 'Money today', headers: ['Item', 'Amount (Rs)'], rows: today, moneyCols: [1] },
      ];
    case 'expenses':
      return [{ title: 'Summary - this period', headers: ['Item', 'Amount (Rs)'], rows: [
        ['Total expenses', t.expenses],
        ['Entries', d.expenses.length],
        ['Biggest category', d.expensesByCategory[0]?.name || '—'],
        ['Biggest category amount', d.expensesByCategory[0]?.value || 0],
      ], moneyCols: [1] }];
    case 'income':
      return [{ title: 'Summary - this period', headers: ['Item', 'Amount (Rs)'], rows: [
        ['Total income', t.income],
        ['Entries', d.income.length],
        ['Income sources', d.incomeByCategory.length],
      ], moneyCols: [1] }];
    case 'savings':
      return [
        { title: 'Summary', headers: ['Item', 'Amount (Rs)'], rows: [
          ['Saved in goals today', t.savings],
          ['Added in this period', t.savingsAdded],
          ['Goals', d.savingsGoals.length],
          ['Total target', d.savingsTarget],
          ['Goal progress', pct(d.savingsGoalProgress)],
        ], moneyCols: [1] },
      ];
    case 'investments':
      return [{ title: 'Summary', headers: ['Item', 'Amount (Rs)'], rows: [
        ['Investments value today', t.investments],
        ['Total invested', t.investmentsInvested],
        [t.investmentsProfit >= 0 ? 'Profit (value - invested)' : 'Loss (value - invested)', t.investmentsProfit],
        ['Added in this period', t.investmentsAdded],
        ['Holdings', d.investments.length],
      ], moneyCols: [1] }];
    default:
      return [{ title: 'Summary - this period', headers: ['Item', 'Amount (Rs)'], rows: [
        ['Entries (income + expenses)', d.paymentMethods.reduce((s, i) => s + i.count, 0)],
        ['Payment methods used', d.paymentMethods.length],
        ['Most used method', d.paymentMethods[0]?.name || '—'],
      ], moneyCols: [1] }];
  }
};

export const buildExportSections = (d: ReportExportData): ExportSection[] => {
  const sections = [...summarySections(d)];
  const breakdownSection = (title: string, rows: BreakdownLike[], firstCol: string): ExportSection => ({
    title, headers: [firstCol, 'Amount (Rs)', 'Share', 'Entries'],
    rows: rows.map(r => [r.name, r.value, pct(r.pct), r.count]),
    totalRow: ['Total', rows.reduce((s, r) => s + r.value, 0), '100%', rows.reduce((s, r) => s + r.count, 0)],
    moneyCols: [1],
  });
  if (d.reportType === 'overview' || d.reportType === 'expenses') {
    sections.push(breakdownSection('Expenses by category', d.expensesByCategory, 'Category'));
    sections.push({
      title: 'All expense entries (newest first)',
      headers: ['Date', 'Category', 'Subcategory', 'Paid by', 'Amount (Rs)', 'Note'],
      rows: d.expenses.map(e => [e.date, e.category, e.subcategory, e.paymentMode, e.amount, e.notes]),
      totalRow: ['Total', '', '', '', sum(d.expenses), `${d.expenses.length} ${d.expenses.length===1?'entry':'entries'}`],
      moneyCols: [4],
    });
  }
  if (d.reportType === 'overview' || d.reportType === 'income') {
    sections.push(breakdownSection('Income by source', d.incomeByCategory, 'Source'));
    sections.push({
      title: 'All income entries (newest first)',
      headers: ['Date', 'Source', 'Received by', 'Amount (Rs)', 'Note'],
      rows: d.income.map(i => [i.date, i.category, i.paymentMode, i.amount, i.notes]),
      totalRow: ['Total', '', '', sum(d.income), `${d.income.length} ${d.income.length===1?'entry':'entries'}`],
      moneyCols: [3],
    });
  }
  if (d.reportType === 'overview' || d.reportType === 'savings') {
    sections.push({
      title: 'Savings goals (today)',
      headers: ['Goal', 'Saved (Rs)', 'Used (Rs)', 'Available (Rs)', 'Target (Rs)', 'Progress'],
      rows: d.savingsGoals.map(g => [g.name, g.saved, g.used, g.available, g.target,
        g.target > 0 ? pct(Math.min(100, Math.round((g.available / g.target) * 100))) : '—']),
      totalRow: ['Total', d.savingsGoals.reduce((s, g) => s + g.saved, 0), d.savingsGoals.reduce((s, g) => s + g.used, 0),
        d.savingsGoals.reduce((s, g) => s + g.available, 0), d.savingsTarget, pct(d.savingsGoalProgress)],
      moneyCols: [1, 2, 3, 4],
    });
  }
  if (d.reportType === 'overview' || d.reportType === 'investments') {
    sections.push({
      title: 'Investments by type (today)',
      headers: ['Type', 'Value today (Rs)', 'Share', 'Holdings', 'Invested (Rs)', 'Gain / Loss (Rs)'],
      rows: d.investmentsByType.map(t => [t.name, t.value, pct(t.pct), t.count, t.invested, t.gain]),
      totalRow: ['Total', d.investmentsByType.reduce((s, t) => s + t.value, 0), '100%',
        d.investmentsByType.reduce((s, t) => s + t.count, 0),
        d.investmentsByType.reduce((s, t) => s + t.invested, 0),
        d.investmentsByType.reduce((s, t) => s + t.gain, 0)],
      moneyCols: [1, 4, 5],
    });
    sections.push({
      title: 'All investments (today)',
      headers: ['Investment', 'Type', 'Invested (Rs)', 'Value today (Rs)', 'Gain / Loss (Rs)'],
      rows: d.investments.map(i => [i.name, i.type, i.invested, i.current, i.current - i.invested]),
      totalRow: ['Total', '', d.investments.reduce((s, i) => s + i.invested, 0),
        d.investments.reduce((s, i) => s + i.current, 0),
        d.investments.reduce((s, i) => s + (i.current - i.invested), 0)],
      moneyCols: [2, 3, 4],
    });
  }
  if (d.reportType === 'overview' || d.reportType === 'payments') {
    sections.push(breakdownSection('Payment methods (income + expenses)', d.paymentMethods, 'Method'));
    sections.push({
      title: 'Account wise (this period)',
      headers: ['Account', 'Income in (Rs)', 'Expenses out (Rs)', 'Net (Rs)', 'Share', 'Entries'],
      rows: d.accountWise.map(a => [a.name, a.income, a.expenses, a.net, pct(a.pct), a.count]),
      totalRow: ['Total', d.accountWise.reduce((s, a) => s + a.income, 0),
        d.accountWise.reduce((s, a) => s + a.expenses, 0),
        d.accountWise.reduce((s, a) => s + a.net, 0), '100%',
        d.accountWise.reduce((s, a) => s + a.count, 0)],
      moneyCols: [1, 2, 3],
    });
  }
  return sections.filter(s => s.rows.length > 0);
};

const escapeCsvCell = (value: string | number) => {
  const text = String(value);
  const safe = typeof value === 'string' && /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Excel/CSV: title block, then one clear section at a time.
 *  Amounts stay plain numbers so Excel can total/sort them. */
export const buildReportCsv = (d: ReportExportData): string => {
  const rows: (string | number)[][] = [
    [`Xpenzy ${d.reportLabel} Report`],
    ['Period', d.periodLabel],
    ['Downloaded on', d.generatedLabel],
    ['Amounts are in Rupees (Rs). "This period" = selected dates. "Today" = balance right now.'],
  ];
  for (const section of buildExportSections(d)) {
    rows.push([], [section.title], section.headers, ...section.rows);
    if (section.totalRow) rows.push(section.totalRow);
  }
  rows.push([], ['Made with Xpenzy - xpenzy.in']);
  return `\uFEFF${rows.map(r => r.map(escapeCsvCell).join(',')).join('\r\n')}`;
};

type PdfDoc = {
  internal: { pageSize: { width: number; height: number }; getNumberOfPages: () => number };
  setFillColor: (...c: number[]) => void; setTextColor: (...c: number[]) => void;
  setDrawColor: (...c: number[]) => void; setFont: (f: string, s?: string) => void;
  setFontSize: (n: number) => void; rect: (x: number, y: number, w: number, h: number, s?: string) => void;
  roundedRect: (x: number, y: number, w: number, h: number, rx: number, ry: number, s?: string) => void;
  text: (t: string, x: number, y: number, o?: object) => void;
  addPage: () => void; setPage: (n: number) => void;
  lastAutoTable?: { finalY: number };
};
type AutoTableFn = (doc: PdfDoc, opts: Record<string, unknown>) => void;

const EMERALD: [number, number, number] = [4, 84, 63];
const EMERALD_LIGHT: [number, number, number] = [236, 247, 242];
const GOLD: [number, number, number] = [217, 164, 65];
const INK: [number, number, number] = [31, 41, 55];
const MUTED: [number, number, number] = [107, 114, 128];

/** Premium PDF: emerald brand header, gold rule, KPI strip, clean
 *  tables with totals, footer with page numbers on every page. */
export const renderReportPdf = (doc: PdfDoc, autoTable: AutoTableFn, d: ReportExportData) => {
  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;
  const margin = 14;

  // Brand header band
  doc.setFillColor(...EMERALD);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 30, pageWidth, 1.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(19);
  doc.text('Xpenzy', margin, 14);
  doc.setFontSize(11);
  doc.text(`${d.reportLabel} Report`, margin, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Period: ${d.periodLabel}`, pageWidth - margin, 14, { align: 'right' });
  doc.text(`Downloaded: ${d.generatedLabel}`, pageWidth - margin, 22, { align: 'right' });

  let cursorY = 40;
  doc.setTextColor(...MUTED);
  doc.setFontSize(8.5);
  doc.text('Amounts in Rupees (Rs). "This period" = selected dates. "Today" = balance right now.', margin, cursorY);
  cursorY += 6;

  // KPI strip from the first summary section (overview = period summary)
  const sections = buildExportSections(d);
  const kpiRows = sections[0].rows.slice(0, 4);
  const gap = 3;
  const cardW = (pageWidth - margin * 2 - gap * (kpiRows.length - 1)) / kpiRows.length;
  kpiRows.forEach((row, i) => {
    const x = margin + i * (cardW + gap);
    doc.setFillColor(...EMERALD_LIGHT);
    doc.setDrawColor(...GOLD);
    doc.roundedRect(x, cursorY, cardW, 17, 2.5, 2.5, 'FD');
    doc.setTextColor(...MUTED);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    const label = String(row[0]).replace(/ \(.*\)$/, '').toUpperCase();
    doc.text(label.length > 26 ? `${label.slice(0, 25)}…` : label, x + 3, cursorY + 6);
    doc.setTextColor(...INK);
    doc.setFontSize(11.5);
    doc.text(typeof row[1] === 'number' ? rs(row[1]) : String(row[1]), x + 3, cursorY + 13.5);
  });
  cursorY += 24;

  const formatCell = (section: ExportSection, value: string | number, col: number) =>
    typeof value === 'number' && section.moneyCols?.includes(col) ? rs(value) : String(value);

  for (const section of sections) {
    if (cursorY > pageHeight - 42) { doc.addPage(); cursorY = 18; }
    // Section title with gold bar
    doc.setFillColor(...GOLD);
    doc.rect(margin, cursorY - 4, 1.6, 6, 'F');
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(section.title, margin + 4, cursorY + 1);
    const columnStyles: Record<number, object> = {};
    section.headers.forEach((h, i) => {
      if (section.moneyCols?.includes(i) || /share|entries|holdings|progress/i.test(h)) {
        columnStyles[i] = { halign: 'right' };
      }
    });
    autoTable(doc, {
      startY: cursorY + 4,
      head: [section.headers],
      body: section.rows.map(r => r.map((c, i) => formatCell(section, c, i))),
      foot: section.totalRow ? [section.totalRow.map((c, i) => formatCell(section, c, i))] : undefined,
      theme: 'striped',
      headStyles: { fillColor: EMERALD, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
      footStyles: { fillColor: EMERALD_LIGHT, textColor: INK, fontStyle: 'bold', fontSize: 8.5 },
      alternateRowStyles: { fillColor: [248, 250, 249] },
      styles: { fontSize: 8.5, cellPadding: 2.2, overflow: 'linebreak', textColor: INK },
      columnStyles,
      margin: { left: margin, right: margin, bottom: 16 },
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY + 10) + 11;
  }

  // Footer on every page
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...GOLD);
    doc.rect(margin, pageHeight - 13, pageWidth - margin * 2, 0.4, 'F');
    doc.setTextColor(...MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Made with Xpenzy · xpenzy.in', margin, pageHeight - 8);
    doc.text(`Page ${p} of ${pages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }
};

// ---- Real Excel (.xlsx) with styling, no extra dependency ----
// Minimal OOXML writer: stored (uncompressed) zip entries + inline strings.

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number) => { let n = i + 1; let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

// Style indexes in xl/styles.xml cellXfs below.
const ST = { title: 1, subtitle: 2, section: 3, header: 4, text: 5, money: 6, total: 7, totalMoney: 8, center: 9, totalCenter: 10 };

interface SheetRow { cells: (string | number)[]; style: number; moneyCols?: number[] }
interface Sheet { name: string; widths: number[]; rows: SheetRow[] }

const sectionToRows = (section: ExportSection): SheetRow[] => [
  { cells: [section.title], style: ST.section },
  { cells: section.headers, style: ST.header },
  ...section.rows.map(r => ({ cells: r, style: ST.text, moneyCols: section.moneyCols })),
  ...(section.totalRow ? [{ cells: section.totalRow, style: ST.total, moneyCols: section.moneyCols }] : []),
  { cells: [], style: ST.text },
];

export const buildReportSheets = (d: ReportExportData): Sheet[] => {
  const sections = buildExportSections(d);
  const summaryTitles = ['Summary', 'Money today', 'Expenses by category', 'Income by source', 'Payment methods'];
  const summary = sections.filter(s => summaryTitles.some(t => s.title.startsWith(t)));
  const sheets: Sheet[] = [{
    name: 'Summary',
    widths: [48, 19, 11, 11],
    rows: [
      { cells: [`Xpenzy ${d.reportLabel} Report`], style: ST.title },
      { cells: [`Period: ${d.periodLabel}   ·   Downloaded: ${d.generatedLabel}`], style: ST.subtitle },
      { cells: ['Amounts in Rupees (Rs). "This period" = selected dates. "Today" = balance right now.'], style: ST.subtitle },
      { cells: [], style: ST.text },
      ...summary.flatMap(sectionToRows),
    ],
  }];
  const addSheet = (name: string, titles: string[], widths: number[]) => {
    const secs = sections.filter(s => titles.some(t => s.title.startsWith(t)));
    if (secs.length) sheets.push({ name, widths, rows: secs.flatMap(sectionToRows) });
  };
  addSheet('Expenses', ['All expense entries'], [14, 26, 24, 14, 16, 34]);
  addSheet('Income', ['All income entries'], [14, 26, 16, 16, 34]);
  addSheet('Savings Goals', ['Savings goals'], [30, 16, 16, 16, 16, 14]);
  addSheet('Investments', ['Investments by type', 'All investments'], [30, 18, 14, 14, 16, 18]);
  addSheet('Accounts', ['Account wise'], [26, 18, 18, 18, 12, 12]);
  return sheets;
};

const sheetXml = (sheet: Sheet) => {
  const cols = sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = sheet.rows.map((row, r) => {
    const cells = row.cells.map((value, c) => {
      const ref = `${colName(c)}${r + 1}`;
      const isMoney = typeof value === 'number' && row.moneyCols?.includes(c);
      const style = isMoney ? (row.style === ST.total ? ST.totalMoney : ST.money)
        : row.style === ST.text && c > 0 && typeof value !== 'number' && /%$/.test(String(value)) ? ST.center
        : row.style === ST.total && c > 0 && typeof value !== 'number' ? ST.totalCenter
        : row.style;
      return typeof value === 'number'
        ? `<c r="${ref}" s="${style}"><v>${value}</v></c>`
        : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(String(value))}</t></is></c>`;
    }).join('');
    const height = row.style === ST.title ? ' ht="26" customHeight="1"' : row.style === ST.section ? ' ht="21" customHeight="1"' : '';
    return `<row r="${r + 1}"${height}>${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
};

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rs&quot; #,##0.00"/></numFmts>
<fonts count="5">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="16"/><color rgb="FF04543F"/><name val="Calibri"/></font>
<font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FF1F2937"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF04543F"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFECF7F2"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF6E8C8"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFD9E4DE"/></left><right style="thin"><color rgb="FFD9E4DE"/></right><top style="thin"><color rgb="FFD9E4DE"/></top><bottom style="thin"><color rgb="FFD9E4DE"/></bottom><diagonal/></border>
</borders>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="4" borderId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="4" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
</cellXfs>
</styleSheet>`;

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
const crc32 = (bytes: Uint8Array) => {
  let crc = -1;
  for (const b of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ b) & 0xff];
  return (crc ^ -1) >>> 0;
};

const zipStore = (files: { name: string; content: string }[]): Uint8Array => {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let pos = 0;
  for (const c of all) { out.set(c, pos); pos += c.length; }
  return out;
};

export const buildReportXlsx = (d: ReportExportData): Uint8Array => {
  const sheets = buildReportSheets(d);
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  return zipStore([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', content: workbook },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRels },
    { name: 'xl/styles.xml', content: STYLES_XML },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: sheetXml(s) })),
  ]);
};
