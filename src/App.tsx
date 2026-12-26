import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Eraser,
  Eye,
  FileText,
  FolderOpen,
  ImagePlus,
  Loader2,
  Lock,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PenTool,
  Plus,
  Redo2,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AssetEntry,
  Block,
  DocumentProject,
  ExportOptions,
  MoveMode,
  PageModel,
  RecentDocumentMeta,
  Rect,
  RegionSelection,
  SavedDocumentRecord,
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
  checkPdfNeedsPassword,
  clearUnusedSources,
  createSampleVietnamesePdf,
  cutPatchFromPage,
  exportProjectToPdf,
  getSourceBytes,
  openPdfFile,
  registerSourceBytes,
  registerSourcePassword,
  verifyPdfPassword,
} from './lib/pdfEngine';
import {
  deleteDocumentFromIDB,
  getActiveDocumentId,
  loadDocumentFromIDB,
  loadRecentDocuments,
  saveDocumentToIDB,
  setActiveDocumentId,
} from './lib/storage';
import { PageSidebar } from './components/PageSidebar';
import { PageCanvas } from './components/PageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { SignatureModal } from './components/SignatureModal';
import { ExportModal } from './components/ExportModal';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';

interface PendingPassword {
  bytes: Uint8Array;
  fileName: string;
  merge: boolean;
  reopenRecord?: SavedDocumentRecord;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const SIDEBAR_PREF_KEY = 'pdf_offline_editor_sidebar_open';

const PRIMARY_TOOLS: Array<{
  id: ToolId;
  label: string;
  icon: React.ElementType;
  title: string;
}> = [
  {
    id: 'select',
    label: 'Chọn',
    icon: MousePointer2,
    title: 'Chọn khối hoặc khoanh vùng trên trang scan/ảnh (V)',
  },
  {
    id: 'cut-image',
    label: 'Vùng',
    icon: Scissors,
    title: 'Khoanh vùng trên ảnh/scan để dời, cắt, chép hoặc đè chữ (C)',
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
];

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  const diffDay = Math.round(diffHour / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return new Date(ts).toLocaleDateString('vi-VN');
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [project, setProject] = useState<DocumentProject | null>(null);
  const [historyPast, setHistoryPast] = useState<PageModel[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<PageModel[][]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [moveMode, setMoveMode] = useState<MoveMode>('only');
  const [zoom, setZoom] = useState(1.1);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [showOutlines, setShowOutlines] = useState(true);
  const [showOriginalOnly, setShowOriginalOnly] = useState(false);
  const [showRedactionPreview, setShowRedactionPreview] = useState(false);
  const [matchStyleSourceMode, setMatchStyleSourceMode] = useState(false);

  const [showSignModal, setShowSignModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  // Desktop left sidebar preference persisted in localStorage; mobile drawers start closed
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [mobilePagesOpen, setMobilePagesOpen] = useState(false);
  const [desktopInspectorOpen, setDesktopInspectorOpen] = useState(true);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  // New unified menus
  const [desktopInsertOpen, setDesktopInsertOpen] = useState(false);
  const [mobileInsertOpen, setMobileInsertOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loadingText, setLoadingText] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'warn' | 'ok' } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [pendingPassword, setPendingPassword] = useState<PendingPassword | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [dontSaveEncrypted, setDontSaveEncrypted] = useState(true);

  // Auto-save & recent documents state
  const [recentDocs, setRecentDocs] = useState<RecentDocumentMeta[]>([]);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const skipNextAutoSaveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const [regionSelection, setRegionSelection] = useState<{
    pageId: string;
    region: RegionSelection;
  } | null>(null);
  const [autoEditBlockId, setAutoEditBlockId] = useState<string | null>(null);
  const clipboardBlocksRef = useRef<Block[]>([]);

  const openFileRef = useRef<HTMLInputElement | null>(null);
  const mergeFileRef = useRef<HTMLInputElement | null>(null);
  const imageFileRef = useRef<HTMLInputElement | null>(null);
  const canvasScrollRef = useRef<HTMLElement | null>(null);
  const pageSlotRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const toastTimerRef = useRef<number | null>(null);
  const desktopInsertRef = useRef<HTMLDivElement | null>(null);

  const isDesktop = () => typeof window !== 'undefined' && window.innerWidth >= 1024;

  const computeFitWidthZoom = useCallback(
    (pageWidthPt: number) => {
      const winW = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const sideLeft = winW >= 1024 && desktopSidebarOpen ? 228 : 0;
      const sideRight = winW >= 1024 && desktopInspectorOpen ? 300 : 0;
      const pad = winW >= 640 ? 48 : 24;
      const availW = Math.max(240, winW - sideLeft - sideRight - pad);
      const z = availW / Math.max(100, pageWidthPt);
      return Math.max(0.35, Math.min(2, Math.round(z * 100) / 100));
    },
    [desktopSidebarOpen, desktopInspectorOpen]
  );

  const clampZoom = useCallback((val: number) => {
    return Math.max(0.25, Math.min(3, Math.round(val * 100) / 100));
  }, []);

  const notify = useCallback((text: string, tone: 'info' | 'warn' | 'ok' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  // Close desktop "Chèn ▾" dropdown when clicking outside
  useEffect(() => {
    if (!desktopInsertOpen) return;
    const onDown = (e: MouseEvent) => {
      if (desktopInsertRef.current && !desktopInsertRef.current.contains(e.target as Node)) {
        setDesktopInsertOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [desktopInsertOpen]);

  const toggleSidebar = useCallback(() => {
    if (isDesktop()) {
      setDesktopSidebarOpen((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(SIDEBAR_PREF_KEY, next ? '1' : '0');
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setMobilePagesOpen((v) => !v);
      setMobileInspectorOpen(false);
      setMobileInsertOpen(false);
      setMobileMenuOpen(false);
    }
  }, []);

  const toggleInspector = useCallback(() => {
    if (isDesktop()) {
      setDesktopInspectorOpen((v) => !v);
    } else {
      setMobileInspectorOpen((v) => !v);
      setMobilePagesOpen(false);
      setMobileInsertOpen(false);
      setMobileMenuOpen(false);
    }
  }, []);

  const activePageIndex = useMemo(() => {
    if (!project || project.pages.length === 0) return 0;
    const idx = project.pages.findIndex((p) => p.id === activePageId);
    return idx >= 0 ? idx : 0;
  }, [project, activePageId]);

  const activePage = useMemo(() => {
    if (!project || project.pages.length === 0) return null;
    return project.pages[activePageIndex] ?? project.pages[0];
  }, [project, activePageIndex]);

  useEffect(() => {
    if (zoomMode === 'fit' && activePage) {
      setZoom(computeFitWidthZoom(activePage.widthPt));
    }
  }, [zoomMode, desktopSidebarOpen, desktopInspectorOpen, activePage?.id, computeFitWidthZoom]);

  // Auto-show desktop right panel when user selects a block
  useEffect(() => {
    if (selectedBlockIds.length > 0 && isDesktop()) {
      setDesktopInspectorOpen(true);
    }
  }, [selectedBlockIds]);

  // On iPhone, when bottom sheet opens while editing a block, scroll it above the sheet so it isn't covered
  useEffect(() => {
    if (!mobileInspectorOpen || selectedBlockIds.length === 0 || isDesktop()) return;
    const scroller = canvasScrollRef.current;
    if (!scroller) return;
    const blockId = selectedBlockIds[0];
    const timer = window.setTimeout(() => {
      const el = scroller.querySelector(`[data-block-id="${CSS.escape(blockId)}"]`) as HTMLElement | null;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const visibleBottom = window.innerHeight * 0.44;
      const visibleTop = 64;
      if (rect.bottom > visibleBottom || rect.top < visibleTop) {
        const delta = rect.top - (visibleTop + (visibleBottom - visibleTop) * 0.25);
        scroller.scrollBy({ top: delta, behavior: 'smooth' });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [mobileInspectorOpen, selectedBlockIds]);

  // Restore saved project from IndexedDB on initial load
  const applyRestoredRecord = useCallback(
    (rec: SavedDocumentRecord) => {
      for (const s of rec.sources) {
        registerSourceBytes(s.info.id, s.bytes);
      }
      clearUnusedSources(new Set(rec.sources.map((s) => s.info.id)));
      skipNextAutoSaveRef.current = true;
      setProject({
        id: rec.id,
        title: rec.title,
        sources: rec.sources.map((s) => s.info),
        pages: rec.pages,
        assets: rec.assets ?? {},
        skipPersist: false,
      });
      setActivePageId(rec.pages[0]?.id ?? null);
      if (rec.pages[0]) {
        setZoomMode('fit');
        setZoom(computeFitWidthZoom(rec.pages[0].widthPt));
      }
      setSelectedBlockIds([]);
      setRegionSelection(null);
      setAutoEditBlockId(null);
      setHistoryPast([]);
      setHistoryFuture([]);
      setSaveStatus('saved');
      setSaveError(null);
    },
    [computeFitWidthZoom]
  );

  const openSavedDocumentById = useCallback(
    async (docId: string, silentIfMissing = false) => {
      const rec = await loadDocumentFromIDB(docId);
      if (!rec) {
        if (!silentIfMissing) {
          notify('Không tìm thấy dữ liệu tài liệu đã lưu.', 'warn');
        }
        return;
      }
      let encryptedSource: SavedDocumentRecord['sources'][number] | null = null;
      for (const s of rec.sources) {
        registerSourceBytes(s.info.id, s.bytes);
        if (s.info.isEncrypted) {
          encryptedSource = s;
        } else {
          try {
            if (await checkPdfNeedsPassword(s.bytes)) {
              s.info.isEncrypted = true;
              encryptedSource = s;
            }
          } catch {
            // ignore
          }
        }
      }

      if (encryptedSource) {
        setPasswordError(null);
        setPasswordInput('');
        setPendingPassword({
          bytes: encryptedSource.bytes,
          fileName: rec.title,
          merge: false,
          reopenRecord: rec,
        });
        return;
      }

      applyRestoredRecord(rec);
      void setActiveDocumentId(rec.id);
    },
    [applyRestoredRecord, notify]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await loadRecentDocuments();
      if (cancelled) return;
      setRecentDocs(list);
      const activeId = await getActiveDocumentId();
      if (!cancelled && activeId) {
        await openSavedDocumentById(activeId, true);
      }
      if (!cancelled) setIsHydrating(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced auto-save (~1s) to IndexedDB
  useEffect(() => {
    if (!project) return;
    if (project.skipPersist) {
      setSaveStatus('idle');
      setSaveError(null);
      return;
    }
    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');
    setSaveError(null);

    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const sourcesWithBytes = project.sources.map((info) => {
          const bytes = getSourceBytes(info.id);
          if (!bytes) {
            throw new Error(`Thiếu dữ liệu nguồn cho "${info.name}".`);
          }
          return { info, bytes };
        });
        const record: SavedDocumentRecord = {
          id: project.id,
          title: project.title,
          sources: sourcesWithBytes,
          pages: project.pages,
          assets: project.assets,
          updatedAt: Date.now(),
        };
        const updatedList = await saveDocumentToIDB(record);
        setRecentDocs(updatedList);
        setSaveStatus('saved');
        setSaveError(null);
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể lưu tự động vào bộ nhớ trình duyệt.';
        setSaveStatus('error');
        setSaveError(msg);
      }
    }, 1000);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [project]);

  // Warn before closing/reloading if unsaved changes are pending or save failed
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveStatus === 'saving' || saveStatus === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveStatus]);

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
        setZoomMode('manual');
        setZoom((z) => clampZoom(z + 0.15));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        if (!activePage) return;
        e.preventDefault();
        setZoomMode('manual');
        setZoom((z) => clampZoom(z - 0.15));
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        if (!activePage) return;
        e.preventDefault();
        setZoomMode('fit');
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
        setDesktopInsertOpen(false);
        setMobileInsertOpen(false);
        setMobileMenuOpen(false);
        return;
      }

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
      setZoomMode('manual');
      setZoom((z) => clampZoom(z + delta));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activePage?.id, clampZoom]);

  const loadPdfBytes = async (
    bytes: Uint8Array,
    fileName: string,
    merge = false,
    password?: string,
    opts?: { skipPersist?: boolean }
  ) => {
    setLoadingText(`Đang đọc ${fileName}…`);
    try {
      const res = await openPdfFile(bytes, fileName, password);
      if (res.needsPassword) {
        setPasswordError(password ? 'Mật khẩu không đúng, vui lòng thử lại.' : null);
        setPendingPassword({ bytes, fileName, merge });
        setLoadingText(null);
        return;
      }
      setPendingPassword(null);
      setPasswordInput('');
      setPasswordError(null);

      if (merge && project) {
        pushPagesSnapshot(project.pages);
        setProject({
          ...project,
          sources: [...project.sources, res.sourceInfo],
          pages: [...project.pages, ...res.pages],
          skipPersist:
            project.skipPersist || (res.sourceInfo.isEncrypted && !!opts?.skipPersist),
        });
        notify(`Đã ghép thêm ${res.pages.length} trang từ ${fileName}.`, 'ok');
      } else {
        const shouldSkipPersist = !!(res.sourceInfo.isEncrypted && opts?.skipPersist);
        setProject({
          id: makeId('doc'),
          title: fileName,
          sources: [res.sourceInfo],
          pages: res.pages,
          assets: {},
          skipPersist: shouldSkipPersist,
        });
        setActivePageId(res.pages[0]?.id ?? null);
        if (res.pages[0]) {
          setZoomMode('fit');
          setZoom(computeFitWidthZoom(res.pages[0].widthPt));
        }
        setMobilePagesOpen(false);
        setMobileInspectorOpen(false);
        setMobileInsertOpen(false);
        setMobileMenuOpen(false);
        setSelectedBlockIds([]);
        setRegionSelection(null);
        setAutoEditBlockId(null);
        setHistoryPast([]);
        setHistoryFuture([]);
        if (shouldSkipPersist) {
          void setActiveDocumentId(null);
          setSaveStatus('idle');
        }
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

  const handleSubmitPassword = async () => {
    if (!pendingPassword) return;
    if (pendingPassword.reopenRecord) {
      setLoadingText(`Đang mở khóa ${pendingPassword.fileName}…`);
      try {
        const ok = await verifyPdfPassword(pendingPassword.bytes, passwordInput);
        if (!ok) {
          setPasswordError('Mật khẩu không đúng, vui lòng thử lại.');
          return;
        }
        for (const s of pendingPassword.reopenRecord.sources) {
          if (s.info.isEncrypted) {
            registerSourcePassword(s.info.id, passwordInput);
          }
        }
        const rec = pendingPassword.reopenRecord;
        setPendingPassword(null);
        setPasswordInput('');
        setPasswordError(null);
        applyRestoredRecord(rec);
        void setActiveDocumentId(rec.id);
        notify(`Đã mở lại ${rec.title}.`, 'ok');
      } catch (err: unknown) {
        setPasswordError(err instanceof Error ? err.message : 'Không thể xác thực mật khẩu.');
      } finally {
        setLoadingText(null);
      }
      return;
    }

    await loadPdfBytes(
      pendingPassword.bytes,
      pendingPassword.fileName,
      pendingPassword.merge,
      passwordInput,
      { skipPersist: dontSaveEncrypted }
    );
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

  const handleDeleteRecent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = await deleteDocumentFromIDB(id);
    setRecentDocs(updated);
    notify('Đã xóa khỏi danh sách Gần đây.', 'info');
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
        // ignore safely
      } finally {
        extractingAssetsRef.current.delete(blockId);
      }
    },
    [activePage, project]
  );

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
        contentModified: true,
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
      contentModified: true,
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
      contentModified: true,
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
      contentModified: true,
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

  const handleZoomSelectChange = (value: string) => {
    if (!activePage) return;
    if (value === 'fit') {
      setZoomMode('fit');
      setZoom(computeFitWidthZoom(activePage.widthPt));
    } else if (value !== 'custom') {
      setZoomMode('manual');
      setZoom(parseFloat(value));
    }
  };

  const zoomSelectValue =
    zoomMode === 'fit'
      ? 'fit'
      : ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01)
      ? String(ZOOM_PRESETS.find((p) => Math.abs(p - zoom) < 0.01))
      : 'custom';

  const saveStatusBadge = (compact = false) => {
    if (!project) return null;
    if (project.skipPersist) {
      return (
        <span
          className="inline-flex items-center gap-1 rounded-[6px] bg-amber-50 px-1.5 py-0.5 text-[12px] font-medium text-amber-800 whitespace-nowrap shrink-0"
          title="Tài liệu có mật khẩu — bạn đã chọn không lưu tự động trên máy"
        >
          <Lock className="h-3 w-3 shrink-0" strokeWidth={1.75} />
          <span>{compact ? 'K.lưu' : 'Không tự lưu'}</span>
        </span>
      );
    }
    if (saveStatus === 'saving') {
      return (
        <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#F4F5F7] px-1.5 py-0.5 text-[12px] font-medium text-[#4B5563] whitespace-nowrap shrink-0">
          <Loader2 className="h-3 w-3 shrink-0 animate-spin" strokeWidth={1.75} />
          <span>Đang lưu</span>
        </span>
      );
    }
    if (saveStatus === 'saved') {
      return (
        <span className="inline-flex items-center gap-1 rounded-[6px] bg-emerald-50 px-1.5 py-0.5 text-[12px] font-medium text-emerald-700 whitespace-nowrap shrink-0">
          <CheckCircle2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
          <span>Đã lưu</span>
        </span>
      );
    }
    if (saveStatus === 'error') {
      return (
        <span
          className="inline-flex items-center gap-1 rounded-[6px] bg-red-50 px-1.5 py-0.5 text-[12px] font-medium text-[#DC2626] whitespace-nowrap shrink-0"
          title={saveError ?? 'Không thể lưu tự động'}
        >
          <AlertCircle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
          <span>Lưu lỗi</span>
        </span>
      );
    }
    return null;
  };

  const inspectorProps = activePage
    ? {
        page: activePage,
        pageNumber: activePageIndex + 1,
        totalPages: project?.pages.length ?? 1,
        warnings,
        moveMode,
        showOutlines,
        showRedactionPreview,
        selectedBlocks,
        matchStyleSourceMode,
        onChangeMoveMode: setMoveMode,
        onToggleOutlines: () => setShowOutlines((v) => !v),
        onToggleRedactionPreview: () => setShowRedactionPreview((v) => !v),
        onUpdateLocks: (headerY: number | null, footerY: number | null) => {
          commitPageChange((pages) =>
            pages.map((p) =>
              p.id === activePage.id
                ? { ...p, headerLockY: headerY, footerLockY: footerY }
                : p
            )
          );
        },
        onClearPageRedactions: () => {
          commitPageChange((pages) =>
            pages.map((p) => (p.id === activePage.id ? { ...p, redactions: [] } : p))
          );
        },
        onSelectWarningBlock: (blockId: string) => {
          setSelectedBlockIds([blockId]);
          if (isDesktop()) setDesktopInspectorOpen(true);
          else setMobileInspectorOpen(true);
        },
        onStartEyedropper: () => {
          setActiveTool('eyedropper');
          setMobileInspectorOpen(false);
          notify('Chạm lên vùng màu trên trang PDF để hút màu nền.', 'info');
        },
        onToggleMatchStyle: () => setMatchStyleSourceMode((v) => !v),
        onUpdateBlock: handleUpdateBlock,
        onDeleteSelected: () => {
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
        },
        onDuplicateSelected: () => {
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
        },
        onMergeSelected: handleMergeSelected,
        onSplitBlock: handleSplitBlock,
        onConvertBlockToPatch: handleConvertBlockToPatch,
        onResetBlockRect: (id: string) => {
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
                            contentModified: false,
                            needsRedaction: false,
                          }
                        : b
                    ),
                  }
                : p
            )
          );
        },
        onChangeZOrder: (id: string, dir: 'front' | 'back') => {
          if (!activePage) return;
          const zs = activePage.blocks.map((b) => b.zIndex);
          const nextZ = dir === 'front' ? Math.max(...zs, 1) + 1 : Math.min(...zs, 1) - 1;
          handleUpdateBlock(id, { zIndex: nextZ }, true);
        },
      }
    : null;

  return (
    <div
      className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#F4F5F7] text-[#111827]"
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

      {/* ====== START SCREEN HEADER (when no PDF loaded) ====== */}
      {!project && (
        <header className="flex shrink-0 items-center justify-between gap-3 bg-white border-b border-black/[0.06] px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-2.5 lg:py-3">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="./icon.svg"
              alt="PDF Offline Editor"
              className="h-6 w-6 shrink-0 rounded-[6px]"
              referrerPolicy="no-referrer"
            />
            <span className="truncate text-[15px] lg:text-[14px] font-semibold tracking-tight text-[#111827]">
              PDF Offline Editor
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="desktop" />
          </div>
        </header>
      )}

      {/* ====== A. LAPTOP SINGLE UNIFIED TOP BAR (>= 1024px) ====== */}
      {project && activePage && (
        <header className="hidden lg:flex h-[52px] w-full shrink-0 items-center justify-between gap-2 bg-white border-b border-black/[0.06] px-2.5 xl:px-3 whitespace-nowrap overflow-visible">
          {/* LEFT: App name, Trang 1/2, filename + save status, Undo, Redo */}
          <div className="flex items-center gap-1 min-w-0 shrink">
            <div className="flex items-center gap-1.5 pr-1 shrink-0">
              <img
                src="./icon.svg"
                alt="PDF Offline Editor"
                className="h-5 w-5 shrink-0 rounded-[5px]"
                referrerPolicy="no-referrer"
              />
              <span className="text-[12.5px] xl:text-[13px] font-semibold tracking-tight text-[#111827] whitespace-nowrap">
                PDF Offline Editor
              </span>
            </div>

            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={desktopSidebarOpen ? 'Ẩn danh sách trang' : 'Hiện danh sách trang'}
              title={desktopSidebarOpen ? 'Ẩn danh sách trang' : 'Hiện danh sách trang'}
              className={`flex h-[34px] xl:h-[36px] shrink-0 items-center gap-1 rounded-[8px] px-1.5 xl:px-2 text-[13px] font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                desktopSidebarOpen
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827]'
              }`}
            >
              {desktopSidebarOpen ? (
                <PanelLeftClose className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              ) : (
                <PanelLeftOpen className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              )}
              <span className="hidden xl:inline">Trang</span>
              <span className="font-mono text-[12px] tabular-nums">
                {activePageIndex + 1}/{project.pages.length}
              </span>
            </button>

            <div className="hidden 2xl:flex items-center gap-1.5 min-w-0 max-w-[160px]">
              <span className="truncate text-[13px] text-[#4B5563]" title={project.title}>
                {project.title}
              </span>
            </div>
            {saveStatusBadge(false)}

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={historyPast.length === 0}
                onClick={handleUndo}
                className="flex h-[32px] w-[32px] xl:h-[36px] xl:w-[36px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] disabled:opacity-30 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                title="Hoàn tác (Ctrl+Z)"
                aria-label="Hoàn tác"
              >
                <Undo2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                disabled={historyFuture.length === 0}
                onClick={handleRedo}
                className="flex h-[32px] w-[32px] xl:h-[36px] xl:w-[36px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] disabled:opacity-30 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                title="Làm lại (Ctrl+Y)"
                aria-label="Làm lại"
              >
                <Redo2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* CENTER: Chọn, Vùng, Thêm chữ, Xóa vùng, Chèn ▾ */}
          <div className="flex items-center gap-1 shrink-0 rounded-[10px] bg-[#F4F5F7] p-1">
            {PRIMARY_TOOLS.map((t) => {
              const active = activeTool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMatchStyleSourceMode(false);
                    setActiveTool(t.id);
                    setDesktopInsertOpen(false);
                  }}
                  title={t.title}
                  aria-label={t.label}
                  className={`flex h-[34px] items-center gap-1.5 rounded-[8px] px-2 xl:px-2.5 text-[13px] font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                    active
                      ? 'bg-[#EFF6FF] text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.06)]'
                      : 'text-[#4B5563] hover:bg-white/70 hover:text-[#111827]'
                  }`}
                >
                  <t.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                  <span className="hidden xl:inline">{t.label}</span>
                </button>
              );
            })}

            <div className="relative" ref={desktopInsertRef}>
              <button
                type="button"
                onClick={() => setDesktopInsertOpen((v) => !v)}
                aria-expanded={desktopInsertOpen}
                aria-haspopup="menu"
                aria-label="Chèn"
                title="Chèn ảnh, chữ ký hoặc khung hình"
                className={`flex h-[34px] items-center gap-1 rounded-[8px] px-2 xl:px-2.5 text-[13px] font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  desktopInsertOpen || activeTool === 'rect-add'
                    ? 'bg-[#EFF6FF] text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.06)]'
                    : 'text-[#4B5563] hover:bg-white/70 hover:text-[#111827]'
                }`}
              >
                <Plus className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                <span className="hidden xl:inline">Chèn</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              </button>

              {desktopInsertOpen && (
                <div
                  role="menu"
                  className="absolute left-1/2 -translate-x-1/2 top-[calc(100%+8px)] z-50 w-44 rounded-[12px] bg-white p-1.5 shadow-[0_10px_28px_rgba(17,24,39,0.14)] ring-1 ring-black/[0.06] anim-scale-in"
                >
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setDesktopInsertOpen(false);
                      imageFileRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F4F5F7] transition-colors cursor-pointer"
                  >
                    <ImagePlus className="h-[18px] w-[18px] text-[#4B5563]" strokeWidth={1.75} />
                    <span>Ảnh</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setDesktopInsertOpen(false);
                      setShowSignModal(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F4F5F7] transition-colors cursor-pointer"
                  >
                    <PenTool className="h-[18px] w-[18px] text-[#4B5563]" strokeWidth={1.75} />
                    <span>Chữ ký</span>
                  </button>
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => {
                      setDesktopInsertOpen(false);
                      setActiveTool('rect-add');
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                      activeTool === 'rect-add'
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'text-[#111827] hover:bg-[#F4F5F7]'
                    }`}
                  >
                    <Square className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    <span>Khung</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: Xem gốc (hold), Thu phóng, Mở PDF, Xuất PDF, Thuộc tính toggle, Cài app */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onPointerDown={() => setShowOriginalOnly(true)}
              onPointerUp={() => setShowOriginalOnly(false)}
              onPointerLeave={() => setShowOriginalOnly(false)}
              className={`flex h-[36px] items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                showOriginalOnly
                  ? 'bg-[#111827] text-white'
                  : 'text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827]'
              }`}
              title="Nhấn giữ (hoặc giữ Space) để xem bản gốc"
              aria-label="Xem gốc"
            >
              <Eye className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              <span className="hidden 2xl:inline">{showOriginalOnly ? 'Bản gốc' : 'Xem gốc'}</span>
            </button>

            {/* Zoom */}
            <div className="flex items-center gap-0.5 rounded-[8px] bg-[#F4F5F7] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setZoomMode('manual');
                  setZoom((z) => clampZoom(z - 0.15));
                }}
                disabled={zoom <= 0.25}
                className="flex h-[32px] w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-white hover:text-[#111827] disabled:opacity-30 transition-colors cursor-pointer"
                title="Thu nhỏ trang (Ctrl + −)"
                aria-label="Thu nhỏ trang"
              >
                <Minus className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <select
                value={zoomSelectValue}
                onChange={(e) => handleZoomSelectChange(e.target.value)}
                className="h-[32px] max-w-[96px] rounded-[6px] px-1 text-center font-mono text-[12px] font-medium text-[#111827] tabular-nums bg-transparent hover:bg-white focus:outline-none cursor-pointer"
                aria-label="Thu phóng"
                title="Chọn mức thu phóng hoặc Vừa ngang (Ctrl + 0)"
              >
                <option value="fit">Vừa ({Math.round(zoom * 100)}%)</option>
                {zoomMode === 'manual' && !ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01) && (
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
                onClick={() => {
                  setZoomMode('manual');
                  setZoom((z) => clampZoom(z + 0.15));
                }}
                disabled={zoom >= 3}
                className="flex h-[32px] w-[28px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-white hover:text-[#111827] disabled:opacity-30 transition-colors cursor-pointer"
                title="Phóng to trang (Ctrl + +)"
                aria-label="Phóng to trang"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => openFileRef.current?.click()}
              className="flex h-[36px] items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              title="Mở file PDF khác từ máy"
              aria-label="Mở PDF"
            >
              <FolderOpen className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              <span className="hidden xl:inline">Mở PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="flex h-[36px] items-center gap-1.5 rounded-[8px] bg-[#2563EB] px-3 text-[13px] font-medium text-white hover:bg-blue-700 active:bg-blue-800 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-1"
              title="Xuất file PDF mới"
            >
              <Download className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              <span>Xuất PDF</span>
            </button>

            <button
              type="button"
              onClick={toggleInspector}
              aria-label={desktopInspectorOpen ? 'Ẩn bảng Thuộc tính' : 'Hiện bảng Thuộc tính'}
              title={desktopInspectorOpen ? 'Ẩn bảng Thuộc tính' : 'Hiện bảng Thuộc tính'}
              className={`flex h-[36px] w-[36px] items-center justify-center rounded-[8px] transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                desktopInspectorOpen
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827]'
              }`}
            >
              {desktopInspectorOpen ? (
                <PanelRightClose className="h-[18px] w-[18px]" strokeWidth={1.75} />
              ) : (
                <PanelRightOpen className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
            </button>

            <PWAInstallButton variant="desktop" />
          </div>
        </header>
      )}

      {/* ====== B. IPHONE SINGLE TOP BAR (< 1024px) ====== */}
      {project && activePage && (
        <header className="flex lg:hidden shrink-0 items-center justify-between gap-0.5 bg-white border-b border-black/[0.06] px-1 pt-[env(safe-area-inset-top)] min-h-[calc(52px+env(safe-area-inset-top))]">
          <div className="flex items-center gap-0.5 min-w-0">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Mở danh sách trang"
              title="Danh sách trang"
              className="flex min-h-[44px] items-center gap-1 rounded-[8px] px-1.5 text-[#111827] hover:bg-[#F4F5F7] active:bg-[#E5E7EB] transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftOpen className="h-[22px] w-[22px] shrink-0 text-[#4B5563]" strokeWidth={1.75} />
              <span className="font-mono text-[13px] font-medium tabular-nums">
                {activePageIndex + 1}/{project.pages.length}
              </span>
            </button>
            <div className="min-w-0 truncate">{saveStatusBadge(true)}</div>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleUndo}
              aria-label="Hoàn tác"
              title="Hoàn tác"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] active:bg-[#E5E7EB] disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleRedo}
              aria-label="Làm lại"
              title="Làm lại"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] active:bg-[#E5E7EB] disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={toggleInspector}
              aria-label="Thuộc tính"
              title="Thuộc tính"
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] transition-colors cursor-pointer ${
                mobileInspectorOpen || selectedBlockIds.length > 0
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] hover:bg-[#F4F5F7]'
              }`}
            >
              <SlidersHorizontal className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen((v) => !v);
                setMobileInsertOpen(false);
                setMobileInspectorOpen(false);
              }}
              aria-label="Mở menu tùy chọn"
              title="Tùy chọn"
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] transition-colors cursor-pointer ${
                mobileMenuOpen
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] hover:bg-[#F4F5F7]'
              }`}
            >
              <MoreHorizontal className="h-[22px] w-[22px]" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="ml-0.5 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] bg-[#2563EB] px-2.5 text-[14px] font-medium text-white active:bg-blue-700 transition-colors cursor-pointer shrink-0"
            >
              Xuất
            </button>
          </div>
        </header>
      )}

      {/* ====== START SCREEN (no file loaded) ====== */}
      {!project ? (
        <main className="thin-scroll flex flex-1 min-h-0 flex-col items-center justify-start sm:justify-center overflow-y-auto p-4 sm:p-8 pb-[calc(env(safe-area-inset-bottom)+24px)]">
          <div className="w-full max-w-lg anim-fade-in">
            <div
              onClick={() => openFileRef.current?.click()}
              className="flex cursor-pointer flex-col items-center rounded-[16px] border border-dashed border-black/15 bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(17,24,39,0.06)] transition-all duration-150 hover:border-[#2563EB] hover:shadow-[0_6px_20px_rgba(37,99,235,0.08)]"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#EFF6FF] text-[#2563EB]">
                <Upload className="h-6 w-6" strokeWidth={1.75} />
              </div>
              <p className="mt-4 text-[15px] font-semibold text-[#111827]">
                Kéo thả file PDF vào đây để mở
              </p>
              <p className="mt-1.5 text-[13px] text-[#4B5563]">
                Xử lý hoàn toàn offline trên máy bạn — không tải file lên mạng.
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFileRef.current?.click();
                }}
                className="mt-6 flex min-h-[44px] items-center gap-2 rounded-[8px] bg-[#2563EB] px-5 py-2.5 text-[14px] font-medium text-white hover:bg-blue-700 active:bg-blue-800 transition-colors cursor-pointer"
              >
                <FolderOpen className="h-[18px] w-[18px]" strokeWidth={1.75} />
                <span>Mở PDF</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleOpenSample();
                }}
                className="mt-3 min-h-[36px] text-[13px] font-medium text-[#2563EB] hover:underline underline-offset-2 cursor-pointer"
              >
                Mở file mẫu tiếng Việt
              </button>
            </div>

            {!isHydrating && recentDocs.length > 0 && (
              <section className="mt-6 rounded-[16px] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.06)] overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-black/[0.06]">
                  <h2 className="flex items-center gap-2 text-[13px] font-semibold text-[#111827]">
                    <Clock className="h-4 w-4 text-[#4B5563]" strokeWidth={1.75} />
                    Gần đây ({recentDocs.length}/10)
                  </h2>
                </div>
                <ul className="divide-y divide-black/[0.05]">
                  {recentDocs.map((item) => (
                    <li
                      key={item.id}
                      onClick={() => void openSavedDocumentById(item.id)}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[#F4F5F7]/70 active:bg-[#F4F5F7] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FileText className="h-[18px] w-[18px] shrink-0 text-[#4B5563]" strokeWidth={1.75} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[14px] lg:text-[13px] font-medium text-[#111827]">
                              {item.title}
                            </span>
                            {item.isEncrypted && (
                              <Lock
                                className="h-3.5 w-3.5 shrink-0 text-amber-700"
                                strokeWidth={1.75}
                                aria-label="File có mật khẩu"
                              />
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[#4B5563]">
                            <span className="font-mono tabular-nums">{item.pageCount} trang</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatFileSize(item.sizeBytes)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(item.updatedAt)}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => void handleDeleteRecent(item.id, e)}
                        className="flex min-h-[44px] min-w-[44px] lg:min-h-[34px] lg:min-w-[34px] shrink-0 items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-red-50 hover:text-[#DC2626] transition-colors cursor-pointer"
                        aria-label={`Xóa ${item.title} khỏi Gần đây`}
                        title="Xóa khỏi Gần đây"
                      >
                        <Trash2 className="h-[18px] w-[18px] lg:h-[16px] lg:w-[16px]" strokeWidth={1.75} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </main>
      ) : (
        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          {/* Desktop docked Left Sidebar */}
          {desktopSidebarOpen && (
            <div className="hidden lg:flex h-full shrink-0">
              <PageSidebar
                pages={project.pages}
                activePageId={activePage?.id ?? null}
                onSelectPage={(id) => {
                  scrollToPage(id);
                  setSelectedBlockIds([]);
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
              />
            </div>
          )}

          {/* Mobile slide-over Left Sidebar Drawer */}
          {mobilePagesOpen && (
            <div className="lg:hidden fixed inset-0 z-40 flex anim-fade-in">
              <div className="relative z-10 h-full shadow-[8px_0_28px_rgba(17,24,39,0.16)]">
                <PageSidebar
                  pages={project.pages}
                  activePageId={activePage?.id ?? null}
                  onSelectPage={(id) => {
                    scrollToPage(id);
                    setSelectedBlockIds([]);
                    setMobilePagesOpen(false);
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
                  onMergePdf={() => {
                    setMobilePagesOpen(false);
                    mergeFileRef.current?.click();
                  }}
                  onCloseMobile={() => setMobilePagesOpen(false)}
                />
              </div>
              <div
                className="flex-1 bg-black/25"
                onClick={() => setMobilePagesOpen(false)}
              />
            </div>
          )}

          {/* Center Scrollable PDF Viewport */}
          <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden bg-[#F4F5F7]">
            <main ref={canvasScrollRef} className="thin-scroll relative flex-1 min-h-0 overflow-auto">
              <div className={`min-h-full w-fit min-w-full space-y-6 px-3 sm:px-6 pt-4 sm:pt-6 ${mobileInspectorOpen ? 'pb-[60dvh]' : 'pb-28'} lg:pb-12`}>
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
                                              contentModified: true,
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
                          void handleCutImagePatch(rect);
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
                          notify('Đã xóa vùng chọn (Ctrl+Z để hoàn tác · bật Xem trước trong Thuộc tính).', 'ok');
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
                                              contentModified: true,
                                            }
                                          : b
                                      ),
                                    }
                                  : p
                              )
                            );
                            notify(`Đã hút màu nền ${hex.toUpperCase()} áp dụng cho khối.`, 'ok');
                          } else {
                            notify(`Màu đã hút: ${hex.toUpperCase()} (chọn 1 khối trước để áp dụng).`, 'info');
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
          </div>

          {/* Desktop docked Right Panel */}
          {inspectorProps && desktopInspectorOpen && (
            <div className="hidden lg:flex h-full shrink-0">
              <InspectorPanel {...inspectorProps} />
            </div>
          )}

          {/* Mobile Right Panel Bottom Sheet */}
          {inspectorProps && mobileInspectorOpen && (
            <div className="lg:hidden fixed inset-0 z-40 flex flex-col justify-end anim-fade-in">
              <div
                className="flex-1 bg-black/20"
                onClick={() => setMobileInspectorOpen(false)}
              />
              <div className="relative z-10 w-full anim-slide-up">
                <InspectorPanel
                  {...inspectorProps}
                  onClose={() => setMobileInspectorOpen(false)}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====== B. IPHONE BOTTOM TOOLBAR (< 1024px) ====== */}
      {project && activePage && (
        <nav
          aria-label="Công cụ chỉnh sửa"
          className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-black/[0.06] pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_12px_rgba(17,24,39,0.06)]"
        >
          <div className="grid grid-cols-5">
            {PRIMARY_TOOLS.map((item) => {
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMatchStyleSourceMode(false);
                    setActiveTool(item.id);
                    setMobileInsertOpen(false);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition-colors cursor-pointer ${
                    active ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-[#4B5563] active:bg-[#F4F5F7]'
                  }`}
                >
                  <item.icon className="h-[22px] w-[22px]" strokeWidth={1.75} />
                  <span className="truncate max-w-full px-0.5">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileInsertOpen((v) => !v);
                setMobileMenuOpen(false);
                setMobileInspectorOpen(false);
              }}
              aria-label="Chèn"
              title="Chèn ảnh, chữ ký hoặc khung"
              className={`flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition-colors cursor-pointer ${
                mobileInsertOpen || activeTool === 'rect-add'
                  ? 'bg-[#EFF6FF] text-[#2563EB]'
                  : 'text-[#4B5563] active:bg-[#F4F5F7]'
              }`}
            >
              <Plus className="h-[22px] w-[22px]" strokeWidth={1.75} />
              <span>Chèn</span>
            </button>
          </div>
        </nav>
      )}

      {/* ====== MOBILE "CHÈN ＋" SHEET (Ảnh, Chữ ký, Khung) ====== */}
      {project && activePage && mobileInsertOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 flex flex-col justify-end bg-black/25 anim-fade-in"
          onClick={() => setMobileInsertOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-t-[16px] bg-white px-4 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[0_-8px_30px_rgba(17,24,39,0.16)] anim-slide-up"
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-black/20" aria-hidden="true" />
            <div className="flex items-center justify-between pb-2 border-b border-black/[0.06]">
              <span className="text-[15px] font-semibold text-[#111827]">Chèn vào trang</span>
              <button
                type="button"
                onClick={() => setMobileInsertOpen(false)}
                aria-label="Đóng"
                title="Đóng"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] cursor-pointer"
              >
                <X className="h-[22px] w-[22px]" strokeWidth={1.75} />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileInsertOpen(false);
                  imageFileRef.current?.click();
                }}
                className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-[12px] bg-[#F4F5F7] text-[14px] font-medium text-[#111827] active:bg-[#E5E7EB] transition-colors cursor-pointer"
              >
                <ImagePlus className="h-[22px] w-[22px] text-[#2563EB]" strokeWidth={1.75} />
                <span>Ảnh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileInsertOpen(false);
                  setShowSignModal(true);
                }}
                className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-[12px] bg-[#F4F5F7] text-[14px] font-medium text-[#111827] active:bg-[#E5E7EB] transition-colors cursor-pointer"
              >
                <PenTool className="h-[22px] w-[22px] text-[#2563EB]" strokeWidth={1.75} />
                <span>Chữ ký</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileInsertOpen(false);
                  setActiveTool('rect-add');
                }}
                className={`flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-[12px] text-[14px] font-medium transition-colors cursor-pointer ${
                  activeTool === 'rect-add'
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'bg-[#F4F5F7] text-[#111827] active:bg-[#E5E7EB]'
                }`}
              >
                <Square className="h-[22px] w-[22px] text-[#2563EB]" strokeWidth={1.75} />
                <span>Khung</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====== MOBILE MENU "⋯" SHEET (Mở PDF, Xem gốc, Thu phóng, Cài app) ====== */}
      {project && activePage && mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 flex flex-col justify-end bg-black/25 anim-fade-in"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-t-[16px] bg-white px-4 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[0_-8px_30px_rgba(17,24,39,0.16)] anim-slide-up"
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-black/20" aria-hidden="true" />
            <div className="flex items-center justify-between pb-2 border-b border-black/[0.06]">
              <div className="min-w-0 pr-2">
                <span className="block truncate text-[15px] font-semibold text-[#111827]">
                  {project.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Đóng"
                title="Đóng"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] cursor-pointer"
              >
                <X className="h-[22px] w-[22px]" strokeWidth={1.75} />
              </button>
            </div>

            <div className="mt-2 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openFileRef.current?.click();
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-[8px] px-3 text-[15px] font-medium text-[#111827] hover:bg-[#F4F5F7] active:bg-[#E5E7EB] transition-colors cursor-pointer"
              >
                <FolderOpen className="h-[22px] w-[22px] text-[#4B5563]" strokeWidth={1.75} />
                <span>Mở PDF</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowOriginalOnly((v) => !v);
                  setMobileMenuOpen(false);
                }}
                className={`flex min-h-[48px] w-full items-center justify-between rounded-[8px] px-3 text-[15px] font-medium transition-colors cursor-pointer ${
                  showOriginalOnly
                    ? 'bg-[#EFF6FF] text-[#2563EB]'
                    : 'text-[#111827] hover:bg-[#F4F5F7] active:bg-[#E5E7EB]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Eye
                    className={`h-[22px] w-[22px] ${showOriginalOnly ? 'text-[#2563EB]' : 'text-[#4B5563]'}`}
                    strokeWidth={1.75}
                  />
                  <span>Xem gốc</span>
                </span>
                <span className="text-[13px] font-medium">
                  {showOriginalOnly ? 'Đang bật' : 'Đang tắt'}
                </span>
              </button>

              <div className="flex items-center justify-between gap-2 rounded-[8px] px-3 py-2">
                <span className="text-[15px] font-medium text-[#111827]">Thu phóng</span>
                <div className="flex items-center gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setZoomMode('manual');
                      setZoom((z) => clampZoom(z - 0.15));
                    }}
                    aria-label="Thu nhỏ trang"
                    title="Thu nhỏ trang"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[6px] text-[#111827] active:bg-white cursor-pointer"
                  >
                    <Minus className="h-[22px] w-[22px]" strokeWidth={1.75} />
                  </button>
                  <select
                    value={zoomSelectValue}
                    onChange={(e) => handleZoomSelectChange(e.target.value)}
                    aria-label="Chọn mức thu phóng"
                    className="min-h-[44px] rounded-[6px] bg-transparent px-1 font-mono text-[16px] font-medium text-[#111827] tabular-nums"
                  >
                    <option value="fit">Vừa ({Math.round(zoom * 100)}%)</option>
                    {zoomMode === 'manual' && !ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01) && (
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
                    onClick={() => {
                      setZoomMode('manual');
                      setZoom((z) => clampZoom(z + 0.15));
                    }}
                    aria-label="Phóng to trang"
                    title="Phóng to trang"
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[6px] text-[#111827] active:bg-white cursor-pointer"
                  >
                    <Plus className="h-[22px] w-[22px]" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <PWAInstallButton
                variant="mobile-menu"
                onAction={() => setMobileMenuOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Drag-and-drop overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#2563EB]/10 backdrop-blur-[1px] anim-fade-in">
          <div className="rounded-[16px] border-2 border-dashed border-[#2563EB] bg-white px-8 py-6 text-center shadow-[0_12px_36px_rgba(17,24,39,0.14)]">
            <Upload className="mx-auto h-7 w-7 text-[#2563EB]" strokeWidth={1.75} />
            <p className="mt-2 text-[14px] font-semibold text-[#111827]">Thả file PDF vào đây để mở</p>
          </div>
        </div>
      )}

      {/* Loading overlay */}
      {loadingText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 anim-fade-in">
          <div className="flex items-center gap-2.5 rounded-[12px] bg-white px-5 py-3.5 text-[14px] font-medium text-[#111827] shadow-[0_12px_32px_rgba(17,24,39,0.16)]">
            <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" strokeWidth={2} />
            <span>{loadingText}</span>
          </div>
        </div>
      )}

      {/* Toast notification */}
      {toast && (
        <div
          className={`fixed bottom-[calc(env(safe-area-inset-bottom)+68px)] lg:bottom-4 right-3 sm:right-4 z-50 flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-[10px] px-3.5 py-2.5 text-[13px] font-medium shadow-[0_6px_20px_rgba(17,24,39,0.14)] anim-slide-up ${
            toast.tone === 'ok'
              ? 'bg-emerald-50 text-emerald-900'
              : toast.tone === 'warn'
              ? 'bg-amber-50 text-amber-900'
              : 'bg-white text-[#111827] ring-1 ring-black/[0.06]'
          }`}
        >
          {toast.tone === 'ok' && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" strokeWidth={1.75} />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <OfflineBanner />

      {/* Password modal for encrypted PDFs */}
      {pendingPassword && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/30 p-0 sm:p-4 anim-fade-in">
          <div className="w-full max-w-sm rounded-t-[16px] sm:rounded-[16px] bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] sm:pb-5 shadow-[0_16px_48px_rgba(17,24,39,0.2)] anim-slide-up sm:anim-scale-in">
            <h3 className="text-[15px] lg:text-[14px] font-semibold text-[#111827]">
              File PDF có mật khẩu
            </h3>
            <p className="mt-1.5 text-[14px] lg:text-[13px] text-[#4B5563]">
              {pendingPassword.reopenRecord
                ? 'Nhập lại mật khẩu (ứng dụng không bao giờ lưu mật khẩu) để mở '
                : 'Nhập mật khẩu để mở '}
              <strong className="text-[#111827]">{pendingPassword.fileName}</strong>:
            </p>
            <input
              type="password"
              autoFocus
              value={passwordInput}
              onChange={(e) => {
                setPasswordInput(e.target.value);
                setPasswordError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSubmitPassword();
              }}
              className="mt-3 h-[44px] lg:h-[38px] w-full rounded-[8px] bg-[#F4F5F7] px-3 text-[16px] lg:text-[13px] text-[#111827] border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none"
              placeholder="Nhập mật khẩu PDF…"
            />
            {passwordError && (
              <p className="mt-1.5 text-[12px] text-[#DC2626]">{passwordError}</p>
            )}
            {!pendingPassword.reopenRecord && (
              <label className="mt-3 flex items-start gap-2.5 text-[12px] text-[#4B5563] cursor-pointer">
                <input
                  type="checkbox"
                  checked={dontSaveEncrypted}
                  onChange={(e) => setDontSaveEncrypted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />
                <span>
                  Không lưu file có mật khẩu này trên máy (mật khẩu luôn chỉ giữ trong bộ nhớ tạm).
                </span>
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingPassword(null);
                  setPasswordInput('');
                  setPasswordError(null);
                }}
                className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#F4F5F7] px-4 text-[14px] lg:text-[13px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitPassword()}
                className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#2563EB] px-4 text-[14px] lg:text-[13px] font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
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
