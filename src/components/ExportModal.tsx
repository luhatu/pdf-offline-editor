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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/30 p-0 sm:p-4 anim-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[16px] sm:rounded-[16px] bg-white shadow-[0_16px_48px_rgba(17,24,39,0.2)] pb-[env(safe-area-inset-bottom)] sm:pb-0 anim-slide-up sm:anim-scale-in"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/[0.06]">
          <h3 className="text-[15px] lg:text-[14px] font-semibold text-[#111827]">
            Xuất file PDF mới
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-[32px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] transition-colors cursor-pointer"
            aria-label="Đóng"
            title="Đóng"
          >
            <X className="h-[22px] w-[22px] lg:h-[18px] lg:w-[18px]" strokeWidth={1.75} />
          </button>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-5 space-y-5">
          {(hasSigWarning || hasFormWarning) && (
            <div className="flex items-start gap-2.5 rounded-[10px] bg-amber-50 p-3 text-[13px] lg:text-[12px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-amber-700" strokeWidth={1.75} />
              <div>
                {hasSigWarning && (
                  <p>
                    File gốc có <strong>chữ ký số</strong>. Việc lưu thành file mới sẽ làm mất hiệu
                    lực chữ ký số đó.
                  </p>
                )}
                {hasFormWarning && (
                  <p className={hasSigWarning ? 'mt-1.5' : ''}>
                    File gốc có biểu mẫu (AcroForm); nội dung các ô đã điền vẫn được giữ nhưng có
                    thể không còn chỉnh form được ở file mới.
                  </p>
                )}
              </div>
            </div>
          )}

          <label className="block">
            <span className="block text-[12px] font-medium text-[#4B5563] mb-1.5">
              Tên file tải về
            </span>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="h-[44px] lg:h-[38px] w-full rounded-[8px] bg-[#F4F5F7] px-3 text-[16px] lg:text-[13px] text-[#111827] border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none transition-colors"
            />
          </label>

          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[#4B5563]">
              Chế độ xử lý chữ gốc
            </span>
            <button
              type="button"
              onClick={() => setMode('clean')}
              className={`flex w-full items-start gap-3 rounded-[10px] p-3.5 text-left transition-colors cursor-pointer ${
                mode === 'clean'
                  ? 'bg-[#EFF6FF] ring-1 ring-[#2563EB]/50'
                  : 'bg-[#F4F5F7]/70 hover:bg-[#F4F5F7]'
              }`}
            >
              <ShieldCheck
                className={`mt-0.5 h-[20px] w-[20px] shrink-0 ${
                  mode === 'clean' ? 'text-[#2563EB]' : 'text-[#4B5563]'
                }`}
                strokeWidth={1.75}
              />
              <div>
                <div
                  className={`text-[14px] lg:text-[13px] font-semibold ${
                    mode === 'clean' ? 'text-[#2563EB]' : 'text-[#111827]'
                  }`}
                >
                  Xuất sạch — Xóa cũ hoàn toàn ({totalRedactions} vùng)
                </div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[#4B5563]">
                  Dùng MuPDF xóa vĩnh viễn chữ cũ khỏi cấu trúc PDF trước khi ghi chữ mới. Không
                  thể Ctrl+F hay copy thấy dữ liệu cũ.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setMode('overlay')}
              className={`flex w-full items-start gap-3 rounded-[10px] p-3.5 text-left transition-colors cursor-pointer ${
                mode === 'overlay'
                  ? 'bg-[#EFF6FF] ring-1 ring-[#2563EB]/50'
                  : 'bg-[#F4F5F7]/70 hover:bg-[#F4F5F7]'
              }`}
            >
              <CheckCircle2
                className={`mt-0.5 h-[20px] w-[20px] shrink-0 ${
                  mode === 'overlay' ? 'text-[#2563EB]' : 'text-[#4B5563]'
                }`}
                strokeWidth={1.75}
              />
              <div>
                <div
                  className={`text-[14px] lg:text-[13px] font-semibold ${
                    mode === 'overlay' ? 'text-[#2563EB]' : 'text-[#111827]'
                  }`}
                >
                  Xuất thường (Nhanh)
                </div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[#4B5563]">
                  Vẽ nền che và ghi chữ/ảnh mới lên trên. Phù hợp khi chỉnh nhanh tài liệu không
                  chứa thông tin nhạy cảm.
                </p>
              </div>
            </button>
          </div>

          {mode === 'clean' && (
            <div className="space-y-2.5 pt-4 border-t border-black/[0.06] text-[14px] lg:text-[13px] text-[#111827]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] text-[#4B5563]">Thu hẹp viền vùng xóa</span>
                <select
                  value={redactMarginPt}
                  onChange={(e) => setRedactMarginPt(parseFloat(e.target.value))}
                  className="h-[44px] lg:h-[32px] rounded-[8px] bg-[#F4F5F7] px-2.5 font-mono text-[16px] lg:text-[12px] text-[#111827] cursor-pointer"
                >
                  <option value={0}>0 pt</option>
                  <option value={0.5}>-0.5 pt</option>
                  <option value={1}>-1.0 pt</option>
                  <option value={1.5}>-1.5 pt</option>
                </select>
              </div>
              <label className="flex min-h-[44px] lg:min-h-[28px] items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={redactImagesOnClean}
                  onChange={(e) => setRedactImagesOnClean(e.target.checked)}
                  className="h-4 w-4 accent-[#2563EB]"
                />
                <span>Xóa cả điểm ảnh gốc trong vùng đánh dấu (file scan)</span>
              </label>
              <label className="flex min-h-[44px] lg:min-h-[28px] items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={redactLinesOnClean}
                  onChange={(e) => setRedactLinesOnClean(e.target.checked)}
                  className="h-4 w-4 accent-[#2563EB]"
                />
                <span>Xóa cả đường kẻ vector nằm gọn trong vùng xóa</span>
              </label>
            </div>
          )}

          <label className="flex min-h-[44px] lg:min-h-0 items-start gap-2.5 pt-4 border-t border-black/[0.06] text-[13px] text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={stripMetadata}
              onChange={(e) => setStripMetadata(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#2563EB]"
            />
            <span>
              Dọn sạch metadata ẩn (<span className="font-mono text-[12px]">Author</span>,{' '}
              <span className="font-mono text-[12px]">Producer</span>,{' '}
              <span className="font-mono text-[12px]">Creator</span>,{' '}
              <span className="font-mono text-[12px]">XMP</span>) khi xuất
            </span>
          </label>

          {error && (
            <p className="rounded-[8px] bg-red-50 px-3 py-2 text-[13px] text-[#DC2626]">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-black/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#F4F5F7] px-4 text-[14px] lg:text-[13px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="flex min-h-[44px] lg:min-h-[38px] items-center gap-1.5 rounded-[8px] bg-[#2563EB] px-4 text-[14px] lg:text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
            <span>{busy ? 'Đang xử lý PDF…' : 'Tải file PDF mới'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
