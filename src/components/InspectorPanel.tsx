import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronRight,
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

type MobileTabId = 'text' | 'bg' | 'pos' | 'more';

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

const MOVE_OPTIONS: Array<{ id: MoveMode; label: string }> = [
  { id: 'only', label: 'Chỉ khối' },
  { id: 'push-column', label: 'Đẩy cột' },
  { id: 'push-page', label: 'Đẩy trang' },
];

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

  // Desktop collapsible sections (closed by default per spec C)
  const [posOpen, setPosOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Mobile sheet tabs
  const [mobileTab, setMobileTab] = useState<MobileTabId>('text');

  // Mobile draggable sheet height (% of dvh: ~52% default, expandable to 88%)
  const [sheetPct, setSheetPct] = useState(52);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);
  const dragStartRef = useRef<{ y: number; pct: number } | null>(null);
  const lastBlockIdRef = useRef<string | null>(null);

  // Smart default mobile tab when switching block type
  useEffect(() => {
    const id = single?.id ?? null;
    if (id !== lastBlockIdRef.current) {
      lastBlockIdRef.current = id;
      if (single) {
        if (single.type === 'text') setMobileTab('text');
        else if (single.type === 'rect' || single.type === 'image' || single.type === 'image-patch') {
          setMobileTab('bg');
        }
      }
    }
  }, [single]);

  const handleSheetHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, pct: sheetPct };
    setIsDraggingSheet(true);
  };

  const handleSheetHandlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const vh = Math.max(400, window.innerHeight || 800);
    const deltaY = dragStartRef.current.y - e.clientY;
    const nextPct = dragStartRef.current.pct + (deltaY / vh) * 100;
    setSheetPct(Math.max(25, Math.min(90, nextPct)));
  };

  const handleSheetHandlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const movedPx = Math.abs(dragStartRef.current.y - e.clientY);
    dragStartRef.current = null;
    setIsDraggingSheet(false);

    if (movedPx < 6) {
      // Tap toggles between half (~52%) and expanded (88%)
      setSheetPct((p) => (p < 70 ? 88 : 52));
      return;
    }
    if (sheetPct < 33 && onClose) {
      onClose();
      setSheetPct(52);
    } else if (sheetPct >= 70) {
      setSheetPct(88);
    } else {
      setSheetPct(52);
    }
  };

  const applyFontSize = (nextSize: number) => {
    if (!single) return;
    const clamped = Math.max(5, Math.min(96, nextSize));
    const draft: Block = {
      ...single,
      fontSize: clamped,
      modified: true,
      contentModified: true,
      needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
    };
    const patch: Partial<Block> = {
      fontSize: clamped,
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
  };

  // --- Shared section renderers ---

  const renderMoveModeSegmented = () => (
    <div
      className="grid grid-cols-3 gap-1 rounded-[8px] bg-[#F4F5F7] p-1"
      role="group"
      aria-label="Chế độ dời và giãn khối"
    >
      {MOVE_OPTIONS.map((opt) => {
        const active = moveMode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeMoveMode(opt.id)}
            className={`min-h-[40px] lg:min-h-[32px] rounded-[6px] px-2 text-[13px] lg:text-[12px] font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              active
                ? 'bg-white text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.08)]'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  const renderTextSection = () => {
    if (!single || single.type !== 'text') return null;
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <span className="block text-[12px] font-semibold text-[#111827]">Nội dung</span>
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
                  needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                },
                false
              )
            }
            className="w-full rounded-[8px] bg-[#F4F5F7] px-3 py-2 text-[16px] lg:text-[13px] leading-relaxed text-[#111827] placeholder-[#4B5563] border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none disabled:opacity-50 transition-colors"
            placeholder="Nhập nội dung chữ…"
          />
          {single.originalFontName && (
            <p className="text-[12px] text-[#4B5563]">
              Font gốc: <span className="font-mono text-[#111827]">{single.originalFontName}</span>
            </p>
          )}
          {single.fontWarning && (
            <div className="flex items-start gap-2 rounded-[8px] bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
              <span>{single.fontWarning}</span>
            </div>
          )}
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="block text-[12px] font-medium text-[#4B5563] mb-1">Font tiếng Việt</span>
            <select
              value={single.fontFamily ?? 'noto-sans'}
              onChange={(e) =>
                onUpdateBlock(
                  single.id,
                  { fontFamily: e.target.value as FontFamilyId, modified: true, contentModified: true },
                  true
                )
              }
              className="h-[44px] lg:h-[36px] w-full rounded-[8px] bg-[#F4F5F7] px-3 text-[16px] lg:text-[13px] text-[#111827] border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none cursor-pointer"
            >
              <option value="noto-sans">Noto Sans</option>
              <option value="noto-serif">Noto Serif</option>
              <option value="jetbrains-mono">JetBrains Mono</option>
            </select>
          </label>

          {/* Word-style font size control */}
          <div>
            <span className="block text-[12px] font-medium text-[#4B5563] mb-1">Cỡ chữ</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const cur = single.fontSize ?? 11;
                  const prevPreset = [...WORD_FONT_SIZES].reverse().find((s) => s < cur - 0.1);
                  applyFontSize(prevPreset ?? Math.round((cur - 1) * 2) / 2);
                }}
                className="flex h-[44px] w-[44px] lg:h-[36px] lg:w-[36px] shrink-0 items-center justify-center rounded-[8px] bg-[#F4F5F7] text-[13px] font-semibold text-[#111827] hover:bg-[#E5E7EB] active:bg-[#D1D5DB] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                title="Giảm cỡ chữ"
                aria-label="Giảm cỡ chữ"
              >
                A−
              </button>

              <div className="relative flex flex-1 items-center rounded-[8px] bg-[#F4F5F7] border border-transparent focus-within:border-[#2563EB] focus-within:bg-white">
                <input
                  type="number"
                  min={5}
                  max={96}
                  step={0.5}
                  value={single.fontSize ?? 11}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (!Number.isNaN(parsed)) applyFontSize(parsed);
                  }}
                  className="h-[44px] lg:h-[36px] w-full min-w-0 bg-transparent px-2 text-center font-mono text-[16px] lg:text-[13px] text-[#111827] tabular-nums focus:outline-none"
                  aria-label="Nhập cỡ chữ"
                />
                <select
                  aria-label="Chọn cỡ chữ có sẵn"
                  title="Chọn cỡ chữ nhanh"
                  value={WORD_FONT_SIZES.includes(single.fontSize ?? 11) ? String(single.fontSize ?? 11) : ''}
                  onChange={(e) => {
                    if (e.target.value) applyFontSize(parseFloat(e.target.value));
                  }}
                  className="h-[44px] lg:h-[36px] w-9 lg:w-7 shrink-0 border-l border-black/[0.06] bg-transparent text-[16px] lg:text-[12px] text-[#4B5563] focus:outline-none cursor-pointer"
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
                  applyFontSize(nextPreset ?? Math.round((cur + 1) * 2) / 2);
                }}
                className="flex h-[44px] w-[44px] lg:h-[36px] lg:w-[36px] shrink-0 items-center justify-center rounded-[8px] bg-[#F4F5F7] text-[13px] font-semibold text-[#111827] hover:bg-[#E5E7EB] active:bg-[#D1D5DB] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                title="Tăng cỡ chữ"
                aria-label="Tăng cỡ chữ"
              >
                A+
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateBlock(single.id, { bold: !single.bold, modified: true, contentModified: true }, true)
                }
                className={`flex h-[36px] w-[36px] lg:h-[30px] lg:w-[30px] items-center justify-center rounded-[6px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  single.bold
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'text-[#4B5563] hover:bg-white hover:text-[#111827]'
                }`}
                title="In đậm"
                aria-label="In đậm"
              >
                <Bold className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateBlock(single.id, { italic: !single.italic, modified: true, contentModified: true }, true)
                }
                className={`flex h-[36px] w-[36px] lg:h-[30px] lg:w-[30px] items-center justify-center rounded-[6px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  single.italic
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'text-[#4B5563] hover:bg-white hover:text-[#111827]'
                }`}
                title="In nghiêng"
                aria-label="In nghiêng"
              >
                <Italic className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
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
                  className={`flex h-[36px] w-[36px] lg:h-[30px] lg:w-[30px] items-center justify-center rounded-[6px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    (single.textAlign ?? 'left') === id
                      ? 'bg-[#EFF6FF] text-[#2563EB]'
                      : 'text-[#4B5563] hover:bg-white hover:text-[#111827]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                </button>
              ))}
            </div>

            <label className="flex items-center" title="Màu chữ">
              <input
                type="color"
                aria-label="Màu chữ"
                value={single.textColor || '#111827'}
                onChange={(e) =>
                  onUpdateBlock(
                    single.id,
                    { textColor: e.target.value, modified: true, contentModified: true },
                    true
                  )
                }
                className="h-[40px] w-[40px] lg:h-[34px] lg:w-[34px] cursor-pointer rounded-[8px] border border-black/[0.1] bg-white p-0.5"
              />
            </label>
          </div>
        </div>
      </div>
    );
  };

  const renderBackgroundSection = () => {
    if (!single) return null;
    if (single.type === 'text' || single.type === 'rect') {
      return (
        <div className="space-y-3">
          <span className="block text-[12px] font-semibold text-[#111827]">Nền che</span>
          <div className="grid grid-cols-3 gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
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
                className={`min-h-[40px] lg:min-h-[32px] rounded-[6px] px-1 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  (single.backgroundMode ?? 'auto') === m.id
                    ? 'bg-white text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.08)]'
                    : 'text-[#4B5563] hover:text-[#111827]'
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
              className="h-[44px] w-[44px] lg:h-[34px] lg:w-[40px] cursor-pointer rounded-[8px] border border-black/[0.1] bg-white p-0.5"
            />
            <span className="font-mono text-[12px] text-[#4B5563] uppercase">
              {single.backgroundColor || '#FFFFFF'}
            </span>
            <button
              type="button"
              onClick={onStartEyedropper}
              className="ml-auto flex min-h-[44px] lg:min-h-[34px] items-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-3 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] active:bg-[#D1D5DB] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              title="Chấm lên trang PDF để hút màu nền chính xác (I)"
            >
              <Pipette className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
              <span>Hút màu</span>
            </button>
          </div>
        </div>
      );
    }

    if (single.type === 'image' || single.type === 'image-patch') {
      return (
        <div className="space-y-4">
          <label className="block">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-[#111827]">Độ đậm</span>
              <span className="font-mono text-[#4B5563] tabular-nums">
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
              className="mt-2 h-2 w-full cursor-pointer accent-[#2563EB]"
            />
          </label>
          {single.type === 'image-patch' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] lg:text-[12px] text-[#4B5563]">Màu lấp chỗ cắt</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[12px] text-[#4B5563] uppercase">
                  {single.fillHoleColor || '#FFFFFF'}
                </span>
                <input
                  type="color"
                  aria-label="Màu lấp chỗ cắt"
                  value={single.fillHoleColor || '#ffffff'}
                  onChange={(e) =>
                    onUpdateBlock(single.id, { fillHoleColor: e.target.value }, true)
                  }
                  className="h-[44px] w-[44px] lg:h-[32px] lg:w-[36px] cursor-pointer rounded-[8px] border border-black/[0.1] bg-white p-0.5"
                />
              </div>
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const renderPositionControls = (hideArrowTip = false) => {
    if (!single) return null;
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-medium text-[#4B5563]">Tọa độ & kích thước (pt)</span>
          <button
            type="button"
            onClick={() => onUpdateBlock(single.id, { locked: !single.locked }, true)}
            className={`flex min-h-[36px] lg:min-h-[28px] items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
              single.locked
                ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'bg-[#F4F5F7] text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {single.locked ? (
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Unlock className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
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
              <span className="text-[12px] text-[#4B5563]">{label}</span>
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
                      needsRedaction: single.origin === 'extracted' ? true : single.needsRedaction,
                    },
                    true
                  );
                }}
                className="mt-1 h-[44px] lg:h-[34px] w-full rounded-[8px] bg-[#F4F5F7] px-2.5 font-mono text-[16px] lg:text-[13px] text-[#111827] tabular-nums border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none disabled:opacity-50"
              />
            </label>
          ))}
        </div>

        {!hideArrowTip && (
          <p className="hidden lg:block text-[12px] text-[#4B5563]">
            Mẹo: dùng phím mũi tên để nhích 1 pt (Shift + mũi tên để nhích 10 pt).
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => onChangeZOrder(single.id, 'front')}
            className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
          >
            <Layers className="h-[16px] w-[16px]" strokeWidth={1.75} />
            <span>Lên trên</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeZOrder(single.id, 'back')}
            className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
          >
            <Layers className="h-[16px] w-[16px]" strokeWidth={1.75} />
            <span>Xuống dưới</span>
          </button>
        </div>

        {single.originalRect && (
          <button
            type="button"
            onClick={() => onResetBlockRect(single.id)}
            className="flex min-h-[44px] lg:min-h-[34px] w-full items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-[16px] w-[16px]" strokeWidth={1.75} />
            <span>Về chỗ cũ</span>
          </button>
        )}
      </div>
    );
  };

  const renderMoreControls = () => {
    if (!single) return null;
    return (
      <div className="space-y-3">
        {single.type === 'text' && (
          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[#4B5563]">Khi co dãn / tràn khung</span>
            <div className="grid grid-cols-3 gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
              {(
                [
                  { id: 'grow-push', label: 'Xuống dòng' },
                  { id: 'shrink', label: 'Thu cỡ' },
                  { id: 'warn', label: 'Báo đỏ' },
                ] as Array<{ id: OverflowPolicy; label: string }>
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onUpdateBlock(single.id, { overflowPolicy: p.id }, true)}
                  className={`min-h-[40px] lg:min-h-[32px] rounded-[6px] px-1 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    (single.overflowPolicy ?? 'grow-push') === p.id
                      ? 'bg-white text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.08)]'
                      : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {single.origin === 'extracted' && (
          <label className="flex min-h-[44px] lg:min-h-0 items-center gap-2.5 text-[13px] lg:text-[12px] text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={single.needsRedaction || single.modified || single.hidden}
              onChange={(e) =>
                onUpdateBlock(single.id, { needsRedaction: e.target.checked }, true)
              }
              className="h-4 w-4 accent-[#DC2626]"
            />
            <span>Xóa thật vùng chữ gốc khi chọn Xuất sạch</span>
          </label>
        )}

        {single.type === 'text' && (
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={onToggleMatchStyle}
              className={`flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] px-3 text-[13px] lg:text-[12px] font-medium transition-colors cursor-pointer ${
                matchStyleSourceMode
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#EFF6FF] text-[#2563EB] hover:bg-blue-100'
              }`}
            >
              <span>{matchStyleSourceMode ? 'Chọn khối mẫu trên trang…' : 'Chép kiểu từ khối khác'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {(single.text ?? '').includes('\n') && (
                <button
                  type="button"
                  onClick={() => onSplitBlock(single.id)}
                  className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
                >
                  <SplitSquareVertical className="h-[16px] w-[16px]" strokeWidth={1.75} />
                  <span>Tách dòng</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onConvertBlockToPatch(single.id)}
                className={`flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer ${
                  (single.text ?? '').includes('\n') ? '' : 'col-span-2'
                }`}
              >
                <Scissors className="h-[16px] w-[16px]" strokeWidth={1.75} />
                <span>Chuyển thành ảnh</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderPageProps = () => (
    <div className="space-y-5 p-4 text-[14px] lg:text-[13px]">
      <section className="space-y-2">
        <span className="block text-[12px] font-semibold text-[#111827]">
          Chế độ dời & giãn khối
        </span>
        {renderMoveModeSegmented()}
        <p className="text-[12px] leading-relaxed text-[#4B5563]">
          {moveMode === 'only'
            ? 'Chỉ thay đổi khối đang chọn.'
            : moveMode === 'push-column'
            ? 'Đẩy các khối bên dưới cùng cột (dừng ở vùng khóa).'
            : 'Đẩy mọi khối bên dưới trên trang (dừng ở vùng khóa).'}
        </p>
      </section>

      <section className="space-y-2 pt-2 border-t border-black/[0.06]">
        <span className="block text-[12px] font-semibold text-[#111827] pt-2">
          Hiển thị & vùng bảo vệ
        </span>
        <label className="flex min-h-[44px] lg:min-h-[34px] items-center justify-between text-[#111827] cursor-pointer">
          <span className="flex items-center gap-2">
            <Eye className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px] text-[#4B5563]" strokeWidth={1.75} />
            Hiện khung viền khối
          </span>
          <input
            type="checkbox"
            checked={showOutlines}
            onChange={onToggleOutlines}
            className="h-4 w-4 accent-[#2563EB]"
          />
        </label>
        <label className="flex min-h-[44px] lg:min-h-[34px] items-center justify-between text-[#111827] cursor-pointer">
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px] text-[#DC2626]" strokeWidth={1.75} />
            Xem trước vùng xóa sạch
          </span>
          <input
            type="checkbox"
            checked={showRedactionPreview}
            onChange={onToggleRedactionPreview}
            className="h-4 w-4 accent-[#DC2626]"
          />
        </label>
        <label className="flex min-h-[44px] lg:min-h-[34px] items-center justify-between text-[#111827] cursor-pointer">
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
            className="h-4 w-4 accent-[#2563EB]"
          />
        </label>
        <label className="flex min-h-[44px] lg:min-h-[34px] items-center justify-between text-[#111827] cursor-pointer">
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
            className="h-4 w-4 accent-[#2563EB]"
          />
        </label>
      </section>

      <section className="space-y-2 pt-4 border-t border-black/[0.06] text-[13px] lg:text-[12px] text-[#4B5563]">
        <div className="flex justify-between">
          <span>Loại trang</span>
          <span className="font-medium text-[#111827]">
            {page.kind === 'scan'
              ? 'Ảnh scan'
              : page.kind === 'mixed'
              ? 'Hỗn hợp'
              : 'Có chữ gốc'}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Số khối / ký tự</span>
          <span className="font-mono text-[#111827] tabular-nums">
            {page.blocks.filter((b) => !b.hidden).length} / {page.charCount}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Vùng chờ xóa sạch</span>
          <span className="font-mono font-medium text-[#DC2626] tabular-nums">{redactCount}</span>
        </div>
        {page.redactions.length > 0 && (
          <button
            type="button"
            onClick={onClearPageRedactions}
            className="min-h-[44px] lg:min-h-0 pt-1 text-[12px] font-medium text-[#4B5563] underline hover:text-[#DC2626] cursor-pointer"
          >
            Bỏ các vùng xóa tự vẽ trên trang
          </button>
        )}
      </section>

      {page.kind === 'scan' && (
        <section className="rounded-[8px] bg-amber-50 p-3">
          <div className="flex items-start gap-2 text-[12px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" strokeWidth={1.75} />
            <p className="leading-relaxed">
              Trang <strong>ảnh scan</strong>: kéo chuột khoanh một vùng để chọn luôn —{' '}
              <strong>kéo để dời</strong>, nhấn <strong>Delete để cắt</strong>, hoặc bấm{' '}
              <strong>Đè chữ</strong> để gõ lại trực tiếp.
            </p>
          </div>
        </section>
      )}

      {warnings.length > 0 && (
        <section className="space-y-1.5 pt-4 border-t border-black/[0.06]">
          <span className="text-[12px] font-semibold text-amber-800">
            Cảnh báo bố cục ({warnings.length})
          </span>
          <div className="space-y-1">
            {warnings.slice(0, 6).map((w, idx) => (
              <button
                key={`${w.blockId}_${idx}`}
                type="button"
                onClick={() => onSelectWarningBlock(w.blockId)}
                className="flex min-h-[44px] lg:min-h-0 w-full items-start gap-2 rounded-[8px] px-2 py-2 text-left text-[12px] text-amber-900 hover:bg-amber-50 cursor-pointer"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{w.message}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="pt-2 text-[12px] leading-relaxed text-[#4B5563]">
        Chọn một khối chữ hoặc khối hình trên trang để chỉnh sửa chi tiết.
      </p>
    </div>
  );

  const mobileTabs: Array<{ id: MobileTabId; label: string; show: boolean }> = single
    ? [
        { id: 'text', label: 'Chữ', show: single.type === 'text' },
        { id: 'bg', label: 'Nền', show: true },
        { id: 'pos', label: 'Vị trí', show: true },
        { id: 'more', label: 'Khác', show: true },
      ].filter((t) => t.show) as Array<{ id: MobileTabId; label: string; show: boolean }>
    : [];

  return (
    <aside
      style={{ ['--sheet-h' as string]: `${sheetPct}dvh` }}
      className={`flex h-[var(--sheet-h)] max-h-[90dvh] w-full flex-col rounded-t-[16px] bg-white shadow-[0_-8px_30px_rgba(17,24,39,0.14)] pb-[env(safe-area-inset-bottom)] ${
        isDraggingSheet ? '' : 'transition-[height] duration-200 ease-out'
      } lg:h-full lg:max-h-none lg:w-[300px] lg:rounded-none lg:border-l lg:border-black/[0.06] lg:shadow-none lg:pb-0 shrink-0`}
    >
      {/* Mobile drag handle (tap to expand/collapse, drag to resize or close) */}
      <div
        onPointerDown={handleSheetHandlePointerDown}
        onPointerMove={handleSheetHandlePointerMove}
        onPointerUp={handleSheetHandlePointerEnd}
        onPointerCancel={handleSheetHandlePointerEnd}
        className="flex lg:hidden shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1.5"
        aria-label="Kéo để thay đổi chiều cao bảng thuộc tính"
      >
        <span className="h-1 w-10 rounded-full bg-black/20" />
      </div>

      {/* Header */}
      <div className="flex shrink-0 items-center justify-between px-4 py-2 lg:py-3 border-b border-black/[0.06]">
        <h2 className="text-[14px] lg:text-[13px] font-semibold text-[#111827] truncate">
          {selectedBlocks.length === 0 ? (
            <>
              Thuộc tính trang{' '}
              <span className="font-mono font-normal text-[#4B5563] tabular-nums">
                ({pageNumber}/{totalPages})
              </span>
            </>
          ) : selectedBlocks.length === 1 ? (
            single?.type === 'text' ? (
              'Khối văn bản'
            ) : single?.type === 'image-patch' ? (
              single.origin === 'extracted' ? 'Khối hình (PDF)' : 'Mảnh ảnh cắt'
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
            className="flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-[32px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            aria-label="Đóng bảng thuộc tính"
            title="Đóng bảng thuộc tính"
          >
            <X className="h-[22px] w-[22px] lg:h-[18px] lg:w-[18px]" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Pinned top controls when 1 or more blocks are selected */}
      {selectedBlocks.length > 0 && (
        <div className="shrink-0 space-y-2.5 bg-white px-4 py-3 border-b border-black/[0.06]">
          {renderMoveModeSegmented()}

          {single ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onDuplicateSelected}
                className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-[#F4F5F7] px-3 text-[14px] lg:text-[13px] font-medium text-[#111827] hover:bg-[#E5E7EB] active:bg-[#D1D5DB] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              >
                <Copy className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                <span>Nhân bản</span>
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                className="flex min-h-[44px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[8px] bg-red-50 px-3 text-[14px] lg:text-[13px] font-medium text-[#DC2626] hover:bg-red-100 active:bg-red-200 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
              >
                <Trash2 className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                <span>Xóa khối</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {selectedBlocks.every((b) => b.type === 'text') && (
                <button
                  type="button"
                  onClick={onMergeSelected}
                  className="flex min-h-[44px] lg:min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[#2563EB] px-3 text-[14px] lg:text-[13px] font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                >
                  <Combine className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                  <span>Gộp khối</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDeleteSelected}
                className="flex min-h-[44px] lg:min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-red-50 px-3 text-[14px] lg:text-[13px] font-medium text-[#DC2626] hover:bg-red-100 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
              >
                <Trash2 className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                <span>Xóa ({selectedBlocks.length})</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mobile tab bar (only for single block on < 1024px) */}
      {single && (
        <div
          role="tablist"
          aria-label="Mục thuộc tính"
          className="flex lg:hidden shrink-0 border-b border-black/[0.06] px-2"
        >
          {mobileTabs.map((t) => {
            const active = mobileTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setMobileTab(t.id)}
                className={`relative flex-1 min-h-[44px] text-[14px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-[#2563EB]' : 'text-[#4B5563]'
                }`}
              >
                {t.label}
                {active && (
                  <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[#2563EB]" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Body */}
      <div className="thin-scroll flex-1 overflow-y-auto">
        {selectedBlocks.length === 0 && renderPageProps()}

        {selectedBlocks.length > 1 && (
          <div className="p-4 text-[14px] lg:text-[13px] leading-relaxed text-[#4B5563]">
            Đang chọn <strong className="font-mono text-[#111827]">{selectedBlocks.length}</strong>{' '}
            khối. Bạn có thể kéo để di chuyển cùng lúc, gộp các khối chữ, hoặc xóa.
          </div>
        )}

        {single && (
          <>
            {/* Desktop layout: Text + Bg open; Position + More collapsed */}
            <div className="hidden lg:block p-4 space-y-5">
              {single.type === 'text' && renderTextSection()}

              <div className={single.type === 'text' ? 'pt-4 border-t border-black/[0.06]' : ''}>
                {renderBackgroundSection()}
              </div>

              <div className="pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setPosOpen((v) => !v)}
                  aria-expanded={posOpen}
                  className="flex w-full items-center justify-between py-2 text-[12px] font-semibold text-[#111827] hover:text-[#2563EB] transition-colors cursor-pointer"
                >
                  <span>Tọa độ, khóa & sắp lớp</span>
                  {posOpen ? (
                    <ChevronDown className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
                  )}
                </button>
                {posOpen && <div className="pt-2">{renderPositionControls(false)}</div>}
              </div>

              <div className="pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  className="flex w-full items-center justify-between py-2 text-[12px] font-semibold text-[#111827] hover:text-[#2563EB] transition-colors cursor-pointer"
                >
                  <span>Tùy chọn khác</span>
                  {moreOpen ? (
                    <ChevronDown className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
                  )}
                </button>
                {moreOpen && <div className="pt-2">{renderMoreControls()}</div>}
              </div>
            </div>

            {/* Mobile layout: Tabbed content */}
            <div className="lg:hidden p-4">
              {mobileTab === 'text' && single.type === 'text' && renderTextSection()}
              {mobileTab === 'bg' && renderBackgroundSection()}
              {mobileTab === 'pos' && renderPositionControls(true)}
              {mobileTab === 'more' && renderMoreControls()}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
