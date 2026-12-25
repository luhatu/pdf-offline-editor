import React from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Combine,
  Copy,
  Italic,
  Layers,
  Lock,
  Pipette,
  RotateCcw,
  Scissors,
  SplitSquareVertical,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  BackgroundMode,
  Block,
  FontFamilyId,
  OverflowPolicy,
  PageModel,
  TextAlign,
} from '../types/pdf';
import { measureTextBlockFit } from '../lib/layoutMath';

const WORD_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];

interface InspectorPanelProps {
  page: PageModel;
  selectedBlocks: Block[];
  matchStyleSourceMode: boolean;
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
  onClose: () => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  page,
  selectedBlocks,
  matchStyleSourceMode,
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

  return (
    <aside className="flex h-full w-[292px] max-w-[90vw] shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
        <h2 className="text-xs font-semibold text-slate-900">
          {selectedBlocks.length === 0
            ? 'Chỉnh khối'
            : selectedBlocks.length === 1
            ? single?.type === 'text'
              ? 'Khối văn bản'
              : single?.type === 'image-patch'
              ? single.origin === 'extracted'
                ? 'Khối hình (từ PDF)'
                : 'Mảnh ảnh cắt'
              : single?.type === 'image'
              ? 'Ảnh / Chữ ký'
              : 'Khung hình'
            : `Đang chọn ${selectedBlocks.length} khối`}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
          aria-label="Đóng bảng chỉnh khối"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto divide-y divide-slate-100">
        {selectedBlocks.length === 0 && (
          <div className="p-6 text-center text-xs leading-relaxed text-slate-500">
            Nhấn chọn một khối chữ hoặc khối hình trên trang để chỉnh sửa nội dung, cỡ chữ, màu nền hoặc xóa.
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
                          { fontFamily: e.target.value as FontFamilyId, modified: true },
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
                        onUpdateBlock(single.id, { bold: !single.bold, modified: true }, true)
                      }
                      className={`rounded p-1.5 cursor-pointer ${
                        single.bold ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="In đậm"
                    >
                      <Bold className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBlock(single.id, { italic: !single.italic, modified: true }, true)
                      }
                      className={`rounded p-1.5 cursor-pointer ${
                        single.italic ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                      title="In nghiêng"
                    >
                      <Italic className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1 rounded bg-slate-100 p-0.5">
                    {(
                      [
                        { id: 'left', icon: AlignLeft },
                        { id: 'center', icon: AlignCenter },
                        { id: 'right', icon: AlignRight },
                      ] as Array<{ id: TextAlign; icon: React.ElementType }>
                    ).map(({ id, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          onUpdateBlock(single.id, { textAlign: id, modified: true }, true)
                        }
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
                      value={single.textColor || '#111827'}
                      onChange={(e) =>
                        onUpdateBlock(single.id, { textColor: e.target.value, modified: true }, true)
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
                        onUpdateBlock(single.id, { backgroundMode: m.id, modified: true }, true)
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
                    value={single.backgroundColor || '#ffffff'}
                    onChange={(e) =>
                      onUpdateBlock(
                        single.id,
                        {
                          backgroundMode: 'solid',
                          backgroundColor: e.target.value,
                          fillHoleColor: e.target.value,
                          modified: true,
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
