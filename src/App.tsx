import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Eye,
  FileText,
  FolderOpen,
  ImagePlus,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Plus,
  Redo2,
  Save,
  Scissors,
  SlidersHorizontal,
  Square,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  AssetEntry,
  Block,
  DocumentProject,
  ExportOptions,
  MoveMode,
  PageModel,
  Rect,
  RegionSelection,
  SignatureItem,
  ToolId,
} from './types/pdf';
import {
  detectPageWarnings,
  makeId,
  normalizeRotation,
  unionRects,
} from './lib/layoutMath';
import {
  createSampleVietnamesePdf,
  cutPatchFromPage,
  exportProjectToPdf,
  openPdfFile,
} from './lib/pdfEngine';
import { PageSidebar } from './components/PageSidebar';
import { PageCanvas } from './components/PageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { PagePropsPopover } from './components/PagePropsPopover';
import { SignatureModal } from './components/SignatureModal';
import { ExportModal } from './components/ExportModal';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';

interface PendingPassword {
  bytes: Uint8Array;
  fileName: string;
  merge: boolean;
}

const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];

const TOOL_BUTTONS: Array<{
  id: ToolId;
  label: string;
  icon: React.ElementType;
  title: string;
  touchOnly?: boolean;
}> = [
  {
    id: 'select',
    label: 'Chọn',
    icon: MousePointer2,
    title: 'Chọn khối hoặc khoanh vùng trên trang scan/ảnh: kéo để dời, Delete để cắt (V)',
  },
  {
    id: 'cut-image',
    label: 'Vùng',
    icon: Scissors,
    title: 'Khoanh vùng trên ảnh/scan để dời, cắt, chép hoặc đè chữ (C)',
    touchOnly: true,
  },
  {
    id: 'text-add',
    label: 'Thêm chữ',
    icon: Type,
    title: 'Nhấp hoặc kéo để thêm khung chữ tiếng Việt (T)',
  },
  {
    id: 'redact-box',
    label: 'Xóa vùng',
    icon: Eraser,
    title: 'Khoanh nhanh để xóa sạch một vùng (R)',
  },
  {
    id: 'rect-add',
    label: 'Khung',
    icon: Square,
    title: 'Vẽ hình chữ nhật che nền hoặc khung viền',
  },
];

export default function App() {
  const [project, setProject] = useState<DocumentProject | null>(null);
  const [historyPast, setHistoryPast] = useState<PageModel[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<PageModel[][]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [moveMode, setMoveMode] = useState<MoveMode>('only');
  const [zoom, setZoom] = useState(1.1);
  const [showOutlines, setShowOutlines] = useState(true);
  const [showOriginalOnly, setShowOriginalOnly] = useState(false);
  const [showRedactionPreview, setShowRedactionPreview] = useState(false);
  const [matchStyleSourceMode, setMatchStyleSourceMode] = useState(false);

  const [showSignModal, setShowSignModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showPagesDrawer, setShowPagesDrawer] = useState(false);
  const [showInspectorDrawer, setShowInspectorDrawer] = useState(false);
  const [showPagePropsPopover, setShowPagePropsPopover] = useState(false);
  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'warn' | 'ok' } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [pendingPassword, setPendingPassword] = useState<PendingPassword | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [regionSelection, setRegionSelection] = useState<{
    pageId: string;
    region: RegionSelection;
  } | null>(null);
  const [autoEditBlockId, setAutoEditBlockId] = useState<string | null>(null);
  const clipboardBlocksRef = useRef<Block[]>([]);

  const computeFitWidthZoom = useCallback((pageWidthPt: number) => {
    const availW =
      typeof window !== 'undefined'
        ? Math.max(280, window.innerWidth - (window.innerWidth >= 640 ? 64 : 24))
        : 600;
    const z = availW / Math.max(100, pageWidthPt);
    return Math.max(0.35, Math.min(1.5, Math.round(z * 100) / 100));
  }, []);

  const openFileRef = useRef<HTMLInputElement | null>(null);
  const mergeFileRef = useRef<HTMLInputElement | null>(null);
  const imageFileRef = useRef<HTMLInputElement | null>(null);
  const canvasScrollRef = useRef<HTMLElement | null>(null);
  const pageSlotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const toastTimerRef = useRef<number | null>(null);

  const clampZoom = useCallback((val: number) => {
    return Math.max(0.25, Math.min(3, Math.round(val * 100) / 100));
  }, []);

  const notify = useCallback((text: string, tone: 'info' | 'warn' | 'ok' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    const onOfflineReady = () => notify('Đã lưu cache — sẵn sàng dùng offline!', 'ok');
    const onUpdateReady = () => notify('Đã có phiên bản mới. Tải lại trang để cập nhật.', 'info');
    window.addEventListener('pdfkhoi:offline-ready', onOfflineReady);
    window.addEventListener('pdfkhoi:update-ready', onUpdateReady);
    return () => {
      window.removeEventListener('pdfkhoi:offline-ready', onOfflineReady);
      window.removeEventListener('pdfkhoi:update-ready', onUpdateReady);
    };
  }, [notify]);

  const activePageIndex = useMemo(() => {
    if (!project || project.pages.length === 0) return 0;
    const idx = project.pages.findIndex((p) => p.id === activePageId);
    return idx >= 0 ? idx : 0;
  }, [project, activePageId]);

  const activePage = useMemo(() => {
    if (!project || project.pages.length === 0) return null;
    return project.pages[activePageIndex] ?? project.pages[0];
  }, [project, activePageIndex]);

  const scrollToPage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    setRegionSelection((prev) => (prev && prev.pageId === pageId ? prev : null));
    const slot = pageSlotRefs.current.get(pageId);
    if (slot) {
      slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const selectedBlocks = useMemo(() => {
    if (!activePage) return [];
    const set = new Set(selectedBlockIds);
    return activePage.blocks.filter((b) => set.has(b.id) && !b.hidden);
  }, [activePage, selectedBlockIds]);

  const warnings = useMemo(() => {
    if (!activePage) return [];
    return detectPageWarnings(activePage);
  }, [activePage]);

  const pushPagesSnapshot = useCallback((currentPages: PageModel[]) => {
    setHistoryPast((prev) => [...prev.slice(-39), structuredClone(currentPages)]);
    setHistoryFuture([]);
  }, []);

  const commitPageChange = useCallback(
    (updater: (pages: PageModel[]) => PageModel[], recordHistory = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        if (recordHistory) {
          pushPagesSnapshot(prev.pages);
        }
        return { ...prev, pages: updater(prev.pages) };
      });
    },
    [pushPagesSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (!project || historyPast.length === 0) return;
    const prevPages = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [structuredClone(project.pages), ...f.slice(0, 39)]);
    setProject({ ...project, pages: prevPages });
    setSelectedBlockIds([]);
  }, [project, historyPast]);

  const handleRedo = useCallback(() => {
    if (!project || historyFuture.length === 0) return;
    const nextPages = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-39), structuredClone(project.pages)]);
    setProject({ ...project, pages: nextPages });
    setSelectedBlockIds([]);
  }, [project, historyFuture]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isInput) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isInput) return;
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        if (!activePage) return;
        e.preventDefault();
        setZoom((z) => clampZoom(z + 0.15));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        if (!activePage) return;
        e.preventDefault();
        setZoom((z) => clampZoom(z - 0.15));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        if (!activePage) return;
        e.preventDefault();
        setZoom(computeFitWidthZoom(activePage.widthPt));
        return;
      }
      if (isInput || !activePage || showExportModal || showSignModal || pendingPassword) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setShowOriginalOnly(true);
        return;
      }

      if (e.key === 'Escape') {
        setActiveTool('select');
        setMatchStyleSourceMode(false);
        setRegionSelection(null);
        return;
      }

      // Copy / Paste selected blocks
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        if (selectedBlockIds.length > 0) {
          const toCopy = activePage.blocks.filter(
            (b) => selectedBlockIds.includes(b.id) && !b.hidden
          );
          if (toCopy.length > 0) {
            e.preventDefault();
            clipboardBlocksRef.current = structuredClone(toCopy);
            notify(`Đã sao chép ${toCopy.length} khối (Ctrl+V để dán).`, 'info');
          }
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        if (clipboardBlocksRef.current.length > 0) {
          e.preventDefault();
          const maxZ = Math.max(1, ...activePage.blocks.map((b) => b.zIndex));
          const pasted: Block[] = clipboardBlocksRef.current.map((b, i) => ({
            ...structuredClone(b),
            id: makeId('blk'),
            origin: 'user',
            originalRect: undefined,
            rect: {
              ...b.rect,
              x: Math.min(activePage.widthPt - b.rect.width, b.rect.x + 12),
              y: Math.min(activePage.heightPt - b.rect.height, b.rect.y + 12),
            },
            zIndex: maxZ + i + 1,
            locked: false,
            needsRedaction: false,
            modified: true,
          }));
          commitPageChange((pages) =>
            pages.map((p) =>
              p.id === activePage.id ? { ...p, blocks: [...p.blocks, ...pasted] } : p
            )
          );
          setSelectedBlockIds(pasted.map((b) => b.id));
          setRegionSelection(null);
          notify(`Đã dán ${pasted.length} khối.`, 'ok');
        }
        return;
      }

      if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) setActiveTool('select');
      if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) setActiveTool('text-add');
      if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) setActiveTool('cut-image');
      if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) setActiveTool('redact-box');
      if (e.key.toLowerCase() === 'i' && !e.ctrlKey && !e.metaKey) setActiveTool('eyedropper');

      // Interactive region selection shortcuts: Delete cuts region, Arrows nudge region box
      if (regionSelection && regionSelection.pageId === activePage.id) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          const targetRegion = regionSelection.region;
          commitPageChange((pages) =>
            pages.map((p) =>
              p.id === activePage.id
                ? {
                    ...p,
                    redactions: [
                      ...p.redactions,
                      {
                        id: makeId('red'),
                        rect: { ...targetRegion.rect },
                        fillColor: targetRegion.fillColor,
                        enabled: true,
                        label: 'Vùng đã cắt',
                      },
                    ],
                  }
                : p
            )
          );
          setRegionSelection(null);
          notify('Đã cắt vùng chọn (Ctrl+Z để hoàn tác · Xuất sạch để xóa vĩnh viễn).', 'ok');
          return;
        }
        const rStep = e.shiftKey ? 10 : 1;
        let rdx = 0;
        let rdy = 0;
        if (e.key === 'ArrowLeft') rdx = -rStep;
        if (e.key === 'ArrowRight') rdx = rStep;
        if (e.key === 'ArrowUp') rdy = -rStep;
        if (e.key === 'ArrowDown') rdy = rStep;
        if (rdx !== 0 || rdy !== 0) {
          e.preventDefault();
          setRegionSelection((prev) =>
            prev
              ? {
                  ...prev,
                  region: {
                    ...prev.region,
                    rect: {
                      ...prev.region.rect,
                      x: Math.max(0, Math.min(activePage.widthPt - prev.region.rect.width, prev.region.rect.x + rdx)),
                      y: Math.max(0, Math.min(activePage.heightPt - prev.region.rect.height, prev.region.rect.y + rdy)),
                    },
                  },
                }
              : null
          );
          return;
        }
      }

      if (selectedBlockIds.length === 0) {
        const scroller = canvasScrollRef.current;
        if (e.key === 'ArrowDown' && scroller) {
          e.preventDefault();
          scroller.scrollBy({ top: 180, behavior: 'smooth' });
          return;
        }
        if (e.key === 'ArrowUp' && scroller) {
          e.preventDefault();
          scroller.scrollBy({ top: -180, behavior: 'smooth' });
          return;
        }
        if (e.key === 'PageDown' && scroller) {
          e.preventDefault();
          scroller.scrollBy({ top: Math.round(scroller.clientHeight * 0.85), behavior: 'smooth' });
          return;
        }
        if (e.key === 'PageUp' && scroller) {
          e.preventDefault();
          scroller.scrollBy({ top: -Math.round(scroller.clientHeight * 0.85), behavior: 'smooth' });
          return;
        }
        if (e.key === 'ArrowRight' && project && activePageIndex < project.pages.length - 1) {
          e.preventDefault();
          scrollToPage(project.pages[activePageIndex + 1].id);
          return;
        }
        if (e.key === 'ArrowLeft' && project && activePageIndex > 0) {
          e.preventDefault();
          scrollToPage(project.pages[activePageIndex - 1].id);
          return;
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        commitPageChange((pages) =>
          pages.map((p) => {
            if (p.id !== activePage.id) return p;
            return {
              ...p,
              blocks: p.blocks
                .map((b) => {
                  if (!selectedBlockIds.includes(b.id) || b.locked) return b;
                  if (b.origin === 'extracted') {
                    return { ...b, hidden: true, needsRedaction: true, modified: true };
                  }
                  return null;
                })
                .filter((x): x is Block => x !== null),
            };
          })
        );
        setSelectedBlockIds([]);
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      if (e.key === 'ArrowRight') dx = step;
      if (e.key === 'ArrowUp') dy = -step;
      if (e.key === 'ArrowDown') dy = step;
      if (dx !== 0 || dy !== 0) {
        e.preventDefault();
        commitPageChange((pages) =>
          pages.map((p) => {
            if (p.id !== activePage.id) return p;
            return {
              ...p,
              blocks: p.blocks.map((b) => {
                if (!selectedBlockIds.includes(b.id) || b.locked) return b;
                return {
                  ...b,
                  rect: { ...b.rect, x: b.rect.x + dx, y: b.rect.y + dy },
                  modified: true,
                  needsRedaction: b.origin === 'extracted' ? true : b.needsRedaction,
                };
              }),
            };
          })
        );
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setShowOriginalOnly(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activePage,
    activePageIndex,
    project,
    selectedBlockIds,
    regionSelection,
    showExportModal,
    showSignModal,
    pendingPassword,
    handleUndo,
    handleRedo,
    commitPageChange,
    clampZoom,
    computeFitWidthZoom,
    scrollToPage,
    notify,
  ]);

  // Track active page automatically when scrolling across multi-page stack
  useEffect(() => {
    const scroller = canvasScrollRef.current;
    if (!scroller || !project || project.pages.length === 0) return;
    const onScroll = () => {
      const midY = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.35;
      let bestId = project.pages[0].id;
      let bestDist = Infinity;
      for (const p of project.pages) {
        const el = pageSlotRefs.current.get(p.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= midY && r.bottom >= midY) {
          bestId = p.id;
          break;
        }
        const dist = Math.min(Math.abs(r.top - midY), Math.abs(r.bottom - midY));
        if (dist < bestDist) {
          bestDist = dist;
          bestId = p.id;
        }
      }
      setActivePageId((prev) => (prev === bestId ? prev : bestId));
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [project]);

  // Ctrl/Cmd + Mouse Wheel zoom over PDF viewport
  useEffect(() => {
    const el = canvasScrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoom((z) => clampZoom(z + delta));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activePage?.id, clampZoom]);

  const loadPdfBytes = async (
    bytes: Uint8Array,
    fileName: string,
    merge = false,
    password?: string
  ) => {
    setLoadingText(`Đang đọc ${fileName}…`);
    try {
      const res = await openPdfFile(bytes, fileName, password);
      if (res.needsPassword) {
        setPendingPassword({ bytes, fileName, merge });
        setLoadingText(null);
        return;
      }
      setPendingPassword(null);
      setPasswordInput('');

      if (merge && project) {
        pushPagesSnapshot(project.pages);
        setProject({
          ...project,
          sources: [...project.sources, res.sourceInfo],
          pages: [...project.pages, ...res.pages],
        });
        notify(`Đã ghép thêm ${res.pages.length} trang từ ${fileName}.`, 'ok');
      } else {
        setProject({
          title: fileName,
          sources: [res.sourceInfo],
          pages: res.pages,
          assets: {},
        });
        setActivePageId(res.pages[0]?.id ?? null);
        if (res.pages[0]) {
          setZoom(computeFitWidthZoom(res.pages[0].widthPt));
        }
        setShowPagesDrawer(false);
        setShowInspectorDrawer(false);
        setSelectedBlockIds([]);
        setRegionSelection(null);
        setAutoEditBlockId(null);
        setHistoryPast([]);
        setHistoryFuture([]);
        const scanCount = res.pages.filter((p) => p.kind === 'scan').length;
        if (scanCount === res.pages.length) {
          notify(`Đã mở ${fileName} — nhận diện dạng ảnh scan (${res.pages.length} trang).`, 'warn');
        } else if (scanCount > 0) {
          notify(
            `Đã mở ${fileName} — có ${res.pages.length - scanCount} trang chữ và ${scanCount} trang scan.`,
            'info'
          );
        } else {
          notify(`Đã mở ${fileName} (${res.pages.length} trang chữ).`, 'ok');
        }
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Không thể mở file PDF này.', 'warn');
    } finally {
      setLoadingText(null);
    }
  };

  const handleOpenFile = async (e: React.ChangeEvent<HTMLInputElement>, merge = false) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    await loadPdfBytes(buf, file.name, merge);
  };

  const handleOpenSample = async () => {
    setLoadingText('Đang tạo tài liệu mẫu tiếng Việt…');
    try {
      const bytes = await createSampleVietnamesePdf();
      await loadPdfBytes(bytes, 'Mau-thu-PDF-Offline-Editor.pdf', false);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Không tạo được file mẫu.', 'warn');
      setLoadingText(null);
    }
  };

  const handleInsertImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePage || !project) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const assetId = makeId('img');
        const mimeType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const maxW = Math.min(240, activePage.widthPt * 0.5);
        const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
        const w = Math.min(maxW, img.naturalWidth);
        const h = w * ratio;
        const blockId = makeId('blk');
        const newBlock: Block = {
          id: blockId,
          type: 'image',
          origin: 'user',
          rect: {
            x: (activePage.widthPt - w) / 2,
            y: Math.max(40, (activePage.heightPt - h) / 3),
            width: w,
            height: h,
          },
          zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
          locked: false,
          hidden: false,
          needsRedaction: false,
          modified: true,
          assetId,
          opacity: 1,
        };
        pushPagesSnapshot(project.pages);
        setProject((prev) =>
          prev
            ? {
                ...prev,
                assets: {
                  ...prev.assets,
                  [assetId]: {
                    id: assetId,
                    mimeType,
                    dataUrl,
                    width: img.naturalWidth,
                    height: img.naturalHeight,
                    name: file.name,
                  },
                },
                pages: prev.pages.map((p) =>
                  p.id === activePage.id ? { ...p, blocks: [...p.blocks, newBlock] } : p
                ),
              }
            : prev
        );
        setSelectedBlockIds([blockId]);
        setActiveTool('select');
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleInsertSignature = (sig: SignatureItem) => {
    if (!activePage || !project) return;
    const assetId = makeId('sig_asset');
    const w = Math.min(160, activePage.widthPt * 0.35);
    const h = w * (sig.height / Math.max(1, sig.width));
    const blockId = makeId('blk');
    const newBlock: Block = {
      id: blockId,
      type: 'image',
      origin: 'user',
      rect: {
        x: activePage.widthPt - w - 64,
        y: activePage.heightPt - h - 120,
        width: w,
        height: h,
      },
      zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
      locked: false,
      hidden: false,
      needsRedaction: false,
      modified: true,
      assetId,
      opacity: 1,
    };
    pushPagesSnapshot(project.pages);
    setProject((prev) =>
      prev
        ? {
            ...prev,
            assets: {
              ...prev.assets,
              [assetId]: {
                id: assetId,
                mimeType: 'image/png',
                dataUrl: sig.dataUrl,
                width: sig.width,
                height: sig.height,
                name: sig.name,
              },
            },
            pages: prev.pages.map((p) =>
              p.id === activePage.id ? { ...p, blocks: [...p.blocks, newBlock] } : p
            ),
          }
        : prev
    );
    setSelectedBlockIds([blockId]);
    setActiveTool('select');
    notify('Đã chèn chữ ký vào trang.', 'ok');
  };

  const handleCutImagePatch = async (rect: Rect) => {
    if (!activePage || !project) return;
    setLoadingText('Đang cắt vùng ảnh độ phân giải cao…');
    try {
      const { asset, holeColor } = await cutPatchFromPage(
        activePage.sourceId,
        activePage.sourcePageIndex,
        rect,
        3
      );
      const blockId = makeId('blk');
      const redactId = makeId('red');
      const newBlock: Block = {
        id: blockId,
        type: 'image-patch',
        origin: 'user',
        rect: { ...rect },
        originalRect: { ...rect },
        zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
        locked: false,
        hidden: false,
        needsRedaction: false,
        modified: true,
        assetId: asset.id,
        fillHoleColor: holeColor,
        opacity: 1,
      };
      pushPagesSnapshot(project.pages);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              assets: { ...prev.assets, [asset.id]: asset },
              pages: prev.pages.map((p) =>
                p.id === activePage.id
                  ? {
                      ...p,
                      blocks: [...p.blocks, newBlock],
                      redactions: [
                        ...p.redactions,
                        {
                          id: redactId,
                          rect: { ...rect },
                          fillColor: holeColor,
                          sourceBlockId: blockId,
                          enabled: true,
                          label: 'Vùng đã cắt thành hình',
                        },
                      ],
                    }
                  : p
              ),
            }
          : prev
      );
      setSelectedBlockIds([blockId]);
      setActiveTool('select');
      notify('Đã cắt thành mảnh ảnh — kéo đến vị trí mới tùy ý.', 'ok');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Lỗi cắt vùng ảnh.', 'warn');
    } finally {
      setLoadingText(null);
    }
  };

  const extractingAssetsRef = useRef<Set<string>>(new Set());

  const handleEnsureImageAsset = useCallback(
    async (blockId: string) => {
      if (!activePage || !project) return;
      if (extractingAssetsRef.current.has(blockId)) return;
      const blk = activePage.blocks.find((b) => b.id === blockId);
      if (!blk || blk.type !== 'image-patch' || blk.origin !== 'extracted' || blk.assetId) return;

      extractingAssetsRef.current.add(blockId);
      try {
        const { asset, holeColor } = await cutPatchFromPage(
          activePage.sourceId,
          activePage.sourcePageIndex,
          blk.originalRect ?? blk.rect,
          3
        );
        setProject((prev) =>
          prev
            ? {
                ...prev,
                assets: { ...prev.assets, [asset.id]: asset },
                pages: prev.pages.map((p) =>
                  p.id === activePage.id
                    ? {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === blockId
                            ? { ...b, assetId: asset.id, fillHoleColor: holeColor }
                            : b
                        ),
                      }
                    : p
                ),
              }
            : prev
        );
      } catch {
        // leave empty safely; user can also retry or delete
      } finally {
        extractingAssetsRef.current.delete(blockId);
      }
    },
    [activePage, project]
  );

  // Upgrade a synchronously-captured preview patch to crisp 3x DPR in the background
  const upgradePatchToHighRes = useCallback(
    async (pageId: string, sourceId: string, sourcePageIndex: number, rect: Rect, assetId: string) => {
      try {
        const { asset } = await cutPatchFromPage(sourceId, sourcePageIndex, rect, 3);
        setProject((prev) =>
          prev
            ? {
                ...prev,
                assets: {
                  ...prev.assets,
                  [assetId]: { ...asset, id: assetId },
                },
              }
            : prev
        );
      } catch {
        // Keep synchronous tile preview cleanly if high-res upgrade fails
        void pageId;
      }
    },
    []
  );

  const handleCutRegion = useCallback(
    (pageId: string, region: RegionSelection) => {
      commitPageChange((pages) =>
        pages.map((p) =>
          p.id === pageId
            ? {
                ...p,
                redactions: [
                  ...p.redactions,
                  {
                    id: makeId('red'),
                    rect: { ...region.rect },
                    fillColor: region.fillColor,
                    enabled: true,
                    label: 'Vùng đã cắt',
                  },
                ],
              }
            : p
        )
      );
      setRegionSelection(null);
      notify('Đã cắt vùng chọn (Ctrl+Z để hoàn tác · Xuất sạch để xóa vĩnh viễn).', 'ok');
    },
    [commitPageChange, notify]
  );

  const handleCommitMoveRegion = useCallback(
    (
      pageId: string,
      origRect: Rect,
      finalRect: Rect,
      previewAsset: AssetEntry,
      holeColor: string
    ) => {
      if (!project) return;
      const targetPage = project.pages.find((p) => p.id === pageId);
      if (!targetPage) return;

      const blockId = makeId('blk');
      const redactId = makeId('red');
      const assetId = makeId('patch');
      const newBlock: Block = {
        id: blockId,
        type: 'image-patch',
        origin: 'user',
        rect: { ...finalRect },
        originalRect: { ...origRect },
        zIndex: Math.max(1, ...targetPage.blocks.map((b) => b.zIndex)) + 1,
        locked: false,
        hidden: false,
        needsRedaction: false,
        modified: true,
        assetId,
        fillHoleColor: holeColor,
        opacity: 1,
      };
      pushPagesSnapshot(project.pages);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              assets: {
                ...prev.assets,
                [assetId]: { ...previewAsset, id: assetId },
              },
              pages: prev.pages.map((p) =>
                p.id === pageId
                  ? {
                      ...p,
                      blocks: [...p.blocks, newBlock],
                      redactions: [
                        ...p.redactions,
                        {
                          id: redactId,
                          rect: { ...origRect },
                          fillColor: holeColor,
                          sourceBlockId: blockId,
                          enabled: true,
                          label: 'Vùng đã dời',
                        },
                      ],
                    }
                  : p
              ),
            }
          : prev
      );
      setRegionSelection(null);
      setSelectedBlockIds([blockId]);
      setActiveTool('select');
      notify('Đã dời vùng chọn — có thể kéo tiếp, đổi cỡ hoặc nhấn Delete để xóa.', 'ok');
      void upgradePatchToHighRes(
        pageId,
        targetPage.sourceId,
        targetPage.sourcePageIndex,
        origRect,
        assetId
      );
    },
    [project, pushPagesSnapshot, upgradePatchToHighRes, notify]
  );

  const handleCopyRegion = useCallback(
    (pageId: string, region: RegionSelection, previewAsset: AssetEntry) => {
      if (!project) return;
      const targetPage = project.pages.find((p) => p.id === pageId);
      if (!targetPage) return;

      const blockId = makeId('blk');
      const assetId = makeId('patch');
      const newBlock: Block = {
        id: blockId,
        type: 'image-patch',
        origin: 'user',
        rect: {
          x: Math.min(targetPage.widthPt - region.rect.width, region.rect.x + 12),
          y: Math.min(targetPage.heightPt - region.rect.height, region.rect.y + 12),
          width: region.rect.width,
          height: region.rect.height,
        },
        zIndex: Math.max(1, ...targetPage.blocks.map((b) => b.zIndex)) + 1,
        locked: false,
        hidden: false,
        needsRedaction: false,
        modified: true,
        assetId,
        fillHoleColor: region.fillColor,
        opacity: 1,
      };
      pushPagesSnapshot(project.pages);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              assets: {
                ...prev.assets,
                [assetId]: { ...previewAsset, id: assetId },
              },
              pages: prev.pages.map((p) =>
                p.id === pageId ? { ...p, blocks: [...p.blocks, newBlock] } : p
              ),
            }
          : prev
      );
      setRegionSelection(null);
      setSelectedBlockIds([blockId]);
      notify('Đã sao chép vùng thành mảnh ảnh mới.', 'ok');
      void upgradePatchToHighRes(
        pageId,
        targetPage.sourceId,
        targetPage.sourcePageIndex,
        region.rect,
        assetId
      );
    },
    [project, pushPagesSnapshot, upgradePatchToHighRes, notify]
  );

  const handleReplaceRegionWithText = useCallback(
    (pageId: string, region: RegionSelection) => {
      if (!project) return;
      const targetPage = project.pages.find((p) => p.id === pageId);
      if (!targetPage) return;

      const id = makeId('blk');
      const estSize = Math.max(9, Math.min(18, Math.round(Math.min(region.rect.height * 0.65, 13))));
      const newBlock: Block = {
        id,
        type: 'text',
        origin: 'user',
        rect: { ...region.rect },
        zIndex: Math.max(1, ...targetPage.blocks.map((b) => b.zIndex)) + 1,
        locked: false,
        hidden: false,
        needsRedaction: false,
        modified: true,
        text: 'Nhập nội dung mới',
        fontFamily: 'noto-sans',
        fontSize: estSize,
        bold: false,
        italic: false,
        textColor: '#111827',
        textAlign: 'left',
        lineHeight: 1.25,
        backgroundMode: 'transparent',
        backgroundColor: region.fillColor,
        overflowPolicy: 'grow-push',
      };
      commitPageChange((pages) =>
        pages.map((p) =>
          p.id === pageId
            ? {
                ...p,
                blocks: [...p.blocks, newBlock],
                redactions: [
                  ...p.redactions,
                  {
                    id: makeId('red'),
                    rect: { ...region.rect },
                    fillColor: region.fillColor,
                    enabled: true,
                    label: 'Vùng sửa đè chữ',
                  },
                ],
              }
            : p
        )
      );
      setRegionSelection(null);
      setSelectedBlockIds([id]);
      setAutoEditBlockId(id);
      setActiveTool('select');
    },
    [project, commitPageChange]
  );

  const handleConvertBlockToPatch = async (blockId: string) => {
    if (!activePage || !project) return;
    const blk = activePage.blocks.find((b) => b.id === blockId);
    if (!blk) return;
    const rect = blk.originalRect ?? blk.rect;
    setLoadingText('Đang chuyển khối thành ảnh…');
    try {
      const { asset, holeColor } = await cutPatchFromPage(
        activePage.sourceId,
        activePage.sourcePageIndex,
        rect,
        3
      );
      const patchId = makeId('blk');
      const newBlock: Block = {
        id: patchId,
        type: 'image-patch',
        origin: 'user',
        rect: { ...rect },
        originalRect: { ...rect },
        zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
        locked: false,
        hidden: false,
        needsRedaction: false,
        modified: true,
        assetId: asset.id,
        fillHoleColor: holeColor,
        opacity: 1,
      };
      pushPagesSnapshot(project.pages);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              assets: { ...prev.assets, [asset.id]: asset },
              pages: prev.pages.map((p) =>
                p.id === activePage.id
                  ? {
                      ...p,
                      blocks: [
                        ...p.blocks.map((b) =>
                          b.id === blockId
                            ? { ...b, hidden: true, needsRedaction: true, modified: true }
                            : b
                        ),
                        newBlock,
                      ],
                      redactions: [
                        ...p.redactions,
                        {
                          id: makeId('red'),
                          rect: { ...rect },
                          fillColor: holeColor,
                          sourceBlockId: patchId,
                          enabled: true,
                          label: 'Khối chuyển thành ảnh',
                        },
                      ],
                    }
                  : p
              ),
            }
          : prev
      );
      setSelectedBlockIds([patchId]);
      setActiveTool('select');
      notify('Đã chuyển khối thành mảnh ảnh — kéo dời tự do.', 'ok');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Lỗi chuyển khối thành ảnh.', 'warn');
    } finally {
      setLoadingText(null);
    }
  };

  const handleCreateTextBlock = (rect: Rect, bgColor: string) => {
    if (!activePage) return;
    const id = makeId('blk');
    const newBlock: Block = {
      id,
      type: 'text',
      origin: 'user',
      rect,
      zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
      locked: false,
      hidden: false,
      needsRedaction: false,
      modified: true,
      text: 'Nhập nội dung mới',
      fontFamily: 'noto-sans',
      fontSize: 12,
      bold: false,
      italic: false,
      textColor: '#111827',
      textAlign: 'left',
      lineHeight: 1.25,
      backgroundMode: 'transparent',
      backgroundColor: bgColor,
      overflowPolicy: 'grow-push',
    };
    commitPageChange((pages) =>
      pages.map((p) => (p.id === activePage.id ? { ...p, blocks: [...p.blocks, newBlock] } : p))
    );
    setSelectedBlockIds([id]);
    setAutoEditBlockId(id);
    setActiveTool('select');
  };

  const handleCreateRectBlock = (rect: Rect) => {
    if (!activePage) return;
    const id = makeId('blk');
    const newBlock: Block = {
      id,
      type: 'rect',
      origin: 'user',
      rect,
      zIndex: Math.max(1, ...activePage.blocks.map((b) => b.zIndex)) + 1,
      locked: false,
      hidden: false,
      needsRedaction: false,
      modified: true,
      backgroundMode: 'solid',
      backgroundColor: '#ffffff',
      strokeColor: '#334155',
      strokeWidth: 1,
      opacity: 1,
    };
    commitPageChange((pages) =>
      pages.map((p) => (p.id === activePage.id ? { ...p, blocks: [...p.blocks, newBlock] } : p))
    );
    setSelectedBlockIds([id]);
    setActiveTool('select');
  };

  const handleUpdateBlock = (blockId: string, patch: Partial<Block>, pushHistory = true) => {
    if (!activePage) return;
    commitPageChange(
      (pages) =>
        pages.map((p) =>
          p.id === activePage.id
            ? {
                ...p,
                blocks: p.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
              }
            : p
        ),
      pushHistory
    );
  };

  const handleMergeSelected = () => {
    if (!activePage || selectedBlocks.length < 2) return;
    const sorted = [...selectedBlocks].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    const mergedRect = unionRects(sorted.map((b) => b.rect));
    const first = sorted[0];
    const id = makeId('blk');
    const merged: Block = {
      ...first,
      id,
      origin: 'user',
      rect: mergedRect,
      originalRect: undefined,
      text: sorted.map((b) => b.text ?? '').join('\n'),
      modified: true,
      needsRedaction: false,
      locked: false,
    };
    const selSet = new Set(selectedBlockIds);
    commitPageChange((pages) =>
      pages.map((p) => {
        if (p.id !== activePage.id) return p;
        const remaining = p.blocks
          .map((b) => {
            if (!selSet.has(b.id)) return b;
            if (b.origin === 'extracted') {
              return { ...b, hidden: true, needsRedaction: true, modified: true };
            }
            return null;
          })
          .filter((x): x is Block => x !== null);
        return { ...p, blocks: [...remaining, merged] };
      })
    );
    setSelectedBlockIds([id]);
    notify('Đã gộp các khối đã chọn thành 1 khối.', 'ok');
  };

  const handleSplitBlock = (blockId: string) => {
    if (!activePage) return;
    const blk = activePage.blocks.find((b) => b.id === blockId);
    if (!blk || blk.type !== 'text') return;
    const lines = (blk.text ?? '').split('\n').filter((l) => l.length > 0);
    if (lines.length < 2) return;

    const lineH = blk.rect.height / lines.length;
    const created: Block[] = lines.map((line, i) => ({
      ...blk,
      id: makeId('blk'),
      origin: 'user',
      originalRect: undefined,
      rect: {
        x: blk.rect.x,
        y: blk.rect.y + i * lineH,
        width: blk.rect.width,
        height: Math.max(10, lineH - 1),
      },
      text: line,
      modified: true,
      needsRedaction: false,
    }));

    commitPageChange((pages) =>
      pages.map((p) => {
        if (p.id !== activePage.id) return p;
        const rest =
          blk.origin === 'extracted'
            ? p.blocks.map((b) =>
                b.id === blk.id ? { ...b, hidden: true, needsRedaction: true, modified: true } : b
              )
            : p.blocks.filter((b) => b.id !== blk.id);
        return { ...p, blocks: [...rest, ...created] };
      })
    );
    setSelectedBlockIds([created[0].id]);
    notify(`Đã tách thành ${created.length} khối dòng.`, 'ok');
  };

  const handleExport = async (options: ExportOptions) => {
    if (!project) return;
    const bytes = await exportProjectToPdf(project, options);
    const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = options.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify(
      options.mode === 'clean'
        ? `Đã xuất file sạch (đã xóa cũ hoàn toàn): ${options.fileName}`
        : `Đã xuất file PDF: ${options.fileName}`,
      'ok'
    );
  };

  const handleSaveDraftJson = () => {
    if (!project) return;
    const payload = JSON.stringify(
      {
        version: 1,
        title: project.title,
        pages: project.pages.map((p) => ({
          id: p.id,
          sourcePageIndex: p.sourcePageIndex,
          addedRotation: p.addedRotation,
          headerLockY: p.headerLockY,
          footerLockY: p.footerLockY,
          blocks: p.blocks,
          redactions: p.redactions,
        })),
        assets: project.assets,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = project.title.replace(/\.pdf$/i, '') + '.pdfeditor.json';
    a.click();
    URL.revokeObjectURL(url);
    notify('Đã lưu file dự án nháp (.pdfeditor.json).', 'ok');
  };

  const handleDropPdf = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.name.toLowerCase().endsWith('.pdf')) {
      notify('Vui lòng thả đúng file .pdf.', 'warn');
      return;
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    await loadPdfBytes(buf, file.name, false);
  };

  return (
    <div
      className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#eef0f3] text-slate-900"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={handleDropPdf}
    >
      {/* Hidden file inputs */}
      <input
        ref={openFileRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => handleOpenFile(e, false)}
        className="hidden"
      />
      <input
        ref={mergeFileRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => handleOpenFile(e, true)}
        className="hidden"
      />
      <input
        ref={imageFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleInsertImageFile}
        className="hidden"
      />

      {/* Top Navigation & Tool Header */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 bg-white px-2.5 sm:px-4 min-w-0 overflow-hidden">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span className="flex items-center gap-1.5 sm:gap-2 text-[12.5px] sm:text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap min-w-0 truncate">
            <img
              src="./icon.svg"
              alt="PDF Offline Editor"
              className="h-6 w-6 shrink-0 rounded-[5px]"
              referrerPolicy="no-referrer"
            />
            <span className="truncate">PDF Offline Editor</span>
          </span>
          {project && (
            <>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <span className="hidden sm:inline max-w-[200px] truncate text-xs text-slate-600" title={project.title}>
                {project.title}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openFileRef.current?.click()}
            className="flex items-center gap-1 sm:gap-1.5 rounded-md border border-slate-200 bg-white px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Mở PDF</span>
            <span className="sm:hidden">Mở</span>
          </button>

          {project && (
            <>
              <button
                type="button"
                onClick={handleSaveDraftJson}
                className="hidden md:flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                title="Lưu trạng thái chỉnh sửa ra file dự án JSON"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Lưu nháp</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExportModal(true)}
                className="flex items-center gap-1 sm:gap-1.5 rounded-md bg-blue-700 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Xuất PDF</span>
                <span className="sm:hidden">Xuất</span>
              </button>
            </>
          )}

          <PWAInstallButton />
        </div>
      </header>

      {/* Secondary editor toolbar when a PDF is loaded */}
      {project && activePage && (
        <div className="no-scrollbar flex h-11 w-full max-w-full shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowPagesDrawer((v) => !v);
                setShowPagePropsPopover(false);
              }}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                showPagesDrawer
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Hiện / ẩn danh sách trang"
            >
              <PanelLeft className="h-3.5 w-3.5" />
              <span>Trang</span>
            </button>
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
            >
              <Redo2 className="h-4 w-4" />
            </button>

            <span className="mx-1.5 h-5 w-px bg-slate-200" aria-hidden="true" />

            <div className="flex items-center gap-0.5 rounded-md bg-slate-100 p-0.5">
              {TOOL_BUTTONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMatchStyleSourceMode(false);
                    setActiveTool(t.id);
                  }}
                  title={t.title}
                  className={`${
                    t.touchOnly ? 'flex sm:hidden' : 'flex'
                  } items-center gap-1 rounded px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    activeTool === t.id
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <t.icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setShowSignModal(true)}
              className="flex items-center gap-1 rounded px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PenTool className="h-3.5 w-3.5" />
              <span>Chữ ký</span>
            </button>
            <button
              type="button"
              onClick={() => imageFileRef.current?.click()}
              className="flex items-center gap-1 rounded px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>Chèn ảnh</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onPointerDown={() => setShowOriginalOnly(true)}
              onPointerUp={() => setShowOriginalOnly(false)}
              onPointerLeave={() => setShowOriginalOnly(false)}
              className={`flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                showOriginalOnly
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Giữ nút này hoặc giữ phím Space để xem bản gốc Trước / Sau"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{showOriginalOnly ? 'Bản gốc' : 'Xem gốc'}</span>
            </button>

            <button
              type="button"
              data-page-props-toggle="true"
              onClick={() => {
                setShowPagePropsPopover((v) => !v);
                setShowInspectorDrawer(false);
              }}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                showPagePropsPopover
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Thuộc tính trang: chế độ đẩy, khung viền, vùng xóa, khóa đầu/chân trang"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Thuộc tính trang</span>
              <span className="sm:hidden">Trang ▾</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowInspectorDrawer((v) => !v);
                setShowPagePropsPopover(false);
              }}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                showInspectorDrawer || selectedBlockIds.length > 0
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
              title="Mở bảng chỉnh khối đang chọn"
            >
              <PanelRight className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Chỉnh khối</span>
              <span className="sm:hidden">Chỉnh</span>
            </button>
          </div>
        </div>
      )}

      {/* Compact top popover for page-level properties */}
      {project && activePage && showPagePropsPopover && (
        <PagePropsPopover
          page={activePage}
          pageNumber={activePageIndex + 1}
          totalPages={project.pages.length}
          warnings={warnings}
          moveMode={moveMode}
          showOutlines={showOutlines}
          showRedactionPreview={showRedactionPreview}
          onChangeMoveMode={setMoveMode}
          onToggleOutlines={() => setShowOutlines((v) => !v)}
          onToggleRedactionPreview={() => setShowRedactionPreview((v) => !v)}
          onUpdateLocks={(headerY, footerY) => {
            commitPageChange((pages) =>
              pages.map((p) =>
                p.id === activePage.id
                  ? { ...p, headerLockY: headerY, footerLockY: footerY }
                  : p
              )
            );
          }}
          onClearPageRedactions={() => {
            commitPageChange((pages) =>
              pages.map((p) => (p.id === activePage.id ? { ...p, redactions: [] } : p))
            );
          }}
          onSelectWarningBlock={(blockId) => {
            setSelectedBlockIds([blockId]);
            setShowInspectorDrawer(true);
          }}
          onClose={() => setShowPagePropsPopover(false)}
        />
      )}

      {/* Main Content Area */}
      {!project ? (
        <main className="thin-scroll flex flex-1 min-h-0 overflow-y-auto items-start sm:items-center justify-center p-4 sm:p-6">
          <div className="my-auto w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-6 sm:p-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-slate-900 text-white">
              <FileText className="h-6 w-6" />
            </div>
            <h1
              className="mt-5 text-2xl font-bold tracking-tight text-slate-900"
              style={{ textWrap: 'balance' }}
            >
              Đọc và chỉnh sửa PDF theo khối ngay trên trình duyệt
            </h1>
            <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-slate-600">
              Hoạt động hoàn toàn offline trên máy bạn bằng MuPDF.js — không tải tài liệu lên máy
              chủ. Hỗ trợ sửa chữ tiếng Việt, kéo thả đẩy cột/trang, cắt vùng thành hình dán đè,
              chữ ký và xóa cũ hoàn toàn.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => openFileRef.current?.click()}
                className="flex items-center gap-2 rounded-md bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>Chọn file PDF từ máy</span>
              </button>
              <button
                type="button"
                onClick={handleOpenSample}
                className="flex items-center gap-2 rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FileText className="h-4 w-4" />
                <span>Mở file PDF mẫu tiếng Việt</span>
              </button>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-slate-100 pt-6 text-left sm:grid-cols-3">
              <div>
                <h2 className="text-xs font-semibold text-slate-900">Xóa cũ hoàn toàn</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Xóa vĩnh viễn chữ cũ khỏi cấu trúc PDF và dọn sạch metadata ẩn khi xuất sạch.
                </p>
              </div>
              <div>
                <h2 className="text-xs font-semibold text-slate-900">Sửa ảnh scan trực tiếp</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Khoanh vùng để chọn luôn — kéo để dời, nhấn Delete để cắt, hoặc đè chữ tiếng Việt ngay lập tức.
                </p>
              </div>
              <div>
                <h2 className="text-xs font-semibold text-slate-900">100% offline, không watermark</h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Sẵn sàng chạy từ GitHub Pages sau lần mở đầu. Lưu chữ ký cục bộ qua IndexedDB.
                </p>
              </div>
            </div>

            <p className="mt-6 text-[11px] text-slate-400">
              Kéo thả trực tiếp file PDF vào cửa sổ này để bắt đầu · Sử dụng MuPDF.js (AGPL-3.0)
            </p>
          </div>
        </main>
      ) : (
        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          {/* Backdrop for slide-over drawers */}
          {(showPagesDrawer || showInspectorDrawer) && (
            <div
              onClick={() => {
                setShowPagesDrawer(false);
                setShowInspectorDrawer(false);
              }}
              className="fixed inset-0 z-30 bg-slate-900/20 lg:bg-transparent lg:pointer-events-none"
            />
          )}

          <div
            className={`${
              showPagesDrawer ? 'translate-x-0 shadow-xl' : '-translate-x-full'
            } fixed inset-y-0 left-0 z-40 transition-transform duration-200`}
          >
          <PageSidebar
            pages={project.pages}
            activePageId={activePage?.id ?? null}
            onSelectPage={(id) => {
              scrollToPage(id);
              setSelectedBlockIds([]);
              setShowPagesDrawer(false);
            }}
            onReorderPages={(fromIdx, toIdx) => {
              commitPageChange((pages) => {
                const next = [...pages];
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
                return next;
              });
            }}
            onRotatePage={(pageId, deltaDeg) => {
              commitPageChange((pages) =>
                pages.map((p) =>
                  p.id === pageId
                    ? { ...p, addedRotation: normalizeRotation(p.addedRotation + deltaDeg) }
                    : p
                )
              );
            }}
            onDuplicatePage={(pageId) => {
              commitPageChange((pages) => {
                const idx = pages.findIndex((p) => p.id === pageId);
                if (idx === -1) return pages;
                const copy: PageModel = {
                  ...structuredClone(pages[idx]),
                  id: makeId('pg'),
                };
                const next = [...pages];
                next.splice(idx + 1, 0, copy);
                return next;
              });
            }}
            onDeletePage={(pageId) => {
              if (project.pages.length <= 1) return;
              commitPageChange((pages) => {
                const next = pages.filter((p) => p.id !== pageId);
                if (activePageId === pageId) {
                  setActivePageId(next[0]?.id ?? null);
                  setSelectedBlockIds([]);
                }
                return next;
              });
            }}
            onMergePdf={() => mergeFileRef.current?.click()}
            onCloseMobile={() => setShowPagesDrawer(false)}
          />
          </div>

          <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden bg-[#eef0f3]">
          <main ref={canvasScrollRef} className="thin-scroll relative flex-1 min-h-0 overflow-auto">
            <div className="min-h-full w-fit min-w-full space-y-5 sm:space-y-6 px-3 sm:px-6 pt-3 sm:pt-6 pb-20">
              {project.pages.map((pg, idx) => {
                const isActive = pg.id === activePage?.id;
                const isNear = Math.abs(idx - activePageIndex) <= 1;
                return (
                  <div
                    key={pg.id}
                    ref={(node) => {
                      if (node) pageSlotRefs.current.set(pg.id, node);
                      else pageSlotRefs.current.delete(pg.id);
                    }}
                    className="scroll-mt-4"
                  >
                    <PageCanvas
                      page={pg}
                      assets={project.assets}
                      zoom={zoom}
                      activeTool={activeTool}
                      moveMode={moveMode}
                      selectedBlockIds={isActive ? selectedBlockIds : []}
                      showOutlines={showOutlines}
                      showOriginalOnly={showOriginalOnly}
                      showRedactionPreview={showRedactionPreview}
                      matchStyleSourceMode={matchStyleSourceMode}
                      isNearViewport={isNear}
                      isActivePage={isActive}
                      onActivatePage={() => {
                        if (activePageId !== pg.id) {
                          setActivePageId(pg.id);
                          setSelectedBlockIds([]);
                        }
                      }}
                      onSelectBlocks={(ids) => {
                        if (activePageId !== pg.id) setActivePageId(pg.id);
                        setSelectedBlockIds(ids);
                      }}
                      onApplyStyleFromBlock={(src) => {
                        if (selectedBlockIds.length > 0) {
                          const selSet = new Set(selectedBlockIds);
                          commitPageChange((pages) =>
                            pages.map((p) =>
                              p.id === pg.id
                                ? {
                                    ...p,
                                    blocks: p.blocks.map((b) =>
                                      selSet.has(b.id) && b.type === 'text'
                                        ? {
                                            ...b,
                                            fontFamily: src.fontFamily,
                                            fontSize: src.fontSize,
                                            bold: src.bold,
                                            italic: src.italic,
                                            textColor: src.textColor,
                                            modified: true,
                                          }
                                        : b
                                    ),
                                  }
                                : p
                            )
                          );
                          notify('Đã chép kiểu chữ từ khối mẫu.', 'ok');
                        }
                        setMatchStyleSourceMode(false);
                      }}
                      onUpdateBlocks={(nextBlocks, commitHistory, warnMsg) => {
                        commitPageChange(
                          (pages) =>
                            pages.map((p) =>
                              p.id === pg.id ? { ...p, blocks: nextBlocks } : p
                            ),
                          !!commitHistory
                        );
                        if (warnMsg) notify(warnMsg, 'warn');
                      }}
                      onCreateTextBlock={(rect, bgColor) => {
                        if (activePageId !== pg.id) setActivePageId(pg.id);
                        handleCreateTextBlock(rect, bgColor);
                      }}
                      onCreateRectBlock={(rect) => {
                        if (activePageId !== pg.id) setActivePageId(pg.id);
                        handleCreateRectBlock(rect);
                      }}
                      onCutImagePatch={(rect) => {
                        if (activePageId !== pg.id) setActivePageId(pg.id);
                        if (rect.width <= 0) {
                          setActiveTool('select');
                          return;
                        }
                        handleCutImagePatch(rect);
                      }}
                      regionSelection={
                        regionSelection && regionSelection.pageId === pg.id
                          ? regionSelection.region
                          : null
                      }
                      onChangeRegionSelection={(reg) => {
                        if (!reg) {
                          setRegionSelection((prev) => (prev?.pageId === pg.id ? null : prev));
                        } else {
                          if (activePageId !== pg.id) setActivePageId(pg.id);
                          setRegionSelection({ pageId: pg.id, region: reg });
                        }
                      }}
                      onCommitMoveRegion={(origRect, finalRect, previewAsset, holeColor) =>
                        handleCommitMoveRegion(pg.id, origRect, finalRect, previewAsset, holeColor)
                      }
                      onCutRegion={(reg) => handleCutRegion(pg.id, reg)}
                      onCopyRegion={(reg, previewAsset) => handleCopyRegion(pg.id, reg, previewAsset)}
                      onReplaceRegionWithText={(reg) => handleReplaceRegionWithText(pg.id, reg)}
                      autoEditBlockId={isActive ? autoEditBlockId : null}
                      onClearAutoEdit={() => setAutoEditBlockId(null)}
                      onAddRedactionZone={(rect, fillColor) => {
                        commitPageChange((pages) =>
                          pages.map((p) =>
                            p.id === pg.id
                              ? {
                                  ...p,
                                  redactions: [
                                    ...p.redactions,
                                    {
                                      id: makeId('red'),
                                      rect,
                                      fillColor,
                                      enabled: true,
                                      label: 'Vùng xóa do người dùng vẽ',
                                    },
                                  ],
                                }
                              : p
                          )
                        );
                        notify('Đã xóa vùng chọn (Ctrl+Z để hoàn tác · bật Xem trước vùng xóa trong Thuộc tính trang).', 'ok');
                      }}
                      onToggleRedactionZone={(id) => {
                        commitPageChange((pages) =>
                          pages.map((p) =>
                            p.id === pg.id
                              ? {
                                  ...p,
                                  redactions: p.redactions.map((r) =>
                                    r.id === id ? { ...r, enabled: !r.enabled } : r
                                  ),
                                }
                              : p
                          )
                        );
                      }}
                      onDeleteRedactionZone={(id) => {
                        commitPageChange((pages) =>
                          pages.map((p) =>
                            p.id === pg.id
                              ? { ...p, redactions: p.redactions.filter((r) => r.id !== id) }
                              : p
                          )
                        );
                      }}
                      onPickColor={(hex) => {
                        if (selectedBlockIds.length > 0) {
                          const selSet = new Set(selectedBlockIds);
                          commitPageChange((pages) =>
                            pages.map((p) =>
                              p.id === pg.id
                                ? {
                                    ...p,
                                    blocks: p.blocks.map((b) =>
                                      selSet.has(b.id)
                                        ? {
                                            ...b,
                                            backgroundMode: 'solid',
                                            backgroundColor: hex,
                                            fillHoleColor: hex,
                                            modified: true,
                                          }
                                        : b
                                    ),
                                  }
                                : p
                            )
                          );
                          notify(`Đã hút màu nền ${hex.toUpperCase()} áp dụng cho khối.`, 'ok');
                        } else {
                          notify(`Màu đã hút: ${hex.toUpperCase()} (hãy chọn 1 khối trước để áp dụng).`, 'info');
                        }
                        setActiveTool('select');
                      }}
                      onUpdateLocks={(headerY, footerY) => {
                        commitPageChange(
                          (pages) =>
                            pages.map((p) =>
                              p.id === pg.id
                                ? { ...p, headerLockY: headerY, footerLockY: footerY }
                                : p
                            ),
                          false
                        );
                      }}
                      onEnsureImageAsset={handleEnsureImageAsset}
                    />
                  </div>
                );
              })}
            </div>
          </main>

          {/* Always-visible floating Page + Zoom Dock */}
          {activePage && (
            <div className="pointer-events-none fixed lg:absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
              <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-slate-200/90 bg-white/95 px-1.5 py-1 shadow-[0_4px_16px_rgba(15,23,42,0.12)] backdrop-blur-xs">
                {project.pages.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (activePageIndex > 0) scrollToPage(project.pages[activePageIndex - 1].id);
                      }}
                      disabled={activePageIndex <= 0}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      title="Trang trước (←)"
                      aria-label="Trang trước"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-1 font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                      {activePageIndex + 1}/{project.pages.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (activePageIndex < project.pages.length - 1) {
                          scrollToPage(project.pages[activePageIndex + 1].id);
                        }
                      }}
                      disabled={activePageIndex >= project.pages.length - 1}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      title="Trang sau (→)"
                      aria-label="Trang sau"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setZoom((z) => clampZoom(z - 0.15))}
                  disabled={zoom <= 0.25}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  title="Thu nhỏ trang (Ctrl + -)"
                  aria-label="Thu nhỏ trang"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <select
                  value={
                    ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01)
                      ? String(ZOOM_PRESETS.find((p) => Math.abs(p - zoom) < 0.01))
                      : 'custom'
                  }
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setZoom(parseFloat(e.target.value));
                  }}
                  className="h-7 rounded px-1.5 text-center font-mono text-xs font-medium text-slate-800 tabular-nums bg-transparent hover:bg-slate-100 focus:outline-none cursor-pointer"
                  aria-label="Mức phóng đại"
                  title="Chọn mức zoom trang"
                >
                  {!ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01) && (
                    <option value="custom">{Math.round(zoom * 100)}%</option>
                  )}
                  {ZOOM_PRESETS.map((p) => (
                    <option key={p} value={String(p)}>
                      {Math.round(p * 100)}%
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setZoom((z) => clampZoom(z + 0.15))}
                  disabled={zoom >= 3}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  title="Phóng to trang (Ctrl + +)"
                  aria-label="Phóng to trang"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <span className="mx-0.5 h-4 w-px bg-slate-200" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setZoom(computeFitWidthZoom(activePage.widthPt))}
                  className="h-7 rounded-full px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  title="Căn vừa chiều ngang màn hình (Ctrl + 0)"
                >
                  Vừa
                </button>
              </div>
            </div>
          )}
          </div>

          {activePage && (
            <div
              className={`${
                showInspectorDrawer ? 'translate-x-0' : 'translate-x-full'
              } fixed inset-y-0 right-0 z-40 transition-transform duration-200`}
            >
            <InspectorPanel
              page={activePage}
              selectedBlocks={selectedBlocks}
              matchStyleSourceMode={matchStyleSourceMode}
              onStartEyedropper={() => {
                setActiveTool('eyedropper');
                setShowInspectorDrawer(false);
                notify('Chạm lên vùng màu trên trang PDF để hút màu nền.', 'info');
              }}
              onToggleMatchStyle={() => setMatchStyleSourceMode((v) => !v)}
              onClose={() => setShowInspectorDrawer(false)}
              onUpdateBlock={handleUpdateBlock}
              onDeleteSelected={() => {
                if (!activePage || selectedBlockIds.length === 0) return;
                commitPageChange((pages) =>
                  pages.map((p) =>
                    p.id === activePage.id
                      ? {
                          ...p,
                          blocks: p.blocks
                            .map((b) => {
                              if (!selectedBlockIds.includes(b.id) || b.locked) return b;
                              if (b.origin === 'extracted') {
                                return { ...b, hidden: true, needsRedaction: true, modified: true };
                              }
                              return null;
                            })
                            .filter((x): x is Block => x !== null),
                        }
                      : p
                  )
                );
                setSelectedBlockIds([]);
              }}
              onDuplicateSelected={() => {
                if (!activePage || selectedBlocks.length === 0) return;
                const maxZ = Math.max(1, ...activePage.blocks.map((b) => b.zIndex));
                const clones: Block[] = selectedBlocks.map((b, i) => ({
                  ...structuredClone(b),
                  id: makeId('blk'),
                  origin: 'user',
                  originalRect: undefined,
                  rect: { ...b.rect, x: b.rect.x + 12, y: b.rect.y + 12 },
                  zIndex: maxZ + i + 1,
                  locked: false,
                  needsRedaction: false,
                  modified: true,
                }));
                commitPageChange((pages) =>
                  pages.map((p) =>
                    p.id === activePage.id ? { ...p, blocks: [...p.blocks, ...clones] } : p
                  )
                );
                setSelectedBlockIds(clones.map((c) => c.id));
              }}
              onMergeSelected={handleMergeSelected}
              onSplitBlock={handleSplitBlock}
              onConvertBlockToPatch={handleConvertBlockToPatch}
              onResetBlockRect={(id) => {
                if (!activePage) return;
                commitPageChange((pages) =>
                  pages.map((p) =>
                    p.id === activePage.id
                      ? {
                          ...p,
                          blocks: p.blocks.map((b) =>
                            b.id === id && b.originalRect
                              ? {
                                  ...b,
                                  rect: { ...b.originalRect },
                                  text: b.originalText ?? b.text,
                                  modified: false,
                                  needsRedaction: false,
                                }
                              : b
                          ),
                        }
                      : p
                  )
                );
              }}
              onChangeZOrder={(id, dir) => {
                if (!activePage) return;
                const zs = activePage.blocks.map((b) => b.zIndex);
                const nextZ = dir === 'front' ? Math.max(...zs, 1) + 1 : Math.min(...zs, 1) - 1;
                handleUpdateBlock(id, { zIndex: nextZ }, true);
              }}
            />
            </div>
          )}
        </div>
      )}

      {/* Drag-and-drop overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-900/20 backdrop-blur-[1px]">
          <div className="rounded-lg border-2 border-dashed border-blue-700 bg-white px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto h-7 w-7 text-blue-700" />
            <p className="mt-2 text-sm font-semibold text-slate-900">Thả file PDF vào đây để mở</p>
          </div>
        </div>
      )}

      {/* Loading overlay */}
      {loadingText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30">
          <div className="rounded-lg border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-800 shadow-lg">
            {loadingText}
          </div>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div
          className={`fixed bottom-16 right-3 sm:right-4 z-50 flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-medium shadow-md ${
            toast.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : toast.tone === 'warn'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-white text-slate-800'
          }`}
        >
          {toast.tone === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />}
          <span>{toast.text}</span>
        </div>
      )}

      <OfflineBanner />

      {/* Password modal for encrypted PDFs */}
      {pendingPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-sm font-semibold text-slate-900">File PDF có mật khẩu</h3>
            <p className="mt-1 text-xs text-slate-600">
              Nhập mật khẩu để mở <strong>{pendingPassword.fileName}</strong>:
            </p>
            <input
              type="password"
              autoFocus
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  loadPdfBytes(
                    pendingPassword.bytes,
                    pendingPassword.fileName,
                    pendingPassword.merge,
                    passwordInput
                  );
                }
              }}
              className="mt-3 w-full rounded-md border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingPassword(null);
                  setPasswordInput('');
                }}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() =>
                  loadPdfBytes(
                    pendingPassword.bytes,
                    pendingPassword.fileName,
                    pendingPassword.merge,
                    passwordInput
                  )
                }
                className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Mở khóa
              </button>
            </div>
          </div>
        </div>
      )}

      {showSignModal && (
        <SignatureModal
          onClose={() => setShowSignModal(false)}
          onInsertSignature={handleInsertSignature}
        />
      )}

      {showExportModal && project && (
        <ExportModal
          project={project}
          onClose={() => setShowExportModal(false)}
          onExport={handleExport}
        />
      )}
    </div>
  );
}
