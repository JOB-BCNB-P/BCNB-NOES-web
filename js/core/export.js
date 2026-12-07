// Export helpers: CSV (always available), Excel .xlsx (SheetJS from jsdelivr, loaded on demand), PDF (browser print).
// Every export is logged first (log_export) so large exports are visible to administrators.
import { rpc } from './supabase-client.js';
import { toCSV } from './monitor-util.js';
import { toast } from './ui.js';

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function exportRows({ kind, examId = null, filename, headers, rows, format = 'csv', sheet = 'รายงาน' }) {
  try { await rpc('log_export', { p_kind: `${kind}_${format}`, p_exam_id: examId, p_rows: rows.length }); }
  catch (e) { toast(e.message, 'error'); return; }
  if (format === 'xlsx') {
    try {
      const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws['!cols'] = headers.map((h) => ({ wch: Math.min(40, Math.max(10, String(h).length + 4)) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheet.slice(0, 31));
      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${filename}.xlsx`);
      return;
    } catch {
      toast('โหลดตัวสร้าง Excel ไม่สำเร็จ — บันทึกเป็น CSV (เปิดด้วย Excel ได้) แทน', 'error', 6000);
    }
  }
  download(new Blob([toCSV(headers, rows)], { type: 'text/csv;charset=utf-8' }), `${filename}.csv`);
}

export function printPdf(title) {
  const old = document.title;
  document.title = title;
  window.print(); // the print stylesheet hides navigation; choose "Save as PDF"
  setTimeout(() => { document.title = old; }, 1000);
}
