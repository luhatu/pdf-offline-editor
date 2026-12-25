import React from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Combine,
  Copy,
  Eye,
  Italic,
  Layers,
  Lock,
  Pipette,
  RotateCcw,
  Scissors,
  ShieldAlert,
  SplitSquareVertical,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  BackgroundMode,
  Block,
  FontFamilyId,
  LayoutWarning,
  MoveMode,
  OverflowPolicy,
  PageModel,
  TextAlign,
} from '../types/pdf';
import { measureTextBlockFit } from '../lib/layoutMath';

const WORD_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

interface InspectorPanelProps {
  page: PageModel;
  pageNumber: number;
  totalPages: number;
  warnings: LayoutWarning[];
  moveMode: MoveMode;
  showOutlines: boolean;
  showRedactionPreview: boolean;
  selectedBlocks: Block[];
  matchStyleSourceMode: boolean;
  onChangeMoveMode: (mode: MoveMode) => void;
  onToggleOutlines: () => void;
  onToggleRedactionPreview: () => void;
  onUpdateLocks: (headerY: number | null, footerY: number | null) => void;
  onClearPageRedactions: () => void;
  onSelectWarningBlock: (blockId: string) => void;
  onStartEyedropper: () => void;
  onToggleMatchStyle: () => void;
  onUpdateBlock: (blockId: string, patch: Partial<Block>, pushHistory?: boolean) => void;
  onDeleteSelected: () => void;
  onDuplicateSelected: () => void;
  onMergeSelected: () => void;
  onSplitBlock: (blockId: string) => void;
  onConvertBlockToPatch: (blockId: string) => void;
  onResetBlockRect: (blockId: string) => void;
  onChangeZOrder: (blockId: string, dir: 'front' | 'back') => void;
  onClose?: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  page,
  pageNumber,
  totalPages,
  warnings,
  moveMode,
  showOutlines,
  showRedactionPreview,
  selectedBlocks,
  matchStyleSourceMode,
  onChangeMoveMode,
  onToggleOutlines,
  onToggleRedactionPreview,
  onUpdateLocks,
  onClearPageRedactions,
  onSelectWarningBlock,
  onStartEyedropper,
  onToggleMatchStyle,
  onUpdateBlock,
  onDeleteSelected,
  onDuplicateSelected,
  onMergeSelected,
  onSplitBlock,
  onConvertBlockToPatch,
  onResetBlockRect,
  onChangeZOrder,
  onClose,
}) => {
  const single = selectedBlocks.length === 1 ? selectedBlocks[0] : null;
  const redactCount =
    page.redactions.filter((r) => r.enabled).length +
    page.blocks.filter(
      (b) => b.origin === 'extracted' && (b.modified || b.hidden || b.needsRedaction)
    ).length;

  return (
    <aside className="flex max-h-[72dvh] w-full flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl pb-[env(safe-area-inset-bottom)] lg:h-full lg:max-h-none lg:w-[292px] lg:rounded-none lg:border-t-0 lg:border-l lg:shadow-none lg:pb-0 shrink-0">
      <div className="flex justify-center pt-2 pb-1 lg:hidden" aria-hidden="true">
        <span className="h-1 w-10 rounded-full bg-slate-300" />
      </div>
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
        <h2 className="text-xs font-semibold text-slate-900">
          {selectedBlocks.length === 0 ? (
            <>
              Thuộc tính trang{' '}
              <span className="font-mono font-normal text-slate-500 tabular-nums">
                ({pageNumber}/{totalPages})
              </span>
            </>
          ) : selectedBlocks.length === 1 ? (
            single?.type === 'text' ? (
              'Khối văn bản'
            ) : single?.type === 'image-patch' ? (
              single.origin === 'extracted' ? 'Khối hình (từ PDF)' : 'Mảnh ảnh cắt'
            ) : single?.type === 'image' ? (
              'Ảnh / Chữ ký'
            ) : (
              'Khung hình'
            )
          ) : (
            `Đang chọn ${selectedBlocks.length} khối`
          )}
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng bảng thuộc tính"
            title="Đóng bảng thuộc tính"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto divide-y divide-slate-100">
        {selectedBlocks.length === 0 && (
          <div className="divide-y divide-slate-100 text-xs">
            {/* Move mode */}
            <section className="p-4 space-y-2">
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
                    className={`min-h-[36px] lg:min-h-0 rounded px-1.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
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
            <section className="p-4 space-y-3">
              <span className="text-[11px] font-semibold text-slate-700">Hiển thị & vùng bảo vệ</span>
              <label className="flex min-h-[32px] lg:min-h-0 items-center justify-between text-slate-700 cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-slate-400" />
                  Hiện khung viền khối
                </span>
                <input
                  type="checkbox"
                  checked={showOutlines}
                  onChange={onToggleOutlines}
                  className="h-4 w-4 accent-blue-700"
                />
              </label>
              <label className="flex min-h-[32px] lg:min-h-0 items-center justify-between text-slate-700 cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-red-500" />
                  Xem trước vùng xóa sạch
                </span>
                <input
                  type="checkbox"
                  checked={showRedactionPreview}
                  onChange={onToggleRedactionPreview}
                  className="h-4 w-4 accent-red-600"
                />
              </label>
              <label className="flex min-h-[32px] lg:min-h-0 items-center justify-between text-slate-700 cursor-pointer">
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
                  className="h-4 w-4 accent-amber-600"
                />
              </label>
              <label className="flex min-h-[32px] lg:min-h-0 items-center justify-between text-slate-700 cursor-pointer">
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
                  className="h-4 w-4 accent-amber-600"
                />
              </label>
            </section>

            {/* Page info */}
            <section className="p-4 space-y-1.5 text-[11px] text-slate-500">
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
              <section className="bg-amber-50/70 p-4">
                <div className="flex items-start gap-2 text-[11px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <p className="leading-relaxed">
                    Trang <strong>ảnh scan</strong>: kéo chuột khoanh một vùng để chọn luôn —{' '}
                    <strong>kéo để dời</strong>, nhấn <strong>Delete để cắt</strong>, hoặc bấm{' '}
                    <strong>Đè chữ</strong> để gõ lại trực tiếp.
                  </p>
                </div>
              </section>
            )}

            {warnings.length > 0 && (
              <section className="p-4 space-y-1.5">
                <span className="text-[11px] font-semibold text-amber-800">
                  Cảnh báo bố cục ({warnings.length})
                </span>
                <div className="space-y-1">
                  {warnings.slice(0, 6).map((w, idx) => (
                    <button
                      key={`${w.blockId}_${idx}`}
                      type="button"
                      onClick={() => onSelectWarningBlock(w.blockId)}
                      className="flex w-full items-start gap-1.5 rounded px-1.5 py-1.5 text-left text-[11px] text-amber-800 hover:bg-amber-50 cursor-pointer"
                    >
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      <span>{w.message}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="p-4 text-[11px] leading-relaxed text-slate-400">
              Chọn một khối chữ hoặc khối hình trên trang để chỉnh nội dung, cỡ chữ, màu nền hoặc xóa.
            </div>
          </div>
        )}

        {/* Multi-selection actions */}
        {selectedBlocks.length > 1 && (
          <section className="p-4 space-y-2.5">
            <p className="text-xs text-slate-600">
              Bạn đang chọn <span className="font-mono font-semibold tabular-nums">{selectedBlocks.length}</span> khối.
            </p>
            {selectedBlocks.every((b) => b.type === 'text') && (
              <button
                type="button"
                onClick={onMergeSelected}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Combine className="h-3.5 w-3.5" />
                <span>Gộp thành 1 khối chữ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onDeleteSelected}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Xóa các khối đã chọn</span>
            </button>
          </section>
        )}

        {/* Single block inspector */}
        {single && (
          <>
            {/* Coordinates */}
            <section className="p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-700">Tọa độ & kích thước (pt)</span>
                <button
                  type="button"
                  onClick={() => onUpdateBlock(single.id, { locked: !single.locked }, true)}
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                    single.locked
                      ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                      : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {single.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  <span>{single.locked ? 'Đang khóa' : 'Khóa'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'x', label: 'X' },
                    { key: 'y', label: 'Y' },
                    { key: 'width', label: 'Rộng' },
                    { key: 'height', label: 'Cao' },
                  ] as const
                ).map(({ key, label }) => (
                  <label key={key} className="block">
                    <span className="text-[10px] text-slate-500">{label}</span>
                    <input
                      type="number"
                      step={0.5}
                      value={Math.round(single.rect[key] * 10) / 10}
                      disabled={single.locked}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        if (Number.isNaN(val)) return;
                        onUpdateBlock(
                          single.id,
                          {
                            rect: {
                              ...single.rect,
                              [key]: key === 'width' || key === 'height' ? Math.max(6, val) : val,
                            },
                            modified: true,
                            contentModified:
                              key === 'width' || key === 'height' ? true : single.contentModified,
                            needsRedaction:
                              single.origin === 'extracted' ? true : single.needsRedaction,
                          },
                          true
                        );
                      }}
                      className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
                    />
                  </label>
                ))}
              </div>
              <p className="text-[10px] text-slate-400">
                Mẹo: dùng phím mũi tên để nhích 1 pt (Shift + mũi tên để nhích 10 pt).
              </p>
            </section>

            {/* Text controls */}
            {single.type === 'text' && (
              <section className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">Nội dung & phông chữ</span>
                  <button
                    type="button"
                    onClick={onToggleMatchStyle}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      matchStyleSourceMode
                        ? 'bg-blue-700 text-white'
                        : 'text-blue-700 hover:bg-blue-50'
                    }`}
                  >
                    {matchStyleSourceMode ? 'Chọn khối mẫu…' : 'Chép kiểu'}
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={single.text ?? ''}
                  disabled={single.locked}
                  onChange={(e) =>
                    onUpdateBlock(
                      single.id,
                      {
                        text: e.target.value,
                        modified: true,
                        contentModified: true,
                        needsRedaction:
                          single.origin === 'extracted' ? true : single.needsRedaction,
                      },
                      false
                    )
                  }
                  className="w-full rounded border border-slate-200 p-2 text-xs leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                />

                {single.originalFontName && (
                  <p className="text-[11px] text-slate-500">
                    Font gốc: <span className="font-mono text-slate-700">{single.originalFontName}</span>
                  </p>
                )}

                {single.fontWarning && (
                  <div className="flex items-start gap-1.5 text-[11px] text-amber-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{single.fontWarning}</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <label className="block">
                    <span className="text-[10px] text-slate-500">Font tiếng Việt</span>
                    <select
                      value={single.fontFamily ?? 'noto-sans'}
                      onChange={(e) =>
                        onUpdateBlock(
                          single.id,
                          { fontFamily: e.target.value as FontFamilyId, modified: true, contentModified: true },
                          true
                        )
                      }
                      className="mt-0.5 w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    >
                      <option value="noto-sans">Noto Sans</option>
                      <option value="noto-serif">Noto Serif</option>
                      <option value="jetbrains-mono">JetBrains Mono</option>
                    </select>
                  </label>

                  {/* Word-style Font Size Control: A- | editable size + preset dropdown | A+ */}
                  <div>
                    <span className="text-[10px] text-slate-500">Cỡ chữ (như Word)</span>
                    <div className="mt-0.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const cur = single.fontSize ?? 11;
                          const prevPreset = [...WORD_FONT_SIZES].reverse().find((s) => s < cur - 0.1);
                          const nextSize = prevPreset ?? Math.max(5, Math.round((cur - 1) * 2) / 2);
                          const draft: Block = {
                            ...single,
                            fontSize: nextSize,
                            modified: true,
                            needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                          };
                          const patch: Partial<Block> = {
                            fontSize: nextSize,
                            modified: true,
                            contentModified: true,
                            needsRedaction: draft.needsRedaction,
                          };
                          if ((single.overflowPolicy ?? 'grow-push') === 'grow-push') {
                            const fit = measureTextBlockFit(draft);
                            patch.rect = {
                              ...single.rect,
                              height: Math.min(page.heightPt - single.rect.y, Math.max(12, Math.ceil(fit.neededHeight + 2))),
                            };
                          }
                          onUpdateBlock(single.id, patch, true);
                        }}
                        className="flex h-7 w-8 shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        title="Giảm cỡ chữ"
                      >
                        A−
                      </button>

                      <div className="relative flex flex-1 items-center rounded border border-slate-200 bg-white focus-within:border-blue-600">
                        <input
                          type="number"
                          min={5}
                          max={96}
                          step={0.5}
                          value={single.fontSize ?? 11}
                          onChange={(e) => {
                            const nextSize = Math.max(5, Math.min(96, parseFloat(e.target.value) || 11));
                            const draft: Block = {
                              ...single,
                              fontSize: nextSize,
                              modified: true,
                              needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                            };
                            const patch: Partial<Block> = {
                              fontSize: nextSize,
                              modified: true,
                              contentModified: true,
                              needsRedaction: draft.needsRedaction,
                            };
                            if ((single.overflowPolicy ?? 'grow-push') === 'grow-push') {
                              const fit = measureTextBlockFit(draft);
                              patch.rect = {
                                ...single.rect,
                                height: Math.min(page.heightPt - single.rect.y, Math.max(12, Math.ceil(fit.neededHeight + 2))),
                              };
                            }
                            onUpdateBlock(single.id, patch, true);
                          }}
                          className="h-7 w-full min-w-0 bg-transparent px-2 text-center font-mono text-xs text-slate-900 tabular-nums focus:outline-none"
                          aria-label="Nhập cỡ chữ"
                        />
                        <select
                          aria-label="Chọn cỡ chữ có sẵn"
                          value={WORD_FONT_SIZES.includes(single.fontSize ?? 11) ? String(single.fontSize ?? 11) : ''}
                          onChange={(e) => {
                            if (!e.target.value) return;
                            const nextSize = parseFloat(e.target.value);
                            const draft: Block = {
                              ...single,
                              fontSize: nextSize,
                              modified: true,
                              needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                            };
                            const patch: Partial<Block> = {
                              fontSize: nextSize,
                              modified: true,
                              contentModified: true,
                              needsRedaction: draft.needsRedaction,
                            };
                            if ((single.overflowPolicy ?? 'grow-push') === 'grow-push') {
                              const fit = measureTextBlockFit(draft);
                              patch.rect = {
                                ...single.rect,
                                height: Math.min(page.heightPt - single.rect.y, Math.max(12, Math.ceil(fit.neededHeight + 2))),
                              };
                            }
                            onUpdateBlock(single.id, patch, true);
                          }}
                          className="h-7 w-6 shrink-0 appearance-auto border-l border-slate-100 bg-slate-50/70 text-[10px] text-slate-600 focus:outline-none cursor-pointer"
                          title="Chọn cỡ chữ nhanh"
                        >
                          <option value="">▾</option>
                          {WORD_FONT_SIZES.map((sz) => (
                            <option key={sz} value={String(sz)}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const cur = single.fontSize ?? 11;
                          const nextPreset = WORD_FONT_SIZES.find((s) => s > cur + 0.1);
                          const nextSize = nextPreset ?? Math.min(96, Math.round((cur + 1) * 2) / 2);
                          const draft: Block = {
                            ...single,
                            fontSize: nextSize,
                            modified: true,
                            needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                          };
                          const patch: Partial<Block> = {
                            fontSize: nextSize,
                            modified: true,
                            contentModified: true,
                            needsRedaction: draft.needsRedaction,
                          };
                          if ((single.overflowPolicy ?? 'grow-push') === 'grow-push') {
                            const fit = measureTextBlockFit(draft);
                            patch.rect = {
                              ...single.rect,
                              height: Math.min(page.heightPt - single.rect.y, Math.max(12, Math.ceil(fit.neededHeight + 2))),
                            };
                          }
                          onUpdateBlock(single.id, patch, true);
                        }}
                        className="flex h-7 w-8 shrink-0 items-center justify-center rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        title="Tăng cỡ chữ"
                      >
                        A+
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBlock(single.id, { bold: !single.bold, modified: true, contentModified: true }, true)
                      }
                      className={`rounded p-1.5 cursor-pointer ${
                        single.bold ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="In đậm"
                      aria-label="In đậm"
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBlock(single.id, { italic: !single.italic, modified: true, contentModified: true }, true)
                      }
                      className={`rounded p-1.5 cursor-pointer ${
                        single.italic ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="In nghiêng"
                      aria-label="In nghiêng"
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1 rounded bg-slate-100 p-0.5">
                    {(
                      [
                        { id: 'left', icon: AlignLeft, label: 'Căn trái' },
                        { id: 'center', icon: AlignCenter, label: 'Căn giữa' },
                        { id: 'right', icon: AlignRight, label: 'Căn phải' },
                      ] as Array<{ id: TextAlign; icon: React.ElementType; label: string }>
                    ).map(({ id, icon: Icon, label }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          onUpdateBlock(single.id, { textAlign: id, modified: true, contentModified: true }, true)
                        }
                        title={label}
                        aria-label={label}
                        className={`rounded p-1.5 cursor-pointer ${
                          (single.textAlign ?? 'left') === id
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                  </div>

                  <label className="flex items-center gap-1" title="Màu chữ">
                    <input
                      type="color"
                      aria-label="Màu chữ"
                      value={single.textColor || '#111827'}
                      onChange={(e) =>
                        onUpdateBlock(single.id, { textColor: e.target.value, modified: true, contentModified: true }, true)
                      }
                      className="h-7 w-7 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                  </label>
                </div>

                <div>
                  <span className="text-[10px] text-slate-500">Khi co dãn / tràn khung</span>
                  <div className="mt-1 grid grid-cols-3 gap-1 rounded bg-slate-100 p-0.5">
                    {(
                      [
                        { id: 'grow-push', label: 'Tự xuống dòng' },
                        { id: 'shrink', label: 'Thu cỡ' },
                        { id: 'warn', label: 'Báo đỏ' },
                      ] as Array<{ id: OverflowPolicy; label: string }>
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          onUpdateBlock(single.id, { overflowPolicy: p.id }, true)
                        }
                        className={`rounded px-1 py-1 text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                          (single.overflowPolicy ?? 'grow-push') === p.id
                            ? 'bg-white text-blue-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Background fill & Eyedropper */}
            {(single.type === 'text' || single.type === 'rect') && (
              <section className="p-4 space-y-2.5">
                <span className="text-[11px] font-semibold text-slate-700">Màu nền che</span>
                <div className="grid grid-cols-3 gap-1 rounded bg-slate-100 p-0.5">
                  {(
                    [
                      { id: 'transparent', label: 'Trong suốt' },
                      { id: 'auto', label: 'Tự lấy' },
                      { id: 'solid', label: 'Màu chọn' },
                    ] as Array<{ id: BackgroundMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onUpdateBlock(single.id, { backgroundMode: m.id, modified: true, contentModified: true }, true)
                      }
                      className={`rounded px-1 py-1 text-[11px] font-medium cursor-pointer ${
                        (single.backgroundMode ?? 'auto') === m.id
                          ? 'bg-white text-blue-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Chọn màu nền che"
                    value={single.backgroundColor || '#ffffff'}
                    onChange={(e) =>
                      onUpdateBlock(
                        single.id,
                        {
                          backgroundMode: 'solid',
                          backgroundColor: e.target.value,
                          fillHoleColor: e.target.value,
                          modified: true,
                          contentModified: true,
                        },
                        true
                      )
                    }
                    className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                  />
                  <span className="font-mono text-[11px] text-slate-600 uppercase">
                    {single.backgroundColor || '#FFFFFF'}
                  </span>
                  <button
                    type="button"
                    onClick={onStartEyedropper}
                    className="ml-auto flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    title="Chấm lên trang PDF để hút màu nền chính xác"
                  >
                    <Pipette className="h-3 w-3" />
                    <span>Hút màu</span>
                  </button>
                </div>
              </section>
            )}

            {/* Opacity for images / patches */}
            {(single.type === 'image' || single.type === 'image-patch') && (
              <section className="p-4 space-y-2.5">
                <label className="block">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700">Độ đậm</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {Math.round((single.opacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={single.opacity ?? 1}
                    onChange={(e) =>
                      onUpdateBlock(single.id, { opacity: parseFloat(e.target.value) }, false)
                    }
                    className="mt-1.5 w-full accent-blue-700"
                  />
                </label>
                {single.type === 'image-patch' && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[11px] text-slate-600">Màu lấp chỗ cắt:</span>
                    <input
                      type="color"
                      value={single.fillHoleColor || '#ffffff'}
                      onChange={(e) =>
                        onUpdateBlock(single.id, { fillHoleColor: e.target.value }, true)
                      }
                      className="h-6 w-8 cursor-pointer rounded border border-slate-200 p-0.5"
                    />
                  </div>
                )}
              </section>
            )}

            {/* Extracted block redaction & utilities */}
            <section className="p-4 space-y-2">
              {single.origin === 'extracted' && (
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer pb-1">
                  <input
                    type="checkbox"
                    checked={single.needsRedaction || single.modified || single.hidden}
                    onChange={(e) =>
                      onUpdateBlock(single.id, { needsRedaction: e.target.checked }, true)
                    }
                    className="mt-0.5 accent-red-600"
                  />
                  <span>Xóa thật vùng chữ gốc này khi chọn Xuất sạch</span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                {single.type === 'text' && (single.text ?? '').includes('\n') && (
                  <button
                    type="button"
                    onClick={() => onSplitBlock(single.id)}
                    className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <SplitSquareVertical className="h-3 w-3" />
                    <span>Tách dòng</span>
                  </button>
                )}
                {single.type === 'text' && (
                  <button
                    type="button"
                    onClick={() => onConvertBlockToPatch(single.id)}
                    className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Scissors className="h-3 w-3" />
                    <span>Chuyển thành ảnh</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChangeZOrder(single.id, 'front')}
                  className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Layers className="h-3 w-3" />
                  <span>Lên trên</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeZOrder(single.id, 'back')}
                  className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Layers className="h-3 w-3" />
                  <span>Xuống dưới</span>
                </button>
                <button
                  type="button"
                  onClick={onDuplicateSelected}
                  className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  <span>Nhân bản</span>
                </button>
                {single.originalRect && (
                  <button
                    type="button"
                    onClick={() => onResetBlockRect(single.id)}
                    className="flex items-center justify-center gap-1 rounded border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Về chỗ cũ</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onDeleteSelected}
                className="mt-1 flex w-full items-center justify-center gap-1.5 rounded border border-red-200 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa khối</span>
              </button>
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
