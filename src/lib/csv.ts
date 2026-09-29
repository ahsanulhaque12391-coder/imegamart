/**
 * CSV for files staff open in Excel, LibreOffice or Google Sheets.
 *
 * Customer-controlled text (names, emails, addresses) that begins with
 * = + - @ -- or a tab/CR -- is run as a formula when the file is opened. Such
 * cells get a leading apostrophe (OWASP), and every cell is quoted so a comma,
 * quote or newline cannot break out of its row. Mirrors csvSafeCell() in
 * public/api/utils/order_export.php, including its full-width trigger forms
 * (U+FF1D, U+FF0B, U+FF0D, U+FF20) after no-break or ideographic spaces.
 */
const FORMULA_START = new RegExp(
  '^(?:[\\t\\r\\n]|[\\s\\u00A0\\u3000]*[=+\\-@\\uFF1D\\uFF0B\\uFF0D\\uFF20])',
);

/** Byte-order mark: Excel then reads the file as UTF-8, so Bangla survives. */
const BOM = String.fromCharCode(0xfeff);

export function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** A whole CSV document, BOM first, CRLF between rows. */
export function toCsv(header: string[], rows: unknown[][]): string {
  return BOM + [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Hand a Blob to the browser as a download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
