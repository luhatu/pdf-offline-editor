import { del, get, set } from 'idb-keyval';
import type {
  RecentDocumentMeta,
  SavedDocumentRecord,
  SignatureItem,
} from '../types/pdf';

const SIGNATURES_KEY = 'pdfkhoi_signatures_v1';
const RECENT_LIST_KEY = 'pdf_offline_editor_recent_v1';
const ACTIVE_DOC_KEY = 'pdf_offline_editor_active_doc_v1';
const DOC_KEY_PREFIX = 'pdf_offline_editor_doc_v1_';
const MAX_RECENT_DOCS = 10;

export async function loadSavedSignatures(): Promise<SignatureItem[]> {
  try {
    const items = await get<SignatureItem[]>(SIGNATURES_KEY);
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function saveSignatureItem(item: SignatureItem): Promise<SignatureItem[]> {
  const existing = await loadSavedSignatures();
  const next = [item, ...existing];
  await set(SIGNATURES_KEY, next);
  return next;
}

export async function deleteSignatureItem(id: string): Promise<SignatureItem[]> {
  const existing = await loadSavedSignatures();
  const next = existing.filter((s) => s.id !== id);
  await set(SIGNATURES_KEY, next);
  return next;
}

function docKey(id: string): string {
  return `${DOC_KEY_PREFIX}${id}`;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === 'string' && /quota|storage.*full|dung lượng/i.test(e.message))
  );
}

export async function loadRecentDocuments(): Promise<RecentDocumentMeta[]> {
  try {
    const list = await get<RecentDocumentMeta[]>(RECENT_LIST_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function getActiveDocumentId(): Promise<string | null> {
  try {
    const id = await get<string | null>(ACTIVE_DOC_KEY);
    return typeof id === 'string' && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

export async function setActiveDocumentId(id: string | null): Promise<void> {
  try {
    if (id) await set(ACTIVE_DOC_KEY, id);
    else await del(ACTIVE_DOC_KEY);
  } catch {
    // ignore
  }
}

/**
 * Save a full project snapshot (source PDF bytes, pages, edits, assets) to IndexedDB.
 * NEVER stores passwords. Keeps at most MAX_RECENT_DOCS entries and deletes evicted records.
 */
export async function saveDocumentToIDB(
  record: SavedDocumentRecord
): Promise<RecentDocumentMeta[]> {
  const totalBytes = record.sources.reduce((sum, s) => sum + s.bytes.byteLength, 0);
  const meta: RecentDocumentMeta = {
    id: record.id,
    title: record.title,
    pageCount: record.pages.length,
    updatedAt: record.updatedAt,
    sizeBytes: totalBytes,
    isEncrypted: record.sources.some((s) => !!s.info.isEncrypted),
  };

  try {
    await set(docKey(record.id), record);
    const existing = await loadRecentDocuments();
    const merged = [meta, ...existing.filter((item) => item.id !== record.id)];
    const kept = merged.slice(0, MAX_RECENT_DOCS);
    const evicted = merged.slice(MAX_RECENT_DOCS);
    await set(RECENT_LIST_KEY, kept);
    await set(ACTIVE_DOC_KEY, record.id);
    for (const old of evicted) {
      try {
        await del(docKey(old.id));
      } catch {
        // ignore eviction cleanup errors
      }
    }
    return kept;
  } catch (err) {
    if (isQuotaError(err)) {
      throw new Error(
        'Bộ nhớ trình duyệt đã đầy — hãy xóa bớt file trong danh sách Gần đây để tiếp tục tự lưu.'
      );
    }
    throw new Error(err instanceof Error ? err.message : 'Không thể lưu tài liệu vào trình duyệt.');
  }
}

export async function loadDocumentFromIDB(id: string): Promise<SavedDocumentRecord | null> {
  try {
    const rec = await get<SavedDocumentRecord>(docKey(id));
    if (!rec || !Array.isArray(rec.pages) || !Array.isArray(rec.sources)) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function deleteDocumentFromIDB(id: string): Promise<RecentDocumentMeta[]> {
  try {
    await del(docKey(id));
  } catch {
    // ignore
  }
  const existing = await loadRecentDocuments();
  const next = existing.filter((item) => item.id !== id);
  try {
    await set(RECENT_LIST_KEY, next);
    const activeId = await getActiveDocumentId();
    if (activeId === id) {
      await setActiveDocumentId(null);
    }
  } catch {
    // ignore
  }
  return next;
}

/**
 * Remove off-white / gray paper background from a photographed signature
 * and optionally tint the remaining ink strokes dark blue or black.
 */
export function processSignaturePhoto(
  img: HTMLImageElement,
  threshold = 210,
  inkColor: 'original' | 'blue' | 'black' = 'blue'
): { dataUrl: string; width: number; height: number } {
  const maxDim = 900;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let hasInk = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum >= threshold) {
        d[i + 3] = 0;
      } else {
        const strength = Math.min(1, Math.max(0.25, (threshold - lum) / Math.max(40, threshold - 60)));
        d[i + 3] = Math.round(strength * 255);
        if (inkColor === 'blue') {
          d[i] = 16;
          d[i + 1] = 52;
          d[i + 2] = 166;
        } else if (inkColor === 'black') {
          d[i] = 17;
          d[i + 1] = 24;
          d[i + 2] = 39;
        }
        hasInk = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  if (!hasInk) {
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  }

  const pad = 10;
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w - cx, maxX - minX + pad * 2);
  const ch = Math.min(h - cy, maxY - minY + pad * 2);

  const cropped = document.createElement('canvas');
  cropped.width = Math.max(1, cw);
  cropped.height = Math.max(1, ch);
  cropped.getContext('2d')!.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);

  return {
    dataUrl: cropped.toDataURL('image/png'),
    width: cropped.width,
    height: cropped.height,
  };
}
