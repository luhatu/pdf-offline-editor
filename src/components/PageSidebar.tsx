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
    <aside className="flex h-full w-[260px] lg:w-[224px] max-w-[85vw] shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <span className="text-xs font-semibold text-slate-800">
          Trang <span className="font-mono font-normal text-slate-500 tabular-nums">({pages.length})</span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onMergePdf}
            className="flex min-h-[44px] lg:min-h-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 whitespace-nowrap shrink-0 cursor-pointer"
            title="Ghép thêm file PDF khác vào cuối tài liệu"
            aria-label="Ghép thêm file PDF"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>Ghép PDF</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="flex min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              aria-label="Đóng danh sách trang"
              title="Đóng danh sách trang"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="thin-scroll flex-1 overflow-y-auto p-2.5 space-y-2.5 pb-[calc(env(safe-area-inset-bottom)+12px)] lg:pb-2.5">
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
              className={`group rounded-md border p-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isActive
                  ? 'border-blue-600 bg-blue-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              } ${isDropTarget ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
            >
              <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded border border-slate-100 bg-slate-50">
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
                  <span className="font-mono text-xs text-slate-400 tabular-nums">{idx + 1}</span>
                )}
                <span
                  className="absolute left-1 top-1 rounded bg-white/85 p-0.5 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                  title="Kéo thả để đổi thứ tự trang"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="mt-2 flex items-center justify-between gap-1">
                <div className="min-w-0 truncate text-[11px] text-slate-600">
                  <span className="font-mono font-semibold text-slate-800 tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="mx-1 text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={
                      page.kind === 'scan'
                        ? 'text-amber-700 font-medium'
                        : page.kind === 'mixed'
                        ? 'text-blue-700'
                        : 'text-slate-500'
                    }
                  >
                    {pageKindLabel(page.kind)}
                    {page.heightPt / page.widthPt > 2.2 ? ' · Dài' : ''}
                  </span>
                  {totalEdits > 0 && (
                    <>
                      <span className="mx-1 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-blue-700 tabular-nums">
                        {totalEdits} sửa
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div
                className={`mt-1.5 flex items-center justify-between border-t border-slate-100 pt-1.5 transition-opacity ${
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
                    className="flex min-h-[36px] min-w-[36px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    title="Xoay trái 90°"
                    aria-label="Xoay trái 90 độ"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(page.id, 90);
                    }}
                    className="flex min-h-[36px] min-w-[36px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    title="Xoay phải 90°"
                    aria-label="Xoay phải 90 độ"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicatePage(page.id);
                    }}
                    className="flex min-h-[36px] min-w-[36px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    title="Nhân bản trang"
                    aria-label="Nhân bản trang"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  disabled={pages.length <= 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeletePage(page.id);
                  }}
                  className="flex min-h-[36px] min-w-[36px] lg:min-h-0 lg:min-w-0 items-center justify-center rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 cursor-pointer"
                  title="Xóa trang này"
                  aria-label="Xóa trang"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
