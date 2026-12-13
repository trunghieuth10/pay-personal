import React, { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { parseXlsxSheets, sheetToGenericCsv } from '../xlsx-reader';
import { useToast } from './Toast';

interface CsvImportExportButtonsProps {
  exportUrl: string;
  onImportCsv: (csvText: string) => Promise<{ data: { imported: number; skipped: number; errors: string[] } }>;
  onImported: () => void;
  entityLabel: string;
}

export function CsvImportExportButtons({
  exportUrl,
  onImportCsv,
  onImported,
  entityLabel,
}: CsvImportExportButtonsProps) {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const text = file.name.toLowerCase().endsWith('.xlsx')
        ? sheetToGenericCsv((await parseXlsxSheets(await file.arrayBuffer()))[0] || { name: 'Sheet1', rows: [] })
        : await file.text();
      const res = await onImportCsv(text);
      const { imported, skipped, errors } = res.data;
      if (imported > 0) {
        notify(
          `Đã nhập ${imported} ${entityLabel}${skipped > 0 ? ` (bỏ qua ${skipped} dòng trùng/trống)` : ''}`
        );
        onImported();
      } else if (errors.length > 0) {
        notify(errors[0], 'error');
      } else {
        notify(`Không có ${entityLabel} mới nào được nhập (bỏ qua ${skipped} dòng trùng/không hợp lệ)`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : `Lỗi nhập CSV ${entityLabel}`, 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <a
        href={exportUrl}
        className="btn btn-sm"
        download
        title={`Xuất danh sách ${entityLabel} ra file CSV`}
      >
        <Download size={14} aria-hidden="true" />
        <span>Xuất CSV</span>
      </a>
      <button
        type="button"
        className="btn btn-sm"
        disabled={importing}
        title={`Nhập danh sách ${entityLabel} từ file CSV hoặc Excel (.xlsx)`}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={14} aria-hidden="true" />
        <span>{importing ? 'Đang nhập...' : 'Nhập CSV'}</span>
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileChange(e)}
      />
    </>
  );
}
