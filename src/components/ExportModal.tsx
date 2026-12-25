import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ShieldCheck, X } from 'lucide-react';
import type { DocumentProject, ExportOptions } from '../types/pdf';

interface ExportModalProps {
  project: DocumentProject;
  onClose: () => void;
  onExport: (options: ExportOptions) => Promise<void>;
}

export const ExportModal: React.FC<ExportModalProps> = ({ project, onClose, onExport }) => {
  const defaultName =
    (project.title || 'tai-lieu').replace(/\.pdf$/i, '') + '-da-sua.pdf';

  const totalRedactions = project.pages.reduce(
    (sum, p) =>
      sum +
      p.redactions.filter((r) => r.enabled).length +
      p.blocks.filter(
        (b) => b.origin === 'extracted' && (b.modified || b.hidden || b.needsRedaction)
      ).length,
    0
  );

  const hasSigWarning = project.sources.some((s) => s.hasSignaturesWarning);
  const hasFormWarning = project.sources.some((s) => s.hasFormWarning);

  const [mode, setMode] = useState<'overlay' | 'clean'>(totalRedactions > 0 ? 'clean' : 'overlay');
  const [stripMetadata, setStripMetadata] = useState(true);
  const [redactMarginPt, setRedactMarginPt] = useState(0);
  const [redactImagesOnClean, setRedactImagesOnClean] = useState(true);
  const [redactLinesOnClean, setRedactLinesOnClean] = useState(false);
  const [fileName, setFileName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onExport({
        mode,
        stripMetadata,
        redactMarginPt,
        redactImagesOnClean,
        redactLinesOnClean,
        fileName: fileName.trim().endsWith('.pdf') ? fileName.trim() : `${fileName.trim()}.pdf`,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi xuất file PDF.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4">
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Xuất file PDF mới</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-5 space-y-4">
          {(hasSigWarning || hasFormWarning) && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                {hasSigWarning && (
                  <p>
                    File gốc có <strong>chữ ký số</strong>. Việc lưu thành file mới sẽ làm mất hiệu
                    lực chữ ký số đó.
                  </p>
                )}
                {hasFormWarning && (
                  <p className={hasSigWarning ? 'mt-1' : ''}>
                    File gốc có biểu mẫu (AcroForm); nội dung các ô đã điền vẫn được giữ nhưng có
                    thể không còn chỉnh form được ở file mới.
                  </p>
                )}
              </div>
            </div>
          )}

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Tên file tải về</span>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </label>

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-700">Chế độ xử lý chữ gốc</span>
            <button
              type="button"
              onClick={() => setMode('clean')}
              className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors cursor-pointer ${
                mode === 'clean'
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <ShieldCheck
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  mode === 'clean' ? 'text-blue-700' : 'text-slate-400'
                }`}
              />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">
                  Xuất sạch — Xóa cũ hoàn toàn ({totalRedactions} vùng)
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  Dùng MuPDF xóa vĩnh viễn chữ cũ khỏi cấu trúc PDF trước khi ghi chữ mới. Không
                  thể Ctrl+F hay copy thấy dữ liệu cũ.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('overlay')}
              className={`flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors cursor-pointer ${
                mode === 'overlay'
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <CheckCircle2
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  mode === 'overlay' ? 'text-blue-700' : 'text-slate-400'
                }`}
              />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">Xuất thường (Nhanh)</div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  Vẽ nền che và ghi chữ/ảnh mới lên trên. Phù hợp khi chỉnh nhanh tài liệu không
                  chứa thông tin nhạy cảm.
                </p>
              </div>
            </button>
          </div>

          {mode === 'clean' && (
            <div className="space-y-2.5 border-t border-slate-100 pt-3 text-xs text-slate-700">
              <div className="flex items-center justify-between">
                <span>Thu hẹp viền vùng xóa (tránh lẹm dòng sát)</span>
                <select
                  value={redactMarginPt}
                  onChange={(e) => setRedactMarginPt(parseFloat(e.target.value))}
                  className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px]"
                >
                  <option value={0}>0 pt</option>
                  <option value={0.5}>-0.5 pt</option>
                  <option value={1}>-1.0 pt</option>
                  <option value={1.5}>-1.5 pt</option>
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={redactImagesOnClean}
                  onChange={(e) => setRedactImagesOnClean(e.target.checked)}
                  className="accent-blue-700"
                />
                <span>Xóa cả điểm ảnh gốc trong vùng đánh dấu (cho file scan)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={redactLinesOnClean}
                  onChange={(e) => setRedactLinesOnClean(e.target.checked)}
                  className="accent-blue-700"
                />
                <span>Xóa cả đường kẻ vector nằm gọn trong vùng xóa</span>
              </label>
            </div>
          )}

          <label className="flex items-start gap-2 border-t border-slate-100 pt-3 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={stripMetadata}
              onChange={(e) => setStripMetadata(e.target.checked)}
              className="mt-0.5 accent-blue-700"
            />
            <span>
              Dọn sạch metadata ẩn (<span className="font-mono text-[11px]">Author</span>,{' '}
              <span className="font-mono text-[11px]">Producer</span>,{' '}
              <span className="font-mono text-[11px]">Creator</span>,{' '}
              <span className="font-mono text-[11px]">XMP</span>) khi xuất
            </span>
          </label>

          {error && (
            <p className="rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{busy ? 'Đang xử lý PDF…' : 'Tải file PDF mới'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
