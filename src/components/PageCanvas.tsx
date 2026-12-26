import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Lock, Scissors, Type, X } from 'lucide-react';
import type {
  AssetEntry,
  Block,
  MoveMode,
  PageModel,
  Rect,
  RegionSelection,
  SnapGuide,
  ToolId,
} from '../types/pdf';
import {
  applyVerticalPush,
  clampRect,
  computeSnapGuides,
  cssFontFamily,
  isPositionOnlyBlock,
  makeId,
  measureTextBlockFit,
  rectsIntersect,
  rgbToHex,
  sampleBorderBackgroundColor,
} from '../lib/layoutMath';
import { cutPatchFromPage, renderSourcePageRegionToCanvas } from '../lib/pdfEngine';

interface PageCanvasProps {
  page: PageModel;
  assets: Record<string, AssetEntry>;
  zoom: number;
  activeTool: ToolId;
  moveMode: MoveMode;
  selectedBlockIds: string[];
  showOutlines: boolean;
  showOriginalOnly: boolean;
  showRedactionPreview: boolean;
  matchStyleSourceMode: boolean;
  onSelectBlocks: (ids: string[]) => void;
  onApplyStyleFromBlock: (sourceBlock: Block) => void;
  onUpdateBlocks: (nextBlocks: Block[], commitHistory?: boolean, warningMsg?: string | null) => void;
  onCreateTextBlock: (rect: Rect, bgColor: string) => void;
  onCreateRectBlock: (rect: Rect) => void;
  onCutImagePatch: (rect: Rect) => void;
  onAddRedactionZone: (rect: Rect, fillColor: string) => void;
  onToggleRedactionZone: (id: string) => void;
  onDeleteRedactionZone: (id: string) => void;
  onPickColor: (hex: string) => void;
  onUpdateLocks: (headerY: number | null, footerY: number | null) => void;
  onEnsureImageAsset?: (blockId: string) => void;
  regionSelection?: RegionSelection | null;
  onChangeRegionSelection?: (region: RegionSelection | null) => void;
  onCommitMoveRegion?: (
    origRect: Rect,
    finalRect: Rect,
    previewAsset: AssetEntry,
    holeColor: string
  ) => void;
  onCutRegion?: (region: RegionSelection) => void;
  onCopyRegion?: (region: RegionSelection, previewAsset: AssetEntry) => void;
  onReplaceRegionWithText?: (region: RegionSelection) => void;
  autoEditBlockId?: string | null;
  onClearAutoEdit?: () => void;
  isNearViewport?: boolean;
  isActivePage?: boolean;
  onActivatePage?: () => void;
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface DragState {
  kind:
    | 'move'
    | 'resize'
    | 'marquee-select'
    | 'marquee-tool'
    | 'move-region'
    | 'resize-region'
    | 'drag-header'
    | 'drag-footer';
  startClientX: number;
  startClientY: number;
  startPtX: number;
  startPtY: number;
  currPtX: number;
  currPtY: number;
  handle?: HandleDir;
  initialBlocks?: Block[];
  anchorId?: string;
  dragSelectionIds?: string[];
  regionOrig?: RegionSelection;
  regionPreview?: AssetEntry;
  regionCurrentRect?: Rect;
}

const HANDLES: Array<{ dir: HandleDir; className: string }> = [
  { dir: 'nw', className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
  { dir: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { dir: 'ne', className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
  { dir: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
  { dir: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
  { dir: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { dir: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
  { dir: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
];

interface TileSpec {
  index: number;
  y0Pt: number;
  y1Pt: number;
}

interface RegisteredTile {
  canvas: HTMLCanvasElement;
  y0Pt: number;
  y1Pt: number;
  scale: number;
}

interface PdfTileProps {
  sourceId: string;
  sourcePageIndex: number;
  widthPt: number;
  tile: TileSpec;
  zoom: number;
  renderScale: number;
  onRegister: (index: number, entry: RegisteredTile | null) => void;
  onError: (msg: string | null) => void;
  onBusy: (index: number, busy: boolean) => void;
}

const PdfTile: React.FC<PdfTileProps> = React.memo(
  ({
    sourceId,
    sourcePageIndex,
    widthPt,
    tile,
    zoom,
    renderScale,
    onRegister,
    onError,
    onBusy,
  }) => {
    const ref = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      let cancelled = false;
      const canvas = ref.current;
      if (!canvas) return;
      onBusy(tile.index, true);
      renderSourcePageRegionToCanvas(
        sourceId,
        sourcePageIndex,
        canvas,
        {
          x: 0,
          y: tile.y0Pt,
          width: widthPt,
          height: Math.max(1, tile.y1Pt - tile.y0Pt),
        },
        renderScale
      )
        .then((usedScale) => {
          if (!cancelled) {
            onRegister(tile.index, {
              canvas,
              y0Pt: tile.y0Pt,
              y1Pt: tile.y1Pt,
              scale: usedScale,
            });
            onError(null);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            onError(err instanceof Error ? err.message : 'Không render được trang PDF.');
          }
        })
        .finally(() => {
          if (!cancelled) onBusy(tile.index, false);
        });

      return () => {
        cancelled = true;
      };
    }, [sourceId, sourcePageIndex, widthPt, tile.index, tile.y0Pt, tile.y1Pt, renderScale, onRegister, onError, onBusy]);

    useEffect(() => {
      return () => {
        onRegister(tile.index, null);
      };
    }, [tile.index, onRegister]);

    return (
      <canvas
        ref={ref}
        className="pointer-events-none absolute left-0 block w-full select-none"
        style={{
          top: tile.y0Pt * zoom,
          height: (tile.y1Pt - tile.y0Pt) * zoom,
        }}
      />
    );
  }
);

export const PageCanvas: React.FC<PageCanvasProps> = ({
  page,
  assets,
  zoom,
  activeTool,
  moveMode,
  selectedBlockIds,
  showOutlines,
  showOriginalOnly,
  showRedactionPreview,
  matchStyleSourceMode,
  onSelectBlocks,
  onApplyStyleFromBlock,
  onUpdateBlocks,
  onCreateTextBlock,
  onCreateRectBlock,
  onCutImagePatch,
  onAddRedactionZone,
  onToggleRedactionZone,
  onDeleteRedactionZone,
  onPickColor,
  onUpdateLocks,
  onEnsureImageAsset,
  regionSelection = null,
  onChangeRegionSelection,
  onCommitMoveRegion,
  onCutRegion,
  onCopyRegion,
  onReplaceRegionWithText,
  autoEditBlockId = null,
  onClearAutoEdit,
  isNearViewport = true,
  isActivePage = true,
  onActivatePage,
}) => {
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const tileCanvasesRef = useRef<Map<number, RegisteredTile>>(new Map());
  const busyTilesRef = useRef<Set<number>>(new Set());
  const [renderError, setRenderError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [hoverColor, setHoverColor] = useState<string | null>(null);
  const [liveBadge, setLiveBadge] = useState<{ x: number; y: number; text: string } | null>(null);
  const hasMovedRef = useRef(false);
  const [visibleRangePt, setVisibleRangePt] = useState<{ top: number; bottom: number }>({
    top: 0,
    bottom: Math.min(page.heightPt, 1800),
  });
  const latestBlocksRef = useRef<Block[]>(page.blocks);
  latestBlocksRef.current = page.blocks;
  // Exact original-pixel previews for pushed/moved untouched extracted text blocks (never bloats undo history or IDB)
  const [positionOnlyPreviews, setPositionOnlyPreviews] = useState<Record<string, string>>({});
  const fetchingPreviewsRef = useRef<Set<string>>(new Set());

  // Full Retina DPR (up to 3x for iPhone screens) — each tile stays crisp without downscaling
  const renderScale = useMemo(() => {
    const dpr = typeof window !== 'undefined' ? Math.min(3, window.devicePixelRatio || 1) : 1;
    return Math.max(0.75, zoom * dpr);
  }, [zoom]);

  const widthPx = page.widthPt * zoom;
  const heightPx = page.heightPt * zoom;

  // Split page into vertical strips (~750 CSS px each so 3x DPR stays <= 2250px < 2800px cap)
  const tileHeightPt = useMemo(() => {
    if (heightPx <= 1200) return page.heightPt;
    return Math.max(180, Math.round(750 / Math.max(0.25, zoom)));
  }, [heightPx, page.heightPt, zoom]);

  const allTiles = useMemo<TileSpec[]>(() => {
    const list: TileSpec[] = [];
    let y = 0;
    let idx = 0;
    while (y < page.heightPt - 0.1) {
      const y1 = Math.min(page.heightPt, y + tileHeightPt);
      list.push({ index: idx, y0Pt: y, y1Pt: y1 });
      y = y1;
      idx += 1;
    }
    if (list.length === 0) {
      list.push({ index: 0, y0Pt: 0, y1Pt: Math.max(1, page.heightPt) });
    }
    return list;
  }, [page.heightPt, tileHeightPt]);

  // Clear cached tiles when source page changes
  useEffect(() => {
    tileCanvasesRef.current.clear();
    busyTilesRef.current.clear();
    fetchingPreviewsRef.current.clear();
    setPositionOnlyPreviews({});
    setRenderError(null);
    setEditingBlockId(null);
  }, [page.id, page.sourceId, page.sourcePageIndex]);

  // Auto-open inline Vietnamese text editor right after adding text or replacing a region
  useEffect(() => {
    if (!autoEditBlockId) return;
    const exists = page.blocks.some((b) => b.id === autoEditBlockId && b.type === 'text' && !b.hidden);
    if (exists) {
      setEditingBlockId(autoEditBlockId);
      onClearAutoEdit?.();
    }
  }, [autoEditBlockId, page.blocks, onClearAutoEdit]);

  // Track visible vertical range inside scrollable parent container
  useEffect(() => {
    const el = pageBoxRef.current;
    if (!el) return;
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller && getComputedStyle(scroller).overflowY !== 'auto' && getComputedStyle(scroller).overflowY !== 'scroll') {
      scroller = scroller.parentElement;
    }

    const updateRange = () => {
      const boxRect = el.getBoundingClientRect();
      const viewTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const viewBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      const topPt = Math.max(0, (viewTop - boxRect.top) / zoom);
      const bottomPt = Math.min(page.heightPt, Math.max(0, (viewBottom - boxRect.top) / zoom));
      setVisibleRangePt((prev) => {
        if (Math.abs(prev.top - topPt) < 40 && Math.abs(prev.bottom - bottomPt) < 40) return prev;
        return { top: topPt, bottom: Math.max(topPt + 200, bottomPt) };
      });
    };

    updateRange();
    const target: HTMLElement | Window = scroller || window;
    target.addEventListener('scroll', updateRange, { passive: true });
    window.addEventListener('resize', updateRange, { passive: true });
    const ro = new ResizeObserver(updateRange);
    if (scroller) ro.observe(scroller);

    return () => {
      target.removeEventListener('scroll', updateRange);
      window.removeEventListener('resize', updateRange);
      ro.disconnect();
    };
  }, [page.id, page.heightPt, zoom]);

  const mountedTiles = useMemo(() => {
    if (!isNearViewport) return [];
    if (allTiles.length <= 2) return allTiles;
    const bufferPt = tileHeightPt;
    const lo = Math.max(0, visibleRangePt.top - bufferPt);
    const hi = Math.min(page.heightPt, visibleRangePt.bottom + bufferPt);
    const visible = allTiles.filter((t) => t.y1Pt >= lo && t.y0Pt <= hi);
    return visible.length > 0 ? visible : [allTiles[0]];
  }, [isNearViewport, allTiles, tileHeightPt, visibleRangePt, page.heightPt]);

  const handleRegisterTile = useMemo(
    () => (index: number, entry: RegisteredTile | null) => {
      if (entry) {
        tileCanvasesRef.current.set(index, entry);
      } else {
        tileCanvasesRef.current.delete(index);
      }
    },
    []
  );

  const handleTileBusy = useMemo(
    () => (index: number, busy: boolean) => {
      if (busy) busyTilesRef.current.add(index);
      else busyTilesRef.current.delete(index);
      setRendering(busyTilesRef.current.size > 0);
    },
    []
  );

  const clientToPt = (clientX: number, clientY: number) => {
    const el = overlayRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return {
      x: (clientX - r.left) / zoom,
      y: (clientY - r.top) / zoom,
    };
  };

  const findTileForY = (ptY: number): RegisteredTile | null => {
    for (const entry of tileCanvasesRef.current.values()) {
      if (ptY >= entry.y0Pt && ptY <= entry.y1Pt) return entry;
    }
    const first = tileCanvasesRef.current.values().next();
    return first.done ? null : first.value;
  };

  const sampleCanvasPixelAtPt = (ptX: number, ptY: number): string => {
    const tile = findTileForY(ptY);
    if (!tile) return '#ffffff';
    const ctx = tile.canvas.getContext('2d');
    if (!ctx) return '#ffffff';
    const sc = tile.scale || renderScale;
    const cx = Math.max(0, Math.min(tile.canvas.width - 1, Math.round(ptX * sc)));
    const cy = Math.max(0, Math.min(tile.canvas.height - 1, Math.round((ptY - tile.y0Pt) * sc)));
    try {
      const p = ctx.getImageData(cx, cy, 1, 1).data;
      return rgbToHex(p[0], p[1], p[2]);
    } catch {
      return '#ffffff';
    }
  };

  const sampleBgForRectPt = (r: Rect): string => {
    const tile = findTileForY(r.y + r.height / 2);
    if (!tile) return '#ffffff';
    const ctx = tile.canvas.getContext('2d');
    if (!ctx) return '#ffffff';
    const sc = tile.scale || renderScale;
    return sampleBorderBackgroundColor(
      ctx,
      {
        x: r.x * sc,
        y: (r.y - tile.y0Pt) * sc,
        width: r.width * sc,
        height: r.height * sc,
      },
      tile.canvas.width,
      tile.canvas.height
    );
  };

  // Synchronous instant crop from mounted high-DPI tiles (zero-lag drag preview, upgraded to 3x DPR in background)
  const capturePatchFromTiles = (rectPt: Rect): { asset: AssetEntry; holeColor: string } | null => {
    const tiles = Array.from(tileCanvasesRef.current.values()).sort((a, b) => a.y0Pt - b.y0Pt);
    if (tiles.length === 0) return null;
    const refScale = Math.max(1, Math.min(3, tiles[0].scale || renderScale));
    const maxPx = 1800;
    const rawW = Math.max(4, Math.ceil(rectPt.width * refScale));
    const rawH = Math.max(4, Math.ceil(rectPt.height * refScale));
    const fit = Math.min(1, maxPx / Math.max(rawW, rawH));
    const outW = Math.max(4, Math.round(rawW * fit));
    const outH = Math.max(4, Math.round(rawH * fit));

    const crop = document.createElement('canvas');
    crop.width = outW;
    crop.height = outH;
    const cCtx = crop.getContext('2d');
    if (!cCtx) return null;
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(0, 0, outW, outH);

    let drewAny = false;
    for (const tile of tiles) {
      const ovY0 = Math.max(rectPt.y, tile.y0Pt);
      const ovY1 = Math.min(rectPt.y + rectPt.height, tile.y1Pt);
      if (ovY1 <= ovY0) continue;
      const sc = tile.scale || refScale;
      const sx = Math.max(0, rectPt.x * sc);
      const sy = Math.max(0, (ovY0 - tile.y0Pt) * sc);
      const sw = Math.min(tile.canvas.width - sx, rectPt.width * sc);
      const sh = Math.min(tile.canvas.height - sy, (ovY1 - ovY0) * sc);
      if (sw <= 0 || sh <= 0) continue;
      const dy = ((ovY0 - rectPt.y) / rectPt.height) * outH;
      const dh = ((ovY1 - ovY0) / rectPt.height) * outH;
      cCtx.drawImage(tile.canvas, sx, sy, sw, sh, 0, dy, outW, dh);
      drewAny = true;
    }
    if (!drewAny) return null;

    const holeColor = sampleBgForRectPt(rectPt);
    return {
      asset: {
        id: makeId('patch_tmp'),
        mimeType: 'image/png',
        dataUrl: crop.toDataURL('image/png'),
        width: outW,
        height: outH,
        name: 'Mảnh chọn từ trang',
      },
      holeColor,
    };
  };

  // Global pointer tracking for smooth drag / resize / marquee
  useEffect(() => {
    if (!dragState) return;

    const handleMove = (e: PointerEvent) => {
      const pt = clientToPt(e.clientX, e.clientY);
      const dx = pt.x - dragState.startPtX;
      const dy = pt.y - dragState.startPtY;

      if (dragState.kind === 'drag-header') {
        const clampedY = Math.max(12, Math.min((page.footerLockY ?? page.heightPt) - 40, pt.y));
        onUpdateLocks(Math.round(clampedY * 10) / 10, page.footerLockY);
        return;
      }
      if (dragState.kind === 'drag-footer') {
        const clampedY = Math.max((page.headerLockY ?? 0) + 40, Math.min(page.heightPt - 12, pt.y));
        onUpdateLocks(page.headerLockY, Math.round(clampedY * 10) / 10);
        return;
      }

      if (dragState.kind === 'marquee-select' || dragState.kind === 'marquee-tool') {
        setDragState((prev) => (prev ? { ...prev, currPtX: pt.x, currPtY: pt.y } : null));
        return;
      }

      if (dragState.kind === 'move-region' && dragState.regionOrig) {
        if (!hasMovedRef.current && Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) < 2) {
          return;
        }
        hasMovedRef.current = true;
        const orig = dragState.regionOrig.rect;
        const rawRect: Rect = {
          ...orig,
          x: orig.x + dx,
          y: orig.y + dy,
        };
        const { snappedRect, guides } = computeSnapGuides(
          rawRect,
          page.blocks.filter((b) => !b.hidden),
          page.widthPt,
          page.heightPt,
          4
        );
        const clamped = clampRect(snappedRect, page.widthPt, page.heightPt);
        setSnapGuides(guides);
        setLiveBadge({
          x: clamped.x * zoom,
          y: Math.max(4, clamped.y * zoom - 24),
          text: `${Math.round(clamped.x)}, ${Math.round(clamped.y)} pt`,
        });
        setDragState((prev) => (prev ? { ...prev, regionCurrentRect: clamped } : null));
        return;
      }

      if (dragState.kind === 'resize-region' && dragState.regionOrig && dragState.handle) {
        hasMovedRef.current = true;
        let { x, y, width, height } = dragState.regionOrig.rect;
        const h = dragState.handle;
        if (h.includes('e')) width += dx;
        if (h.includes('s')) height += dy;
        if (h.includes('w')) {
          x += dx;
          width -= dx;
        }
        if (h.includes('n')) {
          y += dy;
          height -= dy;
        }
        if (width < 12) {
          if (h.includes('w')) x -= 12 - width;
          width = 12;
        }
        if (height < 10) {
          if (h.includes('n')) y -= 10 - height;
          height = 10;
        }
        const nextRect = clampRect({ x, y, width, height }, page.widthPt, page.heightPt);
        setLiveBadge({
          x: nextRect.x * zoom,
          y: Math.max(4, nextRect.y * zoom - 24),
          text: `${Math.round(nextRect.width)} × ${Math.round(nextRect.height)} pt`,
        });
        setDragState((prev) => (prev ? { ...prev, regionCurrentRect: nextRect } : null));
        return;
      }

      if (dragState.kind === 'move' && dragState.initialBlocks && dragState.anchorId) {
        if (!hasMovedRef.current && Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) < 2) {
          return;
        }
        hasMovedRef.current = true;
        const selectedSet = new Set(dragState.dragSelectionIds ?? selectedBlockIds);
        const anchorOrig = dragState.initialBlocks.find((b) => b.id === dragState.anchorId);
        if (!anchorOrig) return;

        const others = dragState.initialBlocks.filter((b) => !selectedSet.has(b.id));
        const rawAnchorRect: Rect = {
          ...anchorOrig.rect,
          x: anchorOrig.rect.x + dx,
          y: anchorOrig.rect.y + dy,
        };
        const { snappedRect, guides } = computeSnapGuides(
          rawAnchorRect,
          others,
          page.widthPt,
          page.heightPt,
          4
        );
        const sdx = snappedRect.x - anchorOrig.rect.x;
        const sdy = snappedRect.y - anchorOrig.rect.y;
        setSnapGuides(guides);
        setLiveBadge({
          x: snappedRect.x * zoom,
          y: Math.max(4, snappedRect.y * zoom - 24),
          text: `${Math.round(snappedRect.x)}, ${Math.round(snappedRect.y)} pt`,
        });

        let nextBlocks = dragState.initialBlocks.map((b) => {
          if (!selectedSet.has(b.id) || b.locked) return b;
          const nextRect = clampRect(
            {
              x: b.rect.x + sdx,
              y: b.rect.y + sdy,
              width: b.rect.width,
              height: b.rect.height,
            },
            page.widthPt,
            page.heightPt
          );
          return {
            ...b,
            rect: nextRect,
            modified: true,
            needsRedaction: b.origin === 'extracted' ? true : b.needsRedaction,
          };
        });

        let hitBarrier = false;
        if (selectedSet.size === 1 && moveMode !== 'only') {
          const movedAnchor = nextBlocks.find((b) => b.id === dragState.anchorId)!;
          const pushed = applyVerticalPush(
            nextBlocks,
            dragState.anchorId,
            anchorOrig.rect.y + anchorOrig.rect.height,
            movedAnchor.rect.y + movedAnchor.rect.height,
            movedAnchor.rect,
            moveMode,
            page.footerLockY,
            page.heightPt
          );
          nextBlocks = pushed.blocks;
          hitBarrier = pushed.hitBarrier;
        }

        const freshById = new Map(page.blocks.map((b) => [b.id, b]));
        nextBlocks = nextBlocks.map((b) => {
          if (b.type === 'image-patch' && !b.assetId) {
            const fresh = freshById.get(b.id);
            if (fresh?.assetId) {
              return { ...b, assetId: fresh.assetId, fillHoleColor: fresh.fillHoleColor ?? b.fillHoleColor };
            }
          }
          return b;
        });

        latestBlocksRef.current = nextBlocks;
        onUpdateBlocks(
          nextBlocks,
          false,
          hitBarrier ? 'Khối bị đẩy chạm vào giới hạn chân trang đang khóa.' : null
        );
        return;
      }

      if (
        dragState.kind === 'resize' &&
        dragState.initialBlocks &&
        dragState.anchorId &&
        dragState.handle
      ) {
        const anchorOrig = dragState.initialBlocks.find((b) => b.id === dragState.anchorId);
        if (!anchorOrig) return;

        let { x, y, width, height } = anchorOrig.rect;
        const h = dragState.handle;
        if (h.includes('e')) width += dx;
        if (h.includes('s')) height += dy;
        if (h.includes('w')) {
          x += dx;
          width -= dx;
        }
        if (h.includes('n')) {
          y += dy;
          height -= dy;
        }
        if (width < 14) {
          if (h.includes('w')) x -= 14 - width;
          width = 14;
        }
        if (height < 10) {
          if (h.includes('n')) y -= 10 - height;
          height = 10;
        }

        let nextRect = clampRect({ x, y, width, height }, page.widthPt, page.heightPt);
        // Word-like tight reflow: when resizing a text block, preserve exact fontSize and snap height snugly to wrapped lines
        if (anchorOrig.type === 'text') {
          const draftForFit: Block = {
            ...anchorOrig,
            rect: nextRect,
            overflowPolicy: 'grow-push',
          };
          const fit = measureTextBlockFit(draftForFit);
          const tightH = Math.max(12, Math.ceil(fit.neededHeight + 2));
          const isSideOnly = h === 'e' || h === 'w';
          const fittedH = isSideOnly ? tightH : Math.max(nextRect.height, tightH);
          const maxH = Math.max(12, page.heightPt - nextRect.y);
          nextRect = {
            ...nextRect,
            height: Math.min(maxH, fittedH),
          };
        }

        let nextBlocks = dragState.initialBlocks.map((b) => {
          if (b.id !== dragState.anchorId) return b;
          return {
            ...b,
            rect: nextRect,
            overflowPolicy: b.type === 'text' ? ('grow-push' as const) : b.overflowPolicy,
            modified: true,
            contentModified: true,
            needsRedaction: b.origin === 'extracted' ? true : b.needsRedaction,
          };
        });

        let hitBarrier = false;
        if (moveMode !== 'only' && (h.includes('s') || h.includes('n') || anchorOrig.type === 'text')) {
          const pushed = applyVerticalPush(
            nextBlocks,
            dragState.anchorId,
            anchorOrig.rect.y + anchorOrig.rect.height,
            nextRect.y + nextRect.height,
            nextRect,
            moveMode,
            page.footerLockY,
            page.heightPt
          );
          nextBlocks = pushed.blocks;
          hitBarrier = pushed.hitBarrier;
        }

        setLiveBadge({
          x: nextRect.x * zoom,
          y: Math.max(4, nextRect.y * zoom - 24),
          text: `${Math.round(nextRect.width)} × ${Math.round(nextRect.height)} pt`,
        });
        hasMovedRef.current = true;
        const freshById = new Map(page.blocks.map((b) => [b.id, b]));
        nextBlocks = nextBlocks.map((b) => {
          if (b.type === 'image-patch' && !b.assetId) {
            const fresh = freshById.get(b.id);
            if (fresh?.assetId) {
              return { ...b, assetId: fresh.assetId, fillHoleColor: fresh.fillHoleColor ?? b.fillHoleColor };
            }
          }
          return b;
        });
        latestBlocksRef.current = nextBlocks;
        onUpdateBlocks(
          nextBlocks,
          false,
          hitBarrier ? 'Khối bị đẩy chạm vào giới hạn chân trang đang khóa.' : null
        );
      }
    };

    const handleUp = () => {
      if (dragState.kind === 'marquee-select') {
        const mr: Rect = clampRect(
          {
            x: Math.min(dragState.startPtX, dragState.currPtX),
            y: Math.min(dragState.startPtY, dragState.currPtY),
            width: Math.abs(dragState.currPtX - dragState.startPtX),
            height: Math.abs(dragState.currPtY - dragState.startPtY),
          },
          page.widthPt,
          page.heightPt
        );
        if (mr.width > 4 || mr.height > 4) {
          const hitIds = page.blocks
            .filter((b) => !b.hidden && rectsIntersect(b.rect, mr, 0))
            .map((b) => b.id);
          if (hitIds.length > 0) {
            onSelectBlocks(hitIds);
            onChangeRegionSelection?.(null);
          } else if (mr.width >= 8 && mr.height >= 8) {
            // Paint/Preview-style: dragging an empty/scan/image area selects that region directly!
            onSelectBlocks([]);
            onChangeRegionSelection?.({
              rect: mr,
              fillColor: sampleBgForRectPt(mr),
            });
          } else {
            onSelectBlocks([]);
            onChangeRegionSelection?.(null);
          }
        } else {
          onSelectBlocks([]);
          onChangeRegionSelection?.(null);
        }
      } else if (dragState.kind === 'move-region' && dragState.regionOrig) {
        if (hasMovedRef.current && dragState.regionCurrentRect && dragState.regionPreview) {
          const orig = dragState.regionOrig;
          const finalRect = dragState.regionCurrentRect;
          if (Math.hypot(finalRect.x - orig.rect.x, finalRect.y - orig.rect.y) >= 2) {
            onCommitMoveRegion?.(orig.rect, finalRect, dragState.regionPreview, orig.fillColor);
          }
        }
      } else if (dragState.kind === 'resize-region' && dragState.regionOrig) {
        if (hasMovedRef.current && dragState.regionCurrentRect) {
          const nextR = dragState.regionCurrentRect;
          onChangeRegionSelection?.({
            rect: nextR,
            fillColor: sampleBgForRectPt(nextR),
          });
        }
      } else if (dragState.kind === 'marquee-tool') {
        const mr: Rect = clampRect(
          {
            x: Math.min(dragState.startPtX, dragState.currPtX),
            y: Math.min(dragState.startPtY, dragState.currPtY),
            width: Math.abs(dragState.currPtX - dragState.startPtX),
            height: Math.abs(dragState.currPtY - dragState.startPtY),
          },
          page.widthPt,
          page.heightPt
        );
        if (activeTool === 'cut-image' && mr.width > 8 && mr.height > 8) {
          // Select region cleanly so user can drag to move, Delete to cut, Copy, or Type over
          onSelectBlocks([]);
          onChangeRegionSelection?.({
            rect: mr,
            fillColor: sampleBgForRectPt(mr),
          });
          onCutImagePatch({ x: -1, y: -1, width: 0, height: 0 });
        } else if (activeTool === 'redact-box' && mr.width > 6 && mr.height > 6) {
          onAddRedactionZone(mr, sampleBgForRectPt(mr));
        } else if (activeTool === 'rect-add' && mr.width > 6 && mr.height > 6) {
          onCreateRectBlock(mr);
        } else if (activeTool === 'text-add') {
          const box: Rect =
            mr.width > 12 && mr.height > 10
              ? mr
              : clampRect({ x: mr.x, y: mr.y, width: 180, height: 28 }, page.widthPt, page.heightPt);
          onCreateTextBlock(box, sampleBgForRectPt(box));
        }
      } else if (dragState.kind === 'move' || dragState.kind === 'resize') {
        if (hasMovedRef.current) {
          const freshById = new Map(page.blocks.map((b) => [b.id, b]));
          const merged = latestBlocksRef.current.map((b) => {
            if (b.type === 'image-patch' && !b.assetId) {
              const fresh = freshById.get(b.id);
              if (fresh?.assetId) {
                return {
                  ...b,
                  assetId: fresh.assetId,
                  fillHoleColor: fresh.fillHoleColor ?? b.fillHoleColor,
                };
              }
            }
            return b;
          });
          onUpdateBlocks(merged, true, null);
        }
      }

      hasMovedRef.current = false;
      setLiveBadge(null);
      setSnapGuides([]);
      setDragState(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragState, page, zoom, selectedBlockIds, moveMode, activeTool, renderScale]);

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || showOriginalOnly) return;
    if (!isActivePage && onActivatePage) onActivatePage();
    const pt = clientToPt(e.clientX, e.clientY);

    if (activeTool === 'eyedropper') {
      e.preventDefault();
      e.stopPropagation();
      const hex = sampleCanvasPixelAtPt(pt.x, pt.y);
      onPickColor(hex);
      return;
    }

    if (activeTool !== 'select') {
      e.preventDefault();
      e.stopPropagation();
      setEditingBlockId(null);
      setDragState({
        kind: 'marquee-tool',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPtX: pt.x,
        startPtY: pt.y,
        currPtX: pt.x,
        currPtY: pt.y,
      });
      return;
    }

    setEditingBlockId(null);
    // Clicking empty space clears any previous region selection immediately
    if (regionSelection) {
      onChangeRegionSelection?.(null);
    }
    // On touch devices, let dragging empty space scroll the PDF naturally instead of trapping marquee select
    if (e.pointerType === 'touch') {
      onSelectBlocks([]);
      return;
    }
    setDragState({
      kind: 'marquee-select',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPtX: pt.x,
      startPtY: pt.y,
      currPtX: pt.x,
      currPtY: pt.y,
    });
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'eyedropper') {
      const pt = clientToPt(e.clientX, e.clientY);
      setHoverColor(sampleCanvasPixelAtPt(pt.x, pt.y));
    } else if (hoverColor) {
      setHoverColor(null);
    }
  };

  const handleBlockPointerDown = (e: React.PointerEvent, block: Block) => {
    if (e.button !== 0 || showOriginalOnly || activeTool !== 'select') return;
    e.stopPropagation();
    if (!isActivePage && onActivatePage) onActivatePage();

    if (matchStyleSourceMode) {
      onApplyStyleFromBlock(block);
      return;
    }

    if (editingBlockId === block.id) return;

    const pt = clientToPt(e.clientX, e.clientY);
    let nextSelected: string[];
    if (e.shiftKey) {
      nextSelected = selectedBlockIds.includes(block.id)
        ? selectedBlockIds.filter((id) => id !== block.id)
        : [...selectedBlockIds, block.id];
    } else if (selectedBlockIds.includes(block.id)) {
      nextSelected = selectedBlockIds;
    } else {
      nextSelected = [block.id];
    }
    onSelectBlocks(nextSelected);

    if (block.locked) return;

    // Lazily crop extracted PDF image blocks when the user interacts with them
    if (
      block.type === 'image-patch' &&
      block.origin === 'extracted' &&
      !block.assetId &&
      onEnsureImageAsset
    ) {
      onEnsureImageAsset(block.id);
    }

    hasMovedRef.current = false;
    setDragState({
      kind: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPtX: pt.x,
      startPtY: pt.y,
      currPtX: pt.x,
      currPtY: pt.y,
      initialBlocks: page.blocks.map((b) => ({ ...b, rect: { ...b.rect } })),
      anchorId: block.id,
      dragSelectionIds: nextSelected,
    });
  };

  const handleHandlePointerDown = (e: React.PointerEvent, block: Block, dir: HandleDir) => {
    e.stopPropagation();
    e.preventDefault();
    if (block.locked) return;
    if (
      block.type === 'image-patch' &&
      block.origin === 'extracted' &&
      !block.assetId &&
      onEnsureImageAsset
    ) {
      onEnsureImageAsset(block.id);
    }
    const pt = clientToPt(e.clientX, e.clientY);
    hasMovedRef.current = false;
    setDragState({
      kind: 'resize',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPtX: pt.x,
      startPtY: pt.y,
      currPtX: pt.x,
      currPtY: pt.y,
      handle: dir,
      initialBlocks: page.blocks.map((b) => ({ ...b, rect: { ...b.rect } })),
      anchorId: block.id,
      dragSelectionIds: [block.id],
    });
  };

  const handleTextChange = (block: Block, newText: string) => {
    const draft: Block = {
      ...block,
      text: newText,
      modified: true,
      contentModified: true,
      needsRedaction: block.origin === 'extracted' ? true : block.needsRedaction,
    };

    let nextBlocks = page.blocks.map((b) => (b.id === block.id ? draft : b));
    let warn: string | null = null;

    if (draft.overflowPolicy === 'grow-push') {
      const fit = measureTextBlockFit(draft);
      if (fit.neededHeight > draft.rect.height) {
        const oldBottom = draft.rect.y + draft.rect.height;
        const newH = Math.min(page.heightPt - draft.rect.y, Math.ceil(fit.neededHeight + 4));
        const grown: Block = { ...draft, rect: { ...draft.rect, height: newH } };
        nextBlocks = nextBlocks.map((b) => (b.id === block.id ? grown : b));
        const pushed = applyVerticalPush(
          nextBlocks,
          draft.id,
          oldBottom,
          grown.rect.y + grown.rect.height,
          grown.rect,
          moveMode === 'only' ? 'push-column' : moveMode,
          page.footerLockY,
          page.heightPt
        );
        nextBlocks = pushed.blocks;
        if (pushed.hitBarrier) {
          warn = 'Đoạn chữ giãn ra làm khối bên dưới chạm chân trang đang khóa.';
        }
      }
    }

    onUpdateBlocks(nextBlocks, false, warn);
  };

  const marqueeRect =
    dragState && (dragState.kind === 'marquee-select' || dragState.kind === 'marquee-tool')
      ? {
          x: Math.min(dragState.startPtX, dragState.currPtX),
          y: Math.min(dragState.startPtY, dragState.currPtY),
          width: Math.abs(dragState.currPtX - dragState.startPtX),
          height: Math.abs(dragState.currPtY - dragState.startPtY),
        }
      : null;

  const cursorClass = matchStyleSourceMode
    ? 'cursor-copy'
    : activeTool === 'eyedropper'
    ? 'cursor-crosshair'
    : activeTool === 'text-add'
    ? 'cursor-text'
    : activeTool !== 'select'
    ? 'cursor-crosshair'
    : 'cursor-default';

  // Lazily capture exact original PDF pixels for any pushed/moved untouched extracted text block
  useEffect(() => {
    const needed = page.blocks.filter(
      (b) => isPositionOnlyBlock(b) && !positionOnlyPreviews[b.id] && !fetchingPreviewsRef.current.has(b.id)
    );
    if (needed.length === 0) return;

    let cancelled = false;
    for (const blk of needed) {
      const orig = blk.originalRect;
      if (!orig) continue;
      // Fast synchronous capture from mounted high-DPI tiles when already rendered
      const sync = capturePatchFromTiles(orig);
      if (sync) {
        setPositionOnlyPreviews((prev) => ({ ...prev, [blk.id]: sync.asset.dataUrl }));
        continue;
      }
      fetchingPreviewsRef.current.add(blk.id);
      cutPatchFromPage(page.sourceId, page.sourcePageIndex, orig, 3)
        .then(({ asset }) => {
          if (!cancelled) {
            setPositionOnlyPreviews((prev) => ({ ...prev, [blk.id]: asset.dataUrl }));
          }
        })
        .catch(() => {
          // leave linesMeta fallback
        })
        .finally(() => {
          fetchingPreviewsRef.current.delete(blk.id);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [page.blocks, page.sourceId, page.sourcePageIndex, positionOnlyPreviews]);

  const visibleBlocks = [...page.blocks].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <div
      ref={pageBoxRef}
      onPointerDown={() => {
        if (!isActivePage && onActivatePage) onActivatePage();
      }}
      className={`relative mx-auto bg-white shadow-[0_1px_3px_rgba(17,24,39,0.08),0_8px_24px_rgba(17,24,39,0.06)] ${
        isActivePage ? 'ring-1 ring-[#2563EB]/20' : ''
      }`}
      style={{
        width: widthPx,
        height: heightPx,
        transform: page.addedRotation ? `rotate(${page.addedRotation}deg)` : undefined,
      }}
    >
        {mountedTiles.map((tile) => (
          <PdfTile
            key={`${page.sourceId}_${page.sourcePageIndex}_${tile.index}_${allTiles.length}`}
            sourceId={page.sourceId}
            sourcePageIndex={page.sourcePageIndex}
            widthPt={page.widthPt}
            tile={tile}
            zoom={zoom}
            renderScale={renderScale}
            onRegister={handleRegisterTile}
            onError={setRenderError}
            onBusy={handleTileBusy}
          />
        ))}

        {rendering && (
          <div className="pointer-events-none sticky top-2 z-50 float-right mr-2 rounded bg-white/90 px-2 py-0.5 text-[11px] text-slate-500 shadow-xs">
            Đang vẽ nét cao…
          </div>
        )}

        {renderError && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/95 p-6 text-center text-sm text-red-700">
            {renderError}
          </div>
        )}

        {!showOriginalOnly && (
          <div
            ref={overlayRef}
            className={`absolute inset-0 ${cursorClass}`}
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
          >
            {/* Covered holes for moved/hidden/edited original blocks */}
            {page.blocks.map((blk) => {
              if (blk.origin !== 'extracted' || !blk.originalRect) return null;
              if (!blk.modified && !blk.hidden && !blk.needsRedaction) return null;
              return (
                <div
                  key={`hole_${blk.id}`}
                  className="pointer-events-none absolute"
                  style={{
                    left: blk.originalRect.x * zoom,
                    top: blk.originalRect.y * zoom,
                    width: blk.originalRect.width * zoom,
                    height: blk.originalRect.height * zoom,
                    backgroundColor: blk.fillHoleColor || blk.backgroundColor || '#ffffff',
                  }}
                />
              );
            })}

            {/* Explicit redaction zones (clean matched fill normally, hatch + delete chip on redaction preview) */}
            {page.redactions.map((rz) => (
              <div
                key={rz.id}
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeTool === 'select' && showRedactionPreview) onToggleRedactionZone(rz.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDeleteRedactionZone(rz.id);
                }}
                title={
                  rz.enabled
                    ? 'Vùng đã cắt / xóa sạch (chuột phải để bỏ vùng xóa)'
                    : 'Vùng xóa đang tạm tắt'
                }
                className={`absolute ${
                  showRedactionPreview && rz.enabled
                    ? 'redact-hatch cursor-pointer'
                    : rz.enabled
                    ? 'pointer-events-none'
                    : 'border border-dashed border-slate-400 opacity-50 cursor-pointer'
                }`}
                style={{
                  left: rz.rect.x * zoom,
                  top: rz.rect.y * zoom,
                  width: rz.rect.width * zoom,
                  height: rz.rect.height * zoom,
                  backgroundColor: showRedactionPreview || !rz.enabled ? undefined : rz.fillColor,
                }}
              >
                {showRedactionPreview && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRedactionZone(rz.id);
                    }}
                    className="absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white shadow-sm hover:bg-red-700 cursor-pointer"
                    title="Khôi phục vùng này (bỏ vùng xóa)"
                    aria-label="Khôi phục vùng xóa"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            ))}

            {/* Blocks */}
            {visibleBlocks.map((blk) => {
              if (blk.hidden) return null;
              const isSelected = selectedBlockIds.includes(blk.id);
              const isEditing = editingBlockId === blk.id;
              const shouldRenderContent =
                blk.origin === 'user' || blk.modified || blk.needsRedaction;

              const fit =
                blk.type === 'text' && shouldRenderContent
                  ? measureTextBlockFit(blk)
                  : null;
              const effectiveFontSize =
                blk.type === 'text' && blk.overflowPolicy === 'shrink' && fit && !fit.fits
                  ? fit.suggestedFontSize
                  : blk.fontSize ?? 11;
              const isOverflowWarn =
                blk.type === 'text' && blk.overflowPolicy === 'warn' && fit && !fit.fits;

              return (
                <div
                  key={blk.id}
                  data-block-id={blk.id}
                  onPointerDown={(e) => handleBlockPointerDown(e, blk)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (blk.type === 'text' && !blk.locked && activeTool === 'select') {
                      onSelectBlocks([blk.id]);
                      setEditingBlockId(blk.id);
                    }
                  }}
                  style={{
                    left: blk.rect.x * zoom,
                    top: blk.rect.y * zoom,
                    width: blk.rect.width * zoom,
                    height: blk.rect.height * zoom,
                    zIndex: isSelected ? 40 : blk.zIndex,
                    opacity: blk.opacity ?? 1,
                    backgroundColor:
                      blk.type === 'rect' && blk.backgroundMode !== 'transparent'
                        ? blk.backgroundColor || '#ffffff'
                        : blk.type === 'text' &&
                          shouldRenderContent &&
                          blk.backgroundMode !== 'transparent'
                        ? blk.backgroundColor || '#ffffff'
                        : undefined,
                    border:
                      blk.type === 'rect' && (blk.strokeWidth ?? 0) > 0
                        ? `${(blk.strokeWidth ?? 1) * zoom}px solid ${blk.strokeColor || '#334155'}`
                        : undefined,
                  }}
                  className={`absolute select-none ${
                    isSelected
                      ? 'outline-2 outline-blue-600 touch-none'
                      : isOverflowWarn
                      ? 'outline-2 outline-red-500'
                      : showOutlines
                      ? blk.locked
                        ? 'outline-1 outline-dashed outline-amber-500/70'
                        : 'hover:outline-1 hover:outline-blue-500/80 outline-1 outline-dashed outline-slate-400/55'
                      : 'hover:outline-1 hover:outline-blue-400/60'
                  } ${
                    blk.locked
                      ? 'cursor-not-allowed'
                      : activeTool === 'select' && !isEditing
                      ? isSelected
                        ? 'cursor-move'
                        : 'cursor-pointer'
                      : ''
                  }`}
                >
                  {/* Image or cut-out patch */}
                  {(blk.type === 'image' || blk.type === 'image-patch') &&
                    blk.assetId &&
                    assets[blk.assetId] && (
                      <img
                        src={assets[blk.assetId].dataUrl}
                        alt={assets[blk.assetId].name || 'Hình ảnh'}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="h-full w-full object-fill pointer-events-none"
                      />
                    )}

                  {/* Modified / user text block content */}
                  {blk.type === 'text' && shouldRenderContent && !isEditing && (() => {
                    if (isPositionOnlyBlock(blk)) {
                      const previewUrl = positionOnlyPreviews[blk.id];
                      if (previewUrl) {
                        return (
                          <img
                            src={previewUrl}
                            alt={blk.text ?? ''}
                            draggable={false}
                            className="h-full w-full object-fill pointer-events-none"
                          />
                        );
                      }
                      if (blk.linesMeta && blk.linesMeta.length > 0 && blk.originalRect) {
                        const ox = blk.originalRect.x;
                        const oy = blk.originalRect.y;
                        return (
                          <div className="relative h-full w-full pointer-events-none">
                            {blk.linesMeta.map((ln, li) => (
                              <div
                                key={li}
                                className="absolute whitespace-pre"
                                style={{
                                  left: (ln.rect.x - ox) * zoom,
                                  top: (ln.rect.y - oy) * zoom,
                                  fontFamily: cssFontFamily(blk.fontFamily),
                                  fontSize: (ln.fontSize || blk.fontSize || 11) * zoom,
                                  fontWeight: blk.bold ? 700 : 400,
                                  fontStyle: blk.italic ? 'italic' : 'normal',
                                  color: blk.textColor || '#111827',
                                  lineHeight: 1.15,
                                }}
                              >
                                {ln.text}
                              </div>
                            ))}
                          </div>
                        );
                      }
                    }

                    return (
                      <div
                        className="h-full w-full overflow-visible whitespace-pre-wrap break-words pointer-events-none"
                        style={{
                          fontFamily: cssFontFamily(blk.fontFamily),
                          fontSize: effectiveFontSize * zoom,
                          fontWeight: blk.bold ? 700 : 400,
                          fontStyle: blk.italic ? 'italic' : 'normal',
                          color: blk.textColor || '#111827',
                          textAlign: blk.textAlign || 'left',
                          lineHeight: blk.lineHeight ?? 1.25,
                        }}
                      >
                        {blk.text}
                      </div>
                    );
                  })()}

                  {/* Inline Vietnamese textarea editor */}
                  {blk.type === 'text' && isEditing && (
                    <textarea
                      autoFocus
                      value={blk.text ?? ''}
                      onFocus={(e) => {
                        if (blk.text === 'Nhập nội dung mới') {
                          e.currentTarget.select();
                        }
                      }}
                      onChange={(e) => handleTextChange(blk, e.target.value)}
                      onBlur={() => {
                        setEditingBlockId(null);
                        onUpdateBlocks(latestBlocksRef.current, true, null);
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Escape') {
                          setEditingBlockId(null);
                          onUpdateBlocks(latestBlocksRef.current, true, null);
                        }
                      }}
                      className="h-full w-full resize-none border-0 bg-white/95 p-0 outline-none focus:ring-2 focus:ring-blue-600"
                      style={{
                        fontFamily: cssFontFamily(blk.fontFamily),
                        fontSize: (blk.fontSize ?? 11) * zoom,
                        fontWeight: blk.bold ? 700 : 400,
                        fontStyle: blk.italic ? 'italic' : 'normal',
                        color: blk.textColor || '#111827',
                        textAlign: blk.textAlign || 'left',
                        lineHeight: blk.lineHeight ?? 1.25,
                      }}
                    />
                  )}

                  {/* Lock indicator */}
                  {blk.locked && (showOutlines || isSelected) && (
                    <span
                      className="pointer-events-none absolute -right-2 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-amber-600 text-white"
                      title="Khối đang khóa"
                    >
                      <Lock className="h-2.5 w-2.5" />
                    </span>
                  )}

                  {/* Resize handles — large invisible hit target for easy mouse & touch grabbing */}
                  {isSelected &&
                    !blk.locked &&
                    !isEditing &&
                    selectedBlockIds.length === 1 &&
                    HANDLES.map((hd) => (
                      <div
                        key={hd.dir}
                        onPointerDown={(e) => handleHandlePointerDown(e, blk, hd.dir)}
                        className={`absolute z-50 flex h-[10px] w-[10px] items-center justify-center rounded-full border-[1.5px] border-[#2563EB] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.2)] touch-none before:absolute before:-inset-3.5 before:content-[''] ${hd.className}`}
                        title="Kéo để thay đổi kích thước"
                      />
                    ))}
                </div>
              );
            })}

            {/* Live coordinate / dimension badge while dragging or resizing */}
            {liveBadge && (
              <div
                className="pointer-events-none absolute z-50 rounded bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] font-medium text-white shadow-sm tabular-nums whitespace-nowrap"
                style={{ left: liveBadge.x, top: liveBadge.y }}
              >
                {liveBadge.text}
              </div>
            )}

            {/* Redaction preview overlay for modified/hidden/moved extracted blocks */}
            {showRedactionPreview &&
              page.blocks.map((blk) => {
                if (blk.origin !== 'extracted' || !blk.originalRect) return null;
                if (!blk.needsRedaction && !blk.hidden && !blk.modified) return null;
                return (
                  <div
                    key={`rprev_${blk.id}`}
                    className="redact-hatch pointer-events-none absolute z-50"
                    style={{
                      left: blk.originalRect.x * zoom,
                      top: blk.originalRect.y * zoom,
                      width: blk.originalRect.width * zoom,
                      height: blk.originalRect.height * zoom,
                    }}
                    title="Vùng gốc sẽ bị xóa vĩnh viễn khi Xuất sạch"
                  />
                );
              })}

            {/* Header lock guide */}
            {page.headerLockY !== null && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pt = clientToPt(e.clientX, e.clientY);
                  setDragState({
                    kind: 'drag-header',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startPtX: pt.x,
                    startPtY: pt.y,
                    currPtX: pt.x,
                    currPtY: pt.y,
                  });
                }}
                style={{ top: page.headerLockY * zoom }}
                className="absolute inset-x-0 z-30 h-px cursor-ns-resize border-t-2 border-dashed border-amber-500"
              >
                <span className="absolute right-1 -top-4 rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  Giới hạn đầu trang
                </span>
              </div>
            )}

            {/* Footer lock guide */}
            {page.footerLockY !== null && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pt = clientToPt(e.clientX, e.clientY);
                  setDragState({
                    kind: 'drag-footer',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startPtX: pt.x,
                    startPtY: pt.y,
                    currPtX: pt.x,
                    currPtY: pt.y,
                  });
                }}
                style={{ top: page.footerLockY * zoom }}
                className="absolute inset-x-0 z-30 h-px cursor-ns-resize border-t-2 border-dashed border-amber-500"
              >
                <span className="absolute right-1 top-1 rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  Giới hạn chân trang
                </span>
              </div>
            )}

            {/* Smart alignment snap guides */}
            {snapGuides.map((g, i) =>
              g.axis === 'x' ? (
                <div
                  key={`gx_${i}`}
                  className="pointer-events-none absolute inset-y-0 z-50 w-px bg-blue-600"
                  style={{ left: g.position * zoom }}
                />
              ) : (
                <div
                  key={`gy_${i}`}
                  className="pointer-events-none absolute inset-x-0 z-50 h-px bg-blue-600"
                  style={{ top: g.position * zoom }}
                />
              )
            )}

            {/* Active interactive region selection (drag-select on scan/image area -> move / Delete to cut / Copy / Type over) */}
            {regionSelection && (() => {
              const isMovingRegion = dragState?.kind === 'move-region' && dragState.regionCurrentRect && dragState.regionPreview;
              const isResizingRegion = dragState?.kind === 'resize-region' && dragState.regionCurrentRect;
              const activeRect = isResizingRegion
                ? dragState.regionCurrentRect!
                : isMovingRegion
                ? dragState.regionCurrentRect!
                : regionSelection.rect;
              const rx = activeRect.x * zoom;
              const ry = activeRect.y * zoom;
              const rw = activeRect.width * zoom;
              const rh = activeRect.height * zoom;
              const barTop = ry >= 44 ? ry - 38 : ry + rh + 8;
              const barLeft = Math.max(4, Math.min(widthPx - 236, rx));

              return (
                <>
                  {/* Background hole shown instantly while lifting & moving the selected region */}
                  {isMovingRegion && (
                    <div
                      className="pointer-events-none absolute z-30"
                      style={{
                        left: regionSelection.rect.x * zoom,
                        top: regionSelection.rect.y * zoom,
                        width: regionSelection.rect.width * zoom,
                        height: regionSelection.rect.height * zoom,
                        backgroundColor: regionSelection.fillColor,
                      }}
                    />
                  )}

                  <div
                    onPointerDown={(e) => {
                      if (e.button !== 0 || showOriginalOnly) return;
                      e.stopPropagation();
                      e.preventDefault();
                      const captured = capturePatchFromTiles(regionSelection.rect);
                      if (!captured) return;
                      const pt = clientToPt(e.clientX, e.clientY);
                      hasMovedRef.current = false;
                      setDragState({
                        kind: 'move-region',
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        startPtX: pt.x,
                        startPtY: pt.y,
                        currPtX: pt.x,
                        currPtY: pt.y,
                        regionOrig: regionSelection,
                        regionPreview: captured.asset,
                        regionCurrentRect: regionSelection.rect,
                      });
                    }}
                    className="absolute z-40 cursor-move border-2 border-dashed border-blue-600 bg-blue-500/8 touch-none"
                    style={{ left: rx, top: ry, width: rw, height: rh }}
                    title="Kéo để dời vùng này · Nhấn Delete để cắt"
                  >
                    {isMovingRegion && dragState.regionPreview && (
                      <img
                        src={dragState.regionPreview.dataUrl}
                        alt=""
                        draggable={false}
                        className="pointer-events-none h-full w-full object-fill opacity-95 shadow-lg"
                      />
                    )}

                    {/* Resize handles for adjusting selection boundary before moving/cutting */}
                    {!isMovingRegion &&
                      HANDLES.map((hd) => (
                        <div
                          key={`rg_${hd.dir}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            const pt = clientToPt(e.clientX, e.clientY);
                            hasMovedRef.current = false;
                            setDragState({
                              kind: 'resize-region',
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              startPtX: pt.x,
                              startPtY: pt.y,
                              currPtX: pt.x,
                              currPtY: pt.y,
                              handle: hd.dir,
                              regionOrig: regionSelection,
                              regionCurrentRect: regionSelection.rect,
                            });
                          }}
                          className={`absolute z-50 flex h-[10px] w-[10px] items-center justify-center rounded-full border-[1.5px] border-[#2563EB] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.2)] touch-none before:absolute before:-inset-3.5 before:content-[''] ${hd.className}`}
                          title="Kéo để chỉnh lại khung chọn"
                        />
                      ))}
                  </div>

                  {/* Compact contextual action bar */}
                  {!isMovingRegion && !isResizingRegion && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute z-50 flex items-center gap-0.5 rounded-[10px] bg-white/95 p-1 shadow-[0_6px_20px_rgba(17,24,39,0.14)] backdrop-blur-xs anim-scale-in"
                      style={{ left: barLeft, top: barTop }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const captured = capturePatchFromTiles(regionSelection.rect);
                          if (captured) onCopyRegion?.(regionSelection, captured.asset);
                        }}
                        className="flex min-h-[36px] lg:min-h-[30px] items-center gap-1 rounded-[6px] px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F4F5F7] whitespace-nowrap cursor-pointer"
                        title="Sao chép vùng này thành mảnh ảnh mới (Ctrl+C)"
                      >
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Chép</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onReplaceRegionWithText?.(regionSelection)}
                        className="flex min-h-[36px] lg:min-h-[30px] items-center gap-1 rounded-[6px] px-2.5 text-[12px] font-medium text-[#2563EB] hover:bg-[#EFF6FF] whitespace-nowrap cursor-pointer"
                        title="Xóa vùng này và gõ chữ tiếng Việt đè lên ngay"
                      >
                        <Type className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Đè chữ</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCutRegion?.(regionSelection)}
                        className="flex min-h-[36px] lg:min-h-[30px] items-center gap-1 rounded-[6px] px-2.5 text-[12px] font-medium text-[#DC2626] hover:bg-red-50 whitespace-nowrap cursor-pointer"
                        title="Cắt / xóa sạch vùng này (Delete)"
                      >
                        <Scissors className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Cắt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeRegionSelection?.(null)}
                        className="flex min-h-[36px] min-w-[36px] lg:min-h-[30px] lg:min-w-[30px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] cursor-pointer"
                        title="Bỏ chọn (Esc)"
                        aria-label="Bỏ chọn vùng"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  )}
                </>
              );
            })()}

            {/* Active drag marquee */}
            {marqueeRect && (
              <div
                className={`pointer-events-none absolute z-50 border ${
                  activeTool === 'cut-image'
                    ? 'border-blue-600 bg-blue-500/15 border-dashed'
                    : activeTool === 'redact-box'
                    ? 'border-red-600 bg-red-500/20 border-dashed'
                    : activeTool === 'rect-add'
                    ? 'border-slate-700 bg-slate-500/10'
                    : 'border-blue-500 bg-blue-500/10 border-dashed'
                }`}
                style={{
                  left: marqueeRect.x * zoom,
                  top: marqueeRect.y * zoom,
                  width: marqueeRect.width * zoom,
                  height: marqueeRect.height * zoom,
                }}
              />
            )}

            {/* Eyedropper color preview chip */}
            {activeTool === 'eyedropper' && hoverColor && (
              <div className="pointer-events-none sticky top-2 ml-2 inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white/95 px-2 py-1 text-[11px] font-mono text-slate-800 shadow-sm">
                <span
                  className="h-3 w-3 rounded-sm border border-slate-300"
                  style={{ backgroundColor: hoverColor }}
                />
                <span>{hoverColor.toUpperCase()}</span>
              </div>
            )}
          </div>
        )}
      </div>
  );
};
