import React, { useState } from 'react';
import {
  Copy,
  FilePlus2,
  GripVertical,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { PageKind, PageModel } from '../types/pdf';

interface PageSidebarProps {
  pages: PageModel[];
  activePageId: string | null;
  onSelectPage: (pageId: string) => void;
  onReorderPages: (fromIdx: number, toIdx: number) => void;
  onRotatePage: (pageId: string, deltaDeg: number) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMergePdf: () => void;
  onCloseMobile?: () => void;
}

function pageKindLabel(kind: PageKind): string {
  if (kind === 'scan') return 'Scan';
  if (kind === 'mixed') return 'Hỗn hợp';
  return 'Chữ';
}

export const PageSidebar: React.FC<PageSidebarProps> = ({
  pages,
  activePageId,
  onSelectPage,
  onReorderPages,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onMergePdf,
  onCloseMobile,
}) => {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  return (
    <aside className="flex h-full w-[264px] lg:w-[228px] max-w-[85vw] shrink-0 flex-col bg-white border-r border-black/[0.06] pt-[env(safe-area-inset-top)] lg:pt-0">
      <div className="flex items-center justify-between gap-2 px-3 py-2 lg:py-2.5 border-b border-black/[0.06]">
        <span className="text-[14px] lg:text-[13px] font-semibold text-[#111827] whitespace-nowrap">
          Trang{' '}
          <span className="font-mono font-normal text-[#4B5563] tabular-nums">
            ({pages.length})
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onMergePdf}
            className="flex min-h-[44px] lg:min-h-[32px] items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] lg:text-[12px] font-medium text-[#2563EB] transition-colors duration-150 hover:bg-[#EFF6FF] active:bg-blue-100 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            title="Ghép thêm file PDF khác vào cuối tài liệu"
            aria-label="Ghép PDF"
          >
            <FilePlus2 className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
            <span>Ghép PDF</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-[32px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              aria-label="Đóng danh sách trang"
              title="Đóng danh sách trang"
            >
              <X className="h-[22px] w-[22px] lg:h-[18px] lg:w-[18px]" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto p-3 space-y-3 pb-[calc(env(safe-area-inset-bottom)+16px)] lg:pb-3">
        {pages.map((page, idx) => {
          const isActive = page.id === activePageId;
          const isDropTarget = overIdx === idx && dragIdx !== null && dragIdx !== idx;
          const totalEdits =
            page.blocks.filter((b) => b.modified || b.origin === 'user').length +
            page.redactions.filter((r) => r.enabled).length;

          return (
            <div
              key={page.id}
              draggable
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPage(page.id);
                }
              }}
              onDragStart={() => setDragIdx(idx)}
              onDragOver={(e) => {
                e.preventDefault();
                setOverIdx(idx);
              }}
              onDragLeave={() => {
                if (overIdx === idx) setOverIdx(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== idx) {
                  onReorderPages(dragIdx, idx);
                }
                setDragIdx(null);
                setOverIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setOverIdx(null);
              }}
              onClick={() => onSelectPage(page.id)}
              className={`group rounded-[10px] p-2 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                isActive
                  ? 'bg-[#EFF6FF] ring-1 ring-[#2563EB]/40'
                  : 'bg-[#F4F5F7]/60 hover:bg-[#F4F5F7]'
              } ${isDropTarget ? 'ring-2 ring-[#2563EB] ring-offset-1' : ''}`}
            >
              <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-[6px] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.08)]">
                {page.thumbnailUrl ? (
                  <img
                    src={page.thumbnailUrl}
                    alt={`Trang ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    style={{
                      transform: `rotate(${page.addedRotation}deg)`,
                    }}
                    className={
                      page.heightPt / page.widthPt > 2.2
                        ? 'h-full w-full object-cover object-top transition-transform duration-150'
                        : 'max-h-full max-w-full object-contain transition-transform duration-150'
                    }
                  />
                ) : (
                  <span className="font-mono text-[12px] text-[#4B5563] tabular-nums">
                    {idx + 1}
                  </span>
                )}
                <span
                  className="absolute left-1.5 top-1.5 rounded-[6px] bg-white/90 p-1 text-[#4B5563] opacity-0 shadow-xs transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
                  title="Kéo thả để đổi thứ tự trang"
                >
                  <GripVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-1 px-0.5">
                <div className="min-w-0 truncate text-[12px] text-[#4B5563]">
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      isActive ? 'text-[#2563EB]' : 'text-[#111827]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="mx-1 text-black/20" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={
                      page.kind === 'scan'
                        ? 'text-amber-800 font-medium'
                        : page.kind === 'mixed'
                        ? 'text-[#2563EB]'
                        : 'text-[#4B5563]'
                    }
                  >
                    {pageKindLabel(page.kind)}
                    {page.heightPt / page.widthPt > 2.2 ? ' · Dài' : ''}
                  </span>
                  {totalEdits > 0 && (
                    <>
                      <span className="mx-1 text-black/20" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono font-medium text-[#2563EB] tabular-nums">
                        {totalEdits} sửa
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div
                className={`mt-1.5 flex items-center justify-between pt-1.5 border-t border-black/[0.06] transition-opacity duration-150 ${
                  isActive
                    ? 'opacity-100 pointer-events-auto'
                    : 'opacity-0 pointer-events-none lg:group-hover:opacity-100 lg:group-hover:pointer-events-auto lg:group-focus-within:opacity-100 lg:group-focus-within:pointer-events-auto'
                }`}
              >
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(page.id, -90);
                    }}
                    className="flex min-h-[40px] min-w-[40px] lg:min-h-[28px] lg:min-w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-white hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Xoay trái 90°"
                    aria-label="Xoay trái 90 độ"
                  >
                    <RotateCcw className="h-[18px] w-[18px] lg:h-[15px] lg:w-[15px]" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(page.id, 90);
                    }}
                    className="flex min-h-[40px] min-w-[40px] lg:min-h-[28px] lg:min-w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-white hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Xoay phải 90°"
                    aria-label="Xoay phải 90 độ"
                  >
                    <RotateCw className="h-[18px] w-[18px] lg:h-[15px] lg:w-[15px]" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicatePage(page.id);
                    }}
                    className="flex min-h-[40px] min-w-[40px] lg:min-h-[28px] lg:min-w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-white hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    title="Nhân bản trang"
                    aria-label="Nhân bản trang"
                  >
                    <Copy className="h-[18px] w-[18px] lg:h-[15px] lg:w-[15px]" strokeWidth={1.75} />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={pages.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePage(page.id);
                  }}
                  className="flex min-h-[40px] min-w-[40px] lg:min-h-[28px] lg:min-w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-red-50 hover:text-[#DC2626] disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#4B5563] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                  title="Xóa trang này"
                  aria-label="Xóa trang"
                >
                  <Trash2 className="h-[18px] w-[18px] lg:h-[15px] lg:w-[15px]" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
