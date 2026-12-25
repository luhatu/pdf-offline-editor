import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Eye, ShieldAlert, X } from 'lucide-react';
import type { LayoutWarning, MoveMode, PageModel } from '../types/pdf';

interface PagePropsPopoverProps {
  page: PageModel;
  pageNumber: number;
  totalPages: number;
  warnings: LayoutWarning[];
  moveMode: MoveMode;
  showOutlines: boolean;
  showRedactionPreview: boolean;
  onChangeMoveMode: (mode: MoveMode) => void;
  onToggleOutlines: () => void;
  onToggleRedactionPreview: () => void;
  onUpdateLocks: (headerY: number | null, footerY: number | null) => void;
  onClearPageRedactions: () => void;
  onSelectWarningBlock: (blockId: string) => void;
  onClose: () => void;
}

export const PagePropsPopover: React.FC<PagePropsPopoverProps> = ({
  page,
  pageNumber,
  totalPages,
  warnings,
  moveMode,
  showOutlines,
  showRedactionPreview,
  onChangeMoveMode,
  onToggleOutlines,
  onToggleRedactionPreview,
  onUpdateLocks,
  onClearPageRedactions,
  onSelectWarningBlock,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-page-props-toggle="true"]')) return;
      if (ref.current && !ref.current.contains(target)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const redactCount =
    page.redactions.filter((r) => r.enabled).length +
    page.blocks.filter(
      (b) => b.origin === 'extracted' && (b.modified || b.hidden || b.needsRedaction)
    ).length;

  return (
    <div
      ref={ref}
      className="fixed right-2.5 sm:right-4 top-[100px] z-50 flex max-h-[calc(100dvh-116px)] w-[min(308px,calc(100vw-20px))] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
        <h3 className="text-xs font-semibold text-slate-900">
          Thuộc tính trang{' '}
          <span className="font-mono font-normal text-slate-500 tabular-nums">
            ({pageNumber}/{totalPages})
          </span>
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
          aria-label="Đóng thuộc tính trang"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto divide-y divide-slate-100 text-xs">
        {/* Move mode */}
        <section className="p-3.5 space-y-2">
          <span className="text-[11px] font-semibold text-slate-700">Chế độ dời & giãn khối</span>
          <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-0.5">
            {(
              [
                { id: 'only', label: 'Chỉ khối' },
                { id: 'push-column', label: 'Đẩy cột' },
                { id: 'push-page', label: 'Đẩy trang' },
              ] as Array<{ id: MoveMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeMoveMode(opt.id)}
                className={`rounded px-1.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  moveMode === opt.id
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            {moveMode === 'only'
              ? 'Chỉ thay đổi khối đang chọn.'
              : moveMode === 'push-column'
              ? 'Đẩy các khối bên dưới cùng cột (dừng ở vùng khóa).'
              : 'Đẩy mọi khối bên dưới trên trang (dừng ở vùng khóa).'}
          </p>
        </section>

        {/* Display & Locks */}
        <section className="p-3.5 space-y-2.5">
          <span className="text-[11px] font-semibold text-slate-700">Hiển thị & vùng bảo vệ</span>
          <label className="flex items-center justify-between text-slate-700 cursor-pointer">
            <span className="flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 text-slate-400" />
              Hiện khung viền khối
            </span>
            <input
              type="checkbox"
              checked={showOutlines}
              onChange={onToggleOutlines}
              className="accent-blue-700"
            />
          </label>
          <label className="flex items-center justify-between text-slate-700 cursor-pointer">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-red-500" />
              Xem trước vùng xóa sạch
            </span>
            <input
              type="checkbox"
              checked={showRedactionPreview}
              onChange={onToggleRedactionPreview}
              className="accent-red-600"
            />
          </label>
          <label className="flex items-center justify-between text-slate-700 cursor-pointer">
            <span>Khóa đầu trang (Header)</span>
            <input
              type="checkbox"
              checked={page.headerLockY !== null}
              onChange={(e) =>
                onUpdateLocks(
                  e.target.checked ? Math.round(page.heightPt * 0.1) : null,
                  page.footerLockY
                )
              }
              className="accent-amber-600"
            />
          </label>
          <label className="flex items-center justify-between text-slate-700 cursor-pointer">
            <span>Khóa chân trang (Footer)</span>
            <input
              type="checkbox"
              checked={page.footerLockY !== null}
              onChange={(e) =>
                onUpdateLocks(
                  page.headerLockY,
                  e.target.checked ? Math.round(page.heightPt * 0.9) : null
                )
              }
              className="accent-amber-600"
            />
          </label>
        </section>

        {/* Page info */}
        <section className="p-3.5 space-y-1.5 text-[11px] text-slate-500">
          <div className="flex justify-between">
            <span>Loại trang</span>
            <span className="font-medium text-slate-800">
              {page.kind === 'scan'
                ? 'Ảnh scan'
                : page.kind === 'mixed'
                ? 'Hỗn hợp'
                : 'Có chữ gốc'}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Số khối / ký tự</span>
            <span className="font-mono text-slate-700 tabular-nums">
              {page.blocks.filter((b) => !b.hidden).length} / {page.charCount}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Vùng chờ xóa sạch</span>
            <span className="font-mono font-medium text-red-700 tabular-nums">{redactCount}</span>
          </div>
          {page.redactions.length > 0 && (
            <button
              type="button"
              onClick={onClearPageRedactions}
              className="pt-1 font-medium text-slate-600 underline hover:text-red-700 cursor-pointer"
            >
              Bỏ các vùng xóa tự vẽ trên trang
            </button>
          )}
        </section>

        {page.kind === 'scan' && (
          <section className="bg-amber-50/70 p-3.5">
            <div className="flex items-start gap-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                Trang <strong>ảnh scan</strong>: ngay ở công cụ <strong>Chọn</strong>, kéo chuột
                khoanh một vùng để chọn luôn — <strong>kéo để dời</strong>, nhấn{' '}
                <strong>Delete để cắt</strong>, hoặc bấm <strong>Đè chữ</strong> để gõ lại trực
                tiếp.
              </p>
            </div>
          </section>
        )}

        {warnings.length > 0 && (
          <section className="p-3.5 space-y-1.5">
            <span className="text-[11px] font-semibold text-amber-800">
              Cảnh báo bố cục ({warnings.length})
            </span>
            <div className="space-y-1">
              {warnings.slice(0, 6).map((w, idx) => (
                <button
                  key={`${w.blockId}_${idx}`}
                  type="button"
                  onClick={() => {
                    onSelectWarningBlock(w.blockId);
                    onClose();
                  }}
                  className="flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-amber-800 hover:bg-amber-50 cursor-pointer"
                >
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>{w.message}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
