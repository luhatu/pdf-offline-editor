import { PDFDocument as PDFLibDoc, degrees, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type {
  AssetEntry,
  Block,
  DocumentProject,
  ExportOptions,
  FontFamilyId,
  PageKind,
  PageModel,
  Rect,
  SourceDocumentInfo,
} from '../types/pdf';
import {
  hexToRgbNorm,
  isPositionOnlyBlock,
  makeId,
  mapPdfFontToFamily,
  normalizeRotation,
  sampleBorderBackgroundColor,
  wrapTextLines,
  cssFontFamily,
} from './layoutMath';

// Runtime registry of original source PDF bytes (never duplicated in React history)
const sourceBytesRegistry = new Map<string, Uint8Array>();
// In-memory-only password registry — NEVER persisted to IndexedDB or disk
const sourcePasswordRegistry = new Map<string, string>();

let mupdfModulePromise: Promise<typeof import('mupdf')> | null = null;
const fontBytesCache = new Map<string, ArrayBuffer>();

export async function getMuPDF(): Promise<typeof import('mupdf')> {
  if (!mupdfModulePromise) {
    mupdfModulePromise = import('mupdf');
  }
  return mupdfModulePromise;
}

export function registerSourceBytes(sourceId: string, bytes: Uint8Array): void {
  sourceBytesRegistry.set(sourceId, bytes.slice());
}

export function getSourceBytes(sourceId: string): Uint8Array | undefined {
  return sourceBytesRegistry.get(sourceId);
}

export function registerSourcePassword(sourceId: string, password: string): void {
  sourcePasswordRegistry.set(sourceId, password);
}

export function clearSourcePassword(sourceId: string): void {
  sourcePasswordRegistry.delete(sourceId);
}

export function hasSourcePassword(sourceId: string): boolean {
  return sourcePasswordRegistry.has(sourceId);
}

export function clearUnusedSources(activeIds: Set<string>): void {
  for (const k of sourceBytesRegistry.keys()) {
    if (!activeIds.has(k)) {
      sourceBytesRegistry.delete(k);
      sourcePasswordRegistry.delete(k);
    }
  }
}

/**
 * Single centralized helper to open a registered source PDF and re-authenticate
 * using the in-memory password if the file is encrypted.
 */
function openAuthenticatedDocument(
  mupdf: typeof import('mupdf'),
  sourceId: string
): import('mupdf').Document {
  const bytes = getSourceBytes(sourceId);
  if (!bytes) throw new Error('Không tìm thấy dữ liệu PDF gốc.');
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf');
  if (doc.needsPassword()) {
    const pw = sourcePasswordRegistry.get(sourceId);
    if (!pw || !doc.authenticatePassword(pw)) {
      doc.destroy();
      throw new Error('Cần nhập đúng mật khẩu để mở hoặc xuất file PDF này.');
    }
  }
  return doc;
}

/** Check whether raw PDF bytes require a password */
export async function checkPdfNeedsPassword(bytes: Uint8Array): Promise<boolean> {
  const mupdf = await getMuPDF();
  const doc = mupdf.Document.openDocument(bytes.slice(), 'application/pdf');
  try {
    return doc.needsPassword();
  } finally {
    doc.destroy();
  }
}

/** Verify a password against raw PDF bytes */
export async function verifyPdfPassword(bytes: Uint8Array, password: string): Promise<boolean> {
  const mupdf = await getMuPDF();
  const doc = mupdf.Document.openDocument(bytes.slice(), 'application/pdf');
  try {
    if (!doc.needsPassword()) return true;
    return doc.authenticatePassword(password) > 0;
  } finally {
    doc.destroy();
  }
}

interface RawStextChar {
  c: string;
  quad?: number[];
  bbox?: [number, number, number, number];
}
interface RawStextLine {
  bbox: [number, number, number, number];
  text?: string;
  wmode?: number;
  font?: { name?: string; family?: string; weight?: string; style?: string; size?: number };
  spans?: Array<{
    bbox?: [number, number, number, number];
    font?: { name?: string; family?: string; weight?: string; style?: string; size?: number };
    size?: number;
    color?: string | number;
    flags?: number;
    text?: string;
    chars?: RawStextChar[];
  }>;
}
interface RawStextBlock {
  type: 'text' | 'image';
  bbox: [number, number, number, number];
  lines?: RawStextLine[];
}

function parseColorFromStext(c: string | number | undefined): string {
  if (typeof c === 'string') {
    if (c.startsWith('#')) return c;
    return '#111827';
  }
  if (typeof c === 'number' && Number.isFinite(c)) {
    const r = (c >> 16) & 255;
    const g = (c >> 8) & 255;
    const b = c & 255;
    return (
      '#' +
      [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
    );
  }
  return '#111827';
}

function lineTextFromRaw(line: RawStextLine): {
  text: string;
  fontName?: string;
  fontSize?: number;
  color: string;
  isBold: boolean;
  isItalic: boolean;
} {
  let text = line.text ?? '';
  let fontName = line.font?.name;
  let fontSize = line.font?.size;
  let color = '#111827';
  let isBold = line.font?.weight === 'bold';
  let isItalic = line.font?.style === 'italic';

  if (line.spans && line.spans.length > 0) {
    if (!text) {
      text = line.spans
        .map((sp) => {
          if (typeof sp.text === 'string') return sp.text;
          if (sp.chars) return sp.chars.map((ch) => ch.c).join('');
          return '';
        })
        .join('');
    }
    const first = line.spans[0];
    if (first.font?.name) fontName = first.font.name;
    if (typeof first.size === 'number' && first.size > 0) fontSize = first.size;
    if (typeof first.font?.size === 'number' && first.font.size > 0) fontSize = first.font.size;
    if (first.font?.weight === 'bold') isBold = true;
    if (first.font?.style === 'italic') isItalic = true;
    if (typeof first.flags === 'number') {
      if (first.flags & 16) isBold = true;
      if (first.flags & 2) isItalic = true;
    }
    if (first.color !== undefined) {
      color = parseColorFromStext(first.color);
    }
  }
  return { text, fontName, fontSize, color, isBold, isItalic };
}

function toRectFromBbox(
  bbox: [number, number, number, number] | { x: number; y: number; w: number; h: number }
): Rect {
  if (Array.isArray(bbox)) {
    return {
      x: bbox[0],
      y: bbox[1],
      width: Math.max(4, bbox[2] - bbox[0]),
      height: Math.max(4, bbox[3] - bbox[1]),
    };
  }
  return {
    x: bbox.x,
    y: bbox.y,
    width: Math.max(4, bbox.w),
    height: Math.max(4, bbox.h),
  };
}

function normalizeMuBbox(raw: unknown): Rect | null {
  if (Array.isArray(raw) && raw.length === 4 && raw.every((v) => typeof v === 'number')) {
    return toRectFromBbox(raw as [number, number, number, number]);
  }
  if (raw && typeof raw === 'object' && 'x' in raw && 'y' in raw && 'w' in raw && 'h' in raw) {
    return toRectFromBbox(raw as { x: number; y: number; w: number; h: number });
  }
  return null;
}

export async function renderSourcePageToDataUrl(
  sourceId: string,
  pageIndex: number,
  scale = 1.5,
  addedRotation = 0
): Promise<{ dataUrl: string; width: number; height: number; canvas: HTMLCanvasElement }> {
  const mupdf = await getMuPDF();
  const doc = openAuthenticatedDocument(mupdf, sourceId);
  try {
    const page = doc.loadPage(pageIndex);
    try {
      const mat = mupdf.Matrix.concat(
        mupdf.Matrix.scale(scale, scale),
        mupdf.Matrix.rotate(normalizeRotation(addedRotation))
      );
      const pix = page.toPixmap(mat, mupdf.ColorSpace.DeviceRGB, false, true);
      try {
        const w = pix.getWidth();
        const h = pix.getHeight();
        const pixels = pix.getPixels(); // RGB 3 bytes per pixel
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d')!;
        const imgData = ctx.createImageData(w, h);
        const dst = imgData.data;
        const total = w * h;
        for (let i = 0; i < total; i++) {
          const s = i * 3;
          const d = i * 4;
          dst[d] = pixels[s];
          dst[d + 1] = pixels[s + 1];
          dst[d + 2] = pixels[s + 2];
          dst[d + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
        return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h, canvas };
      } finally {
        pix.destroy();
      }
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export function computeSafeRenderScale(
  widthPt: number,
  heightPt: number,
  desiredScale: number
): number {
  const maxWidthPx = 2800;
  const maxHeightPx = 4096;
  const maxPixels = 7_500_000;
  let s = Math.max(0.25, desiredScale);
  if (widthPt * s > maxWidthPx) s = maxWidthPx / widthPt;
  if (heightPt * s > maxHeightPx) s = maxHeightPx / heightPt;
  const area = widthPt * s * heightPt * s;
  if (area > maxPixels) {
    s = Math.sqrt(maxPixels / (widthPt * heightPt));
  }
  return Math.max(0.15, s);
}

export async function renderSourcePageToCanvas(
  sourceId: string,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  scale: number
): Promise<number> {
  const mupdf = await getMuPDF();
  const doc = openAuthenticatedDocument(mupdf, sourceId);
  try {
    const page = doc.loadPage(pageIndex);
    try {
      const bounds = page.getBounds();
      const widthPt = Math.max(10, bounds[2] - bounds[0]);
      const heightPt = Math.max(10, bounds[3] - bounds[1]);
      const safeScale = computeSafeRenderScale(widthPt, heightPt, scale);

      const mat = mupdf.Matrix.scale(safeScale, safeScale);
      const pix = page.toPixmap(mat, mupdf.ColorSpace.DeviceRGB, false, true);
      try {
        const w = pix.getWidth();
        const h = pix.getHeight();
        const n = pix.getNumberOfComponents();
        const stride = pix.getStride();
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const pixels = pix.getPixels();
        const ctx = canvas.getContext('2d')!;
        const imgData = ctx.createImageData(w, h);
        const dst = imgData.data;
        for (let y = 0; y < h; y++) {
          const rowStart = y * stride;
          const dstRow = y * w * 4;
          for (let x = 0; x < w; x++) {
            const s = rowStart + x * n;
            const d = dstRow + x * 4;
            dst[d] = pixels[s];
            dst[d + 1] = n > 1 ? pixels[s + 1] : pixels[s];
            dst[d + 2] = n > 2 ? pixels[s + 2] : pixels[s];
            dst[d + 3] = 255;
          }
        }
        ctx.putImageData(imgData, 0, 0);
        return safeScale;
      } finally {
        pix.destroy();
      }
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export async function renderSourcePageRegionToCanvas(
  sourceId: string,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  regionPt: Rect,
  scale: number
): Promise<number> {
  const mupdf = await getMuPDF();
  const doc = openAuthenticatedDocument(mupdf, sourceId);
  try {
    const page = doc.loadPage(pageIndex);
    try {
      const bounds = page.getBounds();
      const maxTileDim = 2800;
      let safeScale = Math.max(0.5, scale);
      if (regionPt.width * safeScale > maxTileDim) {
        safeScale = maxTileDim / regionPt.width;
      }
      if (regionPt.height * safeScale > maxTileDim) {
        safeScale = maxTileDim / regionPt.height;
      }

      const x0 = Math.floor((bounds[0] + regionPt.x) * safeScale);
      const y0 = Math.floor((bounds[1] + regionPt.y) * safeScale);
      const x1 = Math.max(x0 + 1, Math.ceil((bounds[0] + regionPt.x + regionPt.width) * safeScale));
      const y1 = Math.max(y0 + 1, Math.ceil((bounds[1] + regionPt.y + regionPt.height) * safeScale));

      const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0, y0, x1, y1], false);
      try {
        pix.clear(255);
        const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(safeScale, safeScale), pix);
        try {
          page.run(dev, mupdf.Matrix.identity);
        } finally {
          dev.close();
          dev.destroy();
        }
        const w = pix.getWidth();
        const h = pix.getHeight();
        const n = pix.getNumberOfComponents();
        const stride = pix.getStride();
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const pixels = pix.getPixels();
        const ctx = canvas.getContext('2d')!;
        const imgData = ctx.createImageData(w, h);
        const dst = imgData.data;
        for (let y = 0; y < h; y++) {
          const rowStart = y * stride;
          const dstRow = y * w * 4;
          for (let x = 0; x < w; x++) {
            const s = rowStart + x * n;
            const d = dstRow + x * 4;
            dst[d] = pixels[s];
            dst[d + 1] = n > 1 ? pixels[s + 1] : pixels[s];
            dst[d + 2] = n > 2 ? pixels[s + 2] : pixels[s];
            dst[d + 3] = 255;
          }
        }
        ctx.putImageData(imgData, 0, 0);
        return safeScale;
      } finally {
        pix.destroy();
      }
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export async function cutPatchFromPage(
  sourceId: string,
  pageIndex: number,
  rectPt: Rect,
  dpiScale = 3
): Promise<{ asset: AssetEntry; holeColor: string }> {
  const mupdf = await getMuPDF();
  const doc = openAuthenticatedDocument(mupdf, sourceId);
  try {
    const page = doc.loadPage(pageIndex);
    try {
      const bounds = page.getBounds();
      const padPt = 4;
      const maxDim = 2400;
      let safeDpi = Math.max(1, dpiScale);
      if ((rectPt.width + padPt * 2) * safeDpi > maxDim) {
        safeDpi = maxDim / (rectPt.width + padPt * 2);
      }
      if ((rectPt.height + padPt * 2) * safeDpi > maxDim) {
        safeDpi = maxDim / (rectPt.height + padPt * 2);
      }

      const x0 = Math.floor((bounds[0] + Math.max(0, rectPt.x - padPt)) * safeDpi);
      const y0 = Math.floor((bounds[1] + Math.max(0, rectPt.y - padPt)) * safeDpi);
      const x1 = Math.max(
        x0 + 4,
        Math.ceil((bounds[0] + Math.min(bounds[2] - bounds[0], rectPt.x + rectPt.width + padPt)) * safeDpi)
      );
      const y1 = Math.max(
        y0 + 4,
        Math.ceil((bounds[1] + Math.min(bounds[3] - bounds[1], rectPt.y + rectPt.height + padPt)) * safeDpi)
      );

      const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0, y0, x1, y1], false);
      try {
        pix.clear(255);
        const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(safeDpi, safeDpi), pix);
        try {
          page.run(dev, mupdf.Matrix.identity);
        } finally {
          dev.close();
          dev.destroy();
        }
        const fullW = pix.getWidth();
        const fullH = pix.getHeight();
        const n = pix.getNumberOfComponents();
        const stride = pix.getStride();
        const pixels = pix.getPixels();

        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = fullW;
        fullCanvas.height = fullH;
        const fCtx = fullCanvas.getContext('2d')!;
        const imgData = fCtx.createImageData(fullW, fullH);
        const dst = imgData.data;
        for (let y = 0; y < fullH; y++) {
          const rowStart = y * stride;
          const dstRow = y * fullW * 4;
          for (let x = 0; x < fullW; x++) {
            const s = rowStart + x * n;
            const d = dstRow + x * 4;
            dst[d] = pixels[s];
            dst[d + 1] = n > 1 ? pixels[s + 1] : pixels[s];
            dst[d + 2] = n > 2 ? pixels[s + 2] : pixels[s];
            dst[d + 3] = 255;
          }
        }
        fCtx.putImageData(imgData, 0, 0);

        const rx = Math.max(0, Math.round((bounds[0] + rectPt.x) * safeDpi - x0));
        const ry = Math.max(0, Math.round((bounds[1] + rectPt.y) * safeDpi - y0));
        const rw = Math.max(4, Math.min(fullW - rx, Math.ceil(rectPt.width * safeDpi)));
        const rh = Math.max(4, Math.min(fullH - ry, Math.ceil(rectPt.height * safeDpi)));

        const holeColor = sampleBorderBackgroundColor(
          fCtx,
          { x: rx, y: ry, width: rw, height: rh },
          fullW,
          fullH
        );

        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = rw;
        cropCanvas.height = rh;
        cropCanvas.getContext('2d')!.drawImage(fullCanvas, rx, ry, rw, rh, 0, 0, rw, rh);

        const asset: AssetEntry = {
          id: makeId('patch'),
          mimeType: 'image/png',
          dataUrl: cropCanvas.toDataURL('image/png'),
          width: rw,
          height: rh,
          name: 'Mảnh cắt từ PDF',
        };
        return { asset, holeColor };
      } finally {
        pix.destroy();
      }
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export interface OpenPdfResult {
  sourceInfo: SourceDocumentInfo;
  pages: PageModel[];
  needsPassword?: boolean;
}

export async function openPdfFile(
  bytes: Uint8Array,
  fileName: string,
  password?: string
): Promise<OpenPdfResult> {
  const mupdf = await getMuPDF();
  const safeBytes = bytes.slice();
  const doc = mupdf.Document.openDocument(safeBytes, 'application/pdf');

  try {
    const isEncrypted = doc.needsPassword();
    if (isEncrypted) {
      if (!password) {
        return {
          sourceInfo: {
            id: '',
            name: fileName,
            pageCount: 0,
            sizeBytes: safeBytes.byteLength,
            hasSignaturesWarning: false,
            hasFormWarning: false,
            isEncrypted: true,
          },
          pages: [],
          needsPassword: true,
        };
      }
      const ok = doc.authenticatePassword(password);
      if (!ok) {
        throw new Error('Mật khẩu PDF không đúng.');
      }
    }

    const sourceId = makeId('src');
    registerSourceBytes(sourceId, safeBytes);
    if (isEncrypted && password) {
      registerSourcePassword(sourceId, password);
    }

    let hasSignaturesWarning = false;
    let hasFormWarning = false;
    try {
      const pdfDoc = doc.asPDF();
      if (pdfDoc) {
        const acro = pdfDoc.getTrailer().get('Root').get('AcroForm');
        if (acro && !acro.isNull()) {
          hasFormWarning = true;
          const sigFlags = acro.get('SigFlags');
          if (sigFlags && !sigFlags.isNull() && sigFlags.asNumber() > 0) {
            hasSignaturesWarning = true;
          }
        }
      }
    } catch {
      // ignore metadata inspection errors
    }

    const count = doc.countPages();
    const pages: PageModel[] = [];

    for (let i = 0; i < count; i++) {
      const page = doc.loadPage(i);
      try {
        const bounds = page.getBounds();
        const widthPt = Math.max(10, bounds[2] - bounds[0]);
        const heightPt = Math.max(10, bounds[3] - bounds[1]);

        let baseRotation = 0;
        try {
          const pdfDoc = doc.asPDF();
          if (pdfDoc) {
            const pObj = pdfDoc.findPage(i);
            const rotObj = pObj.getInheritable('Rotate');
            if (rotObj && !rotObj.isNull()) {
              baseRotation = normalizeRotation(rotObj.asNumber());
            }
          }
        } catch {
          baseRotation = 0;
        }

        // Smart block extraction: extract both text blocks AND selectable image blocks from PDF
        const stext = page.toStructuredText('preserve-whitespace,preserve-images');
        let charCount = 0;
        let hasLargeImage = false;
        const blocks: Block[] = [];
        const extractedImages: Rect[] = [];
        try {
          const parsed = JSON.parse(stext.asJSON()) as { blocks?: RawStextBlock[] };
          const rawBlocks = parsed.blocks ?? [];

          interface FlatLine {
            text: string;
            rect: Rect;
            fontName?: string;
            family: FontFamilyId;
            fontSize: number;
            bold: boolean;
            italic: boolean;
            color: string;
            warning?: string;
          }

          const allLines: FlatLine[] = [];
          for (const rb of rawBlocks) {
            const rect = normalizeMuBbox(rb.bbox);
            if (!rect) continue;
            if (rb.type === 'image') {
              const areaRatio = (rect.width * rect.height) / (widthPt * heightPt);
              if (areaRatio > 0.35) hasLargeImage = true;
              // Skip tiny hairline icons (<14pt) and full-page scan backgrounds (>85% page area)
              if (rect.width >= 14 && rect.height >= 14 && areaRatio < 0.85) {
                extractedImages.push({
                  x: Math.max(0, rect.x),
                  y: Math.max(0, rect.y),
                  width: Math.min(widthPt - Math.max(0, rect.x), rect.width),
                  height: Math.min(heightPt - Math.max(0, rect.y), rect.height),
                });
              }
              continue;
            }
            if (rb.type === 'text' && rb.lines && rb.lines.length > 0) {
              for (const ln of rb.lines) {
                const lnRect = normalizeMuBbox(ln.bbox) ?? rect;
                const info = lineTextFromRaw(ln);
                const cleanText = info.text.trimEnd();
                if (!cleanText.trim()) continue;
                const mapped = mapPdfFontToFamily(info.fontName);
                const approxFontSize =
                  info.fontSize && info.fontSize > 2
                    ? Math.round(info.fontSize * 2) / 2
                    : Math.max(6, Math.min(72, Math.round(lnRect.height * 0.8 * 2) / 2));

                allLines.push({
                  text: cleanText,
                  rect: lnRect,
                  fontName: info.fontName,
                  family: mapped.family,
                  fontSize: approxFontSize,
                  bold: mapped.bold || info.isBold,
                  italic: mapped.italic || info.isItalic,
                  color: info.color,
                  warning: mapped.warning,
                });
              }
            }
          }

          // Sort reading order: top-to-bottom, then left-to-right
          allLines.sort((a, b) => {
            if (Math.abs(a.rect.y - b.rect.y) > 3) return a.rect.y - b.rect.y;
            return a.rect.x - b.rect.x;
          });

          const colorDistance = (c1: string, c2: string): number => {
            const [r1, g1, b1] = hexToRgbNorm(c1);
            const [r2, g2, b2] = hexToRgbNorm(c2);
            return Math.max(
              Math.abs(r1 - r2) * 255,
              Math.abs(g1 - g2) * 255,
              Math.abs(b1 - b2) * 255
            );
          };

          const groups: FlatLine[][] = [];
          const hasInterveningLine = (
            a: FlatLine,
            b: FlatLine,
            gx0: number,
            gx1: number
          ): boolean => {
            const topY = a.rect.y + a.rect.height * 0.5;
            const botY = b.rect.y + b.rect.height * 0.5;
            if (botY <= topY + 1) return false;
            const minX = Math.min(gx0, b.rect.x);
            const maxX = Math.max(gx1, b.rect.x + b.rect.width);
            for (const other of allLines) {
              if (other === a || other === b) continue;
              const oMidY = other.rect.y + other.rect.height * 0.5;
              if (oMidY <= topY + 1 || oMidY >= botY - 1) continue;
              const oX0 = other.rect.x;
              const oX1 = other.rect.x + other.rect.width;
              const hOverlap = Math.min(maxX, oX1) - Math.max(minX, oX0);
              if (hOverlap <= 2) continue;
              const sameStyle =
                other.family === a.family &&
                other.bold === a.bold &&
                other.italic === a.italic &&
                Math.abs(other.fontSize - a.fontSize) <= 1.2 &&
                colorDistance(other.color, a.color) <= 32;
              if (!sameStyle) return true;
            }
            return false;
          };

          for (const line of allLines) {
            let bestGroup: FlatLine[] | null = null;
            let bestScore = Infinity;

            for (const grp of groups) {
              const last = grp[grp.length - 1];
              // Must share exact same format / font style
              if (last.family !== line.family) continue;
              if (last.bold !== line.bold || last.italic !== line.italic) continue;
              if (Math.abs(last.fontSize - line.fontSize) > 1.2) continue;
              if (colorDistance(last.color, line.color) > 32) continue;

              // Check group horizontal bounding box
              let gx0 = Infinity;
              let gx1 = -Infinity;
              for (const g of grp) {
                gx0 = Math.min(gx0, g.rect.x);
                gx1 = Math.max(gx1, g.rect.x + g.rect.width);
              }
              const gCenter = (gx0 + gx1) / 2;
              const lCenter = line.rect.x + line.rect.width / 2;

              // Avoid merging side-by-side table columns on the same baseline
              const lastMidY = last.rect.y + last.rect.height / 2;
              const lineMidY = line.rect.y + line.rect.height / 2;
              const sameBaseline = Math.abs(lastMidY - lineMidY) < last.fontSize * 0.55;
              if (sameBaseline) {
                const horizGap = Math.max(
                  line.rect.x - (last.rect.x + last.rect.width),
                  last.rect.x - (line.rect.x + line.rect.width)
                );
                if (horizGap > last.fontSize * 2.5) continue;
              }

              // Vertical proximity check: consecutive lines or nearby paragraph lines
              const vertGap = line.rect.y - (last.rect.y + last.rect.height);
              const maxVertGap = Math.max(last.rect.height * 1.15, last.fontSize * 1.4, 14);
              const minVertGap = -last.rect.height * 0.6;
              if (!sameBaseline && (vertGap < minVertGap || vertGap > maxVertGap)) continue;

              // Horizontal alignment check (keeps multi-column layouts strictly separated)
              const leftAligned = Math.abs(line.rect.x - gx0) <= 24;
              const rightAligned = Math.abs(line.rect.x + line.rect.width - gx1) <= 24;
              const centerAligned = Math.abs(lCenter - gCenter) <= 18;
              const overlap =
                Math.min(gx1, line.rect.x + line.rect.width) - Math.max(gx0, line.rect.x);
              const minW = Math.min(gx1 - gx0, line.rect.width);
              const strongOverlap = minW > 0 && overlap / minW >= 0.45;

              if (!leftAligned && !rightAligned && !centerAligned && !strongOverlap) continue;

              // Never bridge across an intervening line with a different font/style
              if (!sameBaseline && hasInterveningLine(last, line, gx0, gx1)) continue;

              const score = Math.max(0, vertGap) + Math.abs(line.rect.x - gx0) * 0.2;
              if (score < bestScore) {
                bestScore = score;
                bestGroup = grp;
              }
            }

            if (bestGroup) {
              bestGroup.push(line);
            } else {
              groups.push([line]);
            }
          }

          let z = 1;
          for (const grp of groups) {
            // Re-sort inside group and join lines that share same baseline with space
            grp.sort((a, b) => {
              if (Math.abs(a.rect.y - b.rect.y) > Math.max(2, a.fontSize * 0.4)) {
                return a.rect.y - b.rect.y;
              }
              return a.rect.x - b.rect.x;
            });

            const rows: FlatLine[][] = [];
            for (const ln of grp) {
              const prevRow = rows[rows.length - 1];
              if (
                prevRow &&
                Math.abs(prevRow[0].rect.y + prevRow[0].rect.height / 2 - (ln.rect.y + ln.rect.height / 2)) <
                  prevRow[0].fontSize * 0.55
              ) {
                prevRow.push(ln);
              } else {
                rows.push([ln]);
              }
            }

            let x0 = Infinity;
            let y0 = Infinity;
            let x1 = -Infinity;
            let y1 = -Infinity;
            for (const ln of grp) {
              x0 = Math.min(x0, ln.rect.x);
              y0 = Math.min(y0, ln.rect.y);
              x1 = Math.max(x1, ln.rect.x + ln.rect.width);
              y1 = Math.max(y1, ln.rect.y + ln.rect.height);
            }

            const first = grp[0];
            const blockMaxRight = x1;
            const blockW = Math.max(6, x1 - x0);
            const listMarkerRe = /^([-•*+–—▪▸]|\d+[.)]|[a-zA-Z][.)])\s+/;

            // Smart soft-wrap joining: join consecutive prose lines with spaces so resizing reflows cleanly like Word,
            // while keeping deliberate line breaks (headings, bullets, short standalone lines, wide gaps).
            const rowInfos = rows.map((row) => {
              const txt = row.map((r) => r.text.trim()).join(' ').trim();
              const rx1 = Math.max(...row.map((r) => r.rect.x + r.rect.width));
              const ry0 = Math.min(...row.map((r) => r.rect.y));
              const ry1 = Math.max(...row.map((r) => r.rect.y + r.rect.height));
              return { txt, rx1, ry0, ry1 };
            });

            let joinedText = '';
            for (let rIdx = 0; rIdx < rowInfos.length; rIdx++) {
              const cur = rowInfos[rIdx];
              if (!cur.txt) continue;
              if (rIdx === 0) {
                joinedText = cur.txt;
                continue;
              }
              const prev = rowInfos[rIdx - 1];
              const gapY = cur.ry0 - prev.ry1;
              const isBulletNext = listMarkerRe.test(cur.txt);
              const prevLineReachedMargin =
                blockW > first.fontSize * 8 &&
                prev.rx1 >= blockMaxRight - Math.max(first.fontSize * 5, blockW * 0.24);
              const closeVertically = gapY <= Math.max(first.fontSize * 0.75, 9);
              const prevEndsHardBreak = /[:;]$/.test(prev.txt);

              if (prevLineReachedMargin && closeVertically && !isBulletNext && !prevEndsHardBreak) {
                joinedText += ' ' + cur.txt;
              } else {
                joinedText += '\n' + cur.txt;
              }
            }
            joinedText = joinedText.trim();
            if (!joinedText) continue;
            charCount += joinedText.replace(/\s+/g, '').length;

            let measuredLineHeight = 1.25;
            if (rows.length >= 2 && first.fontSize > 2) {
              const deltas: number[] = [];
              for (let rIdx = 1; rIdx < rows.length; rIdx++) {
                const dy = rows[rIdx][0].rect.y - rows[rIdx - 1][0].rect.y;
                if (dy > first.fontSize * 0.7 && dy < first.fontSize * 2.5) {
                  deltas.push(dy);
                }
              }
              if (deltas.length > 0) {
                const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length;
                measuredLineHeight = Math.round(Math.max(1.05, Math.min(1.9, avg / first.fontSize)) * 100) / 100;
              }
            }

            const padRect: Rect = {
              x: Math.max(0, x0),
              y: Math.max(0, y0),
              width: Math.min(widthPt - Math.max(0, x0), blockW + 2),
              height: Math.min(heightPt - Math.max(0, y0), Math.max(6, y1 - y0) + 2),
            };

            blocks.push({
              id: makeId('blk'),
              type: 'text',
              origin: 'extracted',
              rect: padRect,
              originalRect: { ...padRect },
              zIndex: z++,
              locked: false,
              hidden: false,
              needsRedaction: false,
              modified: false,
              text: joinedText,
              originalText: joinedText,
              originalFontName: first.fontName,
              fontWarning: first.warning,
              fontFamily: first.family,
              fontSize: first.fontSize,
              bold: first.bold,
              italic: first.italic,
              textColor: first.color,
              textAlign: 'left',
              lineHeight: measuredLineHeight,
              backgroundMode: 'auto',
              backgroundColor: '#ffffff',
              overflowPolicy: 'grow-push',
              linesMeta: grp.map((l) => ({
                text: l.text.trimEnd(),
                rect: l.rect,
                fontSize: l.fontSize,
              })),
            });
          }

          // Add extracted PDF image blocks behind text blocks so both images and overlaid text stay selectable
          for (const imgRect of extractedImages) {
            blocks.push({
              id: makeId('imgblk'),
              type: 'image-patch',
              origin: 'extracted',
              rect: { ...imgRect },
              originalRect: { ...imgRect },
              zIndex: 0,
              locked: false,
              hidden: false,
              needsRedaction: false,
              modified: false,
              fillHoleColor: '#ffffff',
              opacity: 1,
            });
          }
        } finally {
          stext.destroy();
        }

        // Render readable thumbnail (for ultra-tall continuous pages, crop top region at crisp width)
        let thumbnailUrl: string | undefined;
        try {
          const isVeryTall = heightPt / widthPt > 2.2;
          const thumbHeightPt = isVeryTall ? Math.min(heightPt, widthPt * 1.4) : heightPt;
          const targetThumbW = 320;
          const safeThumbScale = isVeryTall
            ? Math.min(1.0, targetThumbW / widthPt)
            : computeSafeRenderScale(
                widthPt,
                heightPt,
                Math.min(0.6, targetThumbW / Math.max(widthPt, heightPt))
              );

          let pix: import('mupdf').Pixmap;
          if (isVeryTall) {
            const x0 = Math.floor(bounds[0] * safeThumbScale);
            const y0 = Math.floor(bounds[1] * safeThumbScale);
            const x1 = Math.max(x0 + 1, Math.ceil((bounds[0] + widthPt) * safeThumbScale));
            const y1 = Math.max(y0 + 1, Math.ceil((bounds[1] + thumbHeightPt) * safeThumbScale));
            pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [x0, y0, x1, y1], false);
            pix.clear(255);
            const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(safeThumbScale, safeThumbScale), pix);
            try {
              page.run(dev, mupdf.Matrix.identity);
            } finally {
              dev.close();
              dev.destroy();
            }
          } else {
            pix = page.toPixmap(
              mupdf.Matrix.scale(safeThumbScale, safeThumbScale),
              mupdf.ColorSpace.DeviceRGB,
              false,
              true
            );
          }

          try {
            const w = pix.getWidth();
            const h = pix.getHeight();
            const n = pix.getNumberOfComponents();
            const stride = pix.getStride();
            const pixels = pix.getPixels();
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d')!;
            const id = ctx.createImageData(w, h);
            for (let y = 0; y < h; y++) {
              const rowStart = y * stride;
              const dstRow = y * w * 4;
              for (let x = 0; x < w; x++) {
                const s = rowStart + x * n;
                const d = dstRow + x * 4;
                id.data[d] = pixels[s];
                id.data[d + 1] = n > 1 ? pixels[s + 1] : pixels[s];
                id.data[d + 2] = n > 2 ? pixels[s + 2] : pixels[s];
                id.data[d + 3] = 255;
              }
            }
            ctx.putImageData(id, 0, 0);

            // Fast auto-sample background color for extracted blocks inside the rendered area
            for (const blk of blocks) {
              if (blk.rect.y + blk.rect.height <= thumbHeightPt) {
                blk.backgroundColor = sampleBorderBackgroundColor(
                  ctx,
                  {
                    x: blk.rect.x * safeThumbScale,
                    y: blk.rect.y * safeThumbScale,
                    width: blk.rect.width * safeThumbScale,
                    height: blk.rect.height * safeThumbScale,
                  },
                  w,
                  h
                );
              }
            }

            thumbnailUrl = c.toDataURL('image/jpeg', 0.85);
          } finally {
            pix.destroy();
          }
        } catch {
          // ignore thumb error
        }

        let kind: PageKind = 'text';
        if (charCount < 15 && hasLargeImage) {
          kind = 'scan';
        } else if (charCount < 15) {
          kind = 'scan';
        } else if (hasLargeImage && charCount < 250) {
          kind = 'mixed';
        }

        pages.push({
          id: makeId('pg'),
          sourceId,
          sourcePageIndex: i,
          sourceFileName: fileName,
          widthPt,
          heightPt,
          baseRotation,
          addedRotation: 0,
          kind,
          charCount,
          hasLargeImage,
          headerLockY: null,
          footerLockY: null,
          blocks,
          redactions: [],
          blocksLoaded: true,
          thumbnailUrl,
        });
      } finally {
        page.destroy();
      }
    }

    return {
      sourceInfo: {
        id: sourceId,
        name: fileName,
        pageCount: count,
        sizeBytes: safeBytes.byteLength,
        hasSignaturesWarning,
        hasFormWarning,
        isEncrypted,
      },
      pages,
    };
  } finally {
    doc.destroy();
  }
}

async function fetchFontBytes(family: FontFamilyId, bold: boolean, italic: boolean): Promise<ArrayBuffer> {
  const familyPrefix =
    family === 'noto-serif'
      ? 'NotoSerif'
      : family === 'jetbrains-mono'
      ? 'JetBrainsMono'
      : 'NotoSans';
  const suffix = bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';
  const file = `./fonts/${familyPrefix}-${suffix}.ttf`;
  const cached = fontBytesCache.get(file);
  if (cached) return cached;
  const res = await fetch(file);
  if (!res.ok) throw new Error(`Không tải được font ${file}`);
  const buf = await res.arrayBuffer();
  fontBytesCache.set(file, buf);
  return buf;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getEffectiveRedactionsForPage(
  page: PageModel,
  marginShrinkPt: number
): Array<{ rect: Rect; fillColor: string }> {
  const list: Array<{ rect: Rect; fillColor: string }> = [];

  for (const r of page.redactions) {
    if (!r.enabled) continue;
    list.push({
      rect: shrinkRect(r.rect, marginShrinkPt),
      fillColor: r.fillColor || '#ffffff',
    });
  }

  for (const b of page.blocks) {
    if (b.origin !== 'extracted' || !b.originalRect) continue;
    if (!b.needsRedaction && !b.hidden && !b.modified) continue;
    list.push({
      rect: shrinkRect(b.originalRect, marginShrinkPt),
      fillColor: b.fillHoleColor || b.backgroundColor || '#ffffff',
    });
  }

  return list;
}

function shrinkRect(r: Rect, shrink: number): Rect {
  const s = Math.max(0, Math.min(shrink, r.width * 0.2, r.height * 0.2));
  return {
    x: r.x + s,
    y: r.y + s,
    width: Math.max(2, r.width - s * 2),
    height: Math.max(2, r.height - s * 2),
  };
}

export async function exportProjectToPdf(
  project: DocumentProject,
  options: ExportOptions
): Promise<Uint8Array> {
  if (project.pages.length === 0) {
    throw new Error('Không có trang nào để xuất.');
  }

  const mupdf = await getMuPDF();
  const destDoc = new mupdf.PDFDocument();
  const srcDocCache = new Map<string, import('mupdf').PDFDocument>();

  const getSrcPdfDoc = (sourceId: string): import('mupdf').PDFDocument => {
    const existing = srcDocCache.get(sourceId);
    if (existing) return existing;
    const opened = openAuthenticatedDocument(mupdf, sourceId).asPDF();
    if (!opened) throw new Error('Tệp nguồn không phải định dạng PDF hợp lệ.');
    srcDocCache.set(sourceId, opened);
    return opened;
  };

  // Serialize decrypted/unredacted source docs that contain pushed-only text blocks
  // so pdf-lib can embed exact clipped vector regions (original font + line breaks + selectable text).
  const unredactedSourceBytes = new Map<string, Uint8Array>();

  let intermediateBytes: Uint8Array;
  try {
    for (let i = 0; i < project.pages.length; i++) {
      const pm = project.pages[i];
      const srcDoc = getSrcPdfDoc(pm.sourceId);

      if (
        !unredactedSourceBytes.has(pm.sourceId) &&
        pm.blocks.some((b) => isPositionOnlyBlock(b))
      ) {
        try {
          const cleanBuf = srcDoc.saveToBuffer('garbage,compress,encrypt=none');
          try {
            unredactedSourceBytes.set(pm.sourceId, cleanBuf.asUint8Array().slice());
          } finally {
            cleanBuf.destroy();
          }
        } catch {
          try {
            const plainBuf = srcDoc.saveToBuffer('garbage,compress');
            try {
              unredactedSourceBytes.set(pm.sourceId, plainBuf.asUint8Array().slice());
            } finally {
              plainBuf.destroy();
            }
          } catch {
            // fallback to linesMeta rendering in step 2
          }
        }
      }

      destDoc.graftPage(-1, srcDoc, pm.sourcePageIndex);

      if (options.mode === 'clean') {
        const zones = getEffectiveRedactionsForPage(pm, options.redactMarginPt);
        if (zones.length > 0) {
          const pdfPage = destDoc.loadPage(i) as import('mupdf').PDFPage;
          try {
            const bounds = pdfPage.getBounds();
            // Map top-left visual coordinates back into MuPDF page bounds.
            // Note: MuPDF 1.28.6 forbids setInteriorColor on Redact annots ("no IC property");
            // background fill colors are painted cleanly by pdf-lib in step 2 right behind new content.
            for (const z of zones) {
              const annot = pdfPage.createAnnotation('Redact');
              annot.setRect([
                bounds[0] + z.rect.x,
                bounds[1] + z.rect.y,
                bounds[0] + z.rect.x + z.rect.width,
                bounds[1] + z.rect.y + z.rect.height,
              ]);
            }
            const imgMethod = options.redactImagesOnClean
              ? mupdf.PDFPage.REDACT_IMAGE_PIXELS
              : mupdf.PDFPage.REDACT_IMAGE_NONE;
            const lineMethod = options.redactLinesOnClean
              ? mupdf.PDFPage.REDACT_LINE_ART_REMOVE_IF_COVERED
              : mupdf.PDFPage.REDACT_LINE_ART_NONE;
            pdfPage.applyRedactions(false, imgMethod, lineMethod, mupdf.PDFPage.REDACT_TEXT_REMOVE);
          } finally {
            pdfPage.destroy();
          }
        }
      }

      if (pm.addedRotation !== 0) {
        const pObj = destDoc.findPage(i);
        const totalRot = normalizeRotation(pm.baseRotation + pm.addedRotation);
        pObj.put('Rotate', totalRot);
      }
    }

    if (options.stripMetadata) {
      const metaKeys = [
        'info:Title',
        'info:Author',
        'info:Subject',
        'info:Keywords',
        'info:Creator',
        'info:Producer',
        'info:CreationDate',
        'info:ModDate',
      ];
      for (const k of metaKeys) {
        try {
          destDoc.setMetaData(k, '');
        } catch {
          // ignore
        }
      }
      try {
        destDoc.getTrailer().get('Root').delete('Metadata');
        destDoc.getTrailer().delete('Info');
      } catch {
        // ignore
      }
    }

    // Always use decrypt when available in case an encrypted doc slipped through without clean redactions
    const buf = destDoc.saveToBuffer('garbage,compress,clean,encrypt=none');
    try {
      intermediateBytes = buf.asUint8Array().slice();
    } finally {
      buf.destroy();
    }
  } finally {
    for (const d of srcDocCache.values()) {
      try {
        d.destroy();
      } catch {
        // ignore
      }
    }
    destDoc.destroy();
  }

  // Step 2: pdf-lib + fontkit overlays crisp selectable Unicode Vietnamese text, patches, signatures, and shapes
  const outDoc = await PDFLibDoc.load(intermediateBytes, { updateMetadata: false, ignoreEncryption: true });
  outDoc.registerFontkit(fontkit);

  const loadedSrcLibDocs = new Map<string, PDFLibDoc>();
  const getSrcLibDoc = async (sourceId: string): Promise<PDFLibDoc | null> => {
    if (loadedSrcLibDocs.has(sourceId)) return loadedSrcLibDocs.get(sourceId)!;
    const raw = unredactedSourceBytes.get(sourceId);
    if (!raw) return null;
    try {
      const d = await PDFLibDoc.load(raw, { updateMetadata: false, ignoreEncryption: true });
      loadedSrcLibDocs.set(sourceId, d);
      return d;
    } catch {
      return null;
    }
  };

  const embeddedFonts = new Map<string, Awaited<ReturnType<typeof outDoc.embedFont>>>();
  const getEmbeddedFont = async (family: FontFamilyId, bold: boolean, italic: boolean) => {
    const key = `${family}_${bold ? 1 : 0}_${italic ? 1 : 0}`;
    const existing = embeddedFonts.get(key);
    if (existing) return existing;
    const bytes = await fetchFontBytes(family, bold, italic);
    const font = await outDoc.embedFont(bytes, { subset: true });
    embeddedFonts.set(key, font);
    return font;
  };

  const embeddedImages = new Map<string, Awaited<ReturnType<typeof outDoc.embedPng>>>();
  const getEmbeddedAsset = async (assetId: string) => {
    const existing = embeddedImages.get(assetId);
    if (existing) return existing;
    const asset = project.assets[assetId];
    if (!asset) return null;
    const bytes = dataUrlToUint8Array(asset.dataUrl);
    const img =
      asset.mimeType === 'image/jpeg'
        ? await outDoc.embedJpg(bytes)
        : await outDoc.embedPng(bytes);
    embeddedImages.set(assetId, img);
    return img;
  };

  const pdfPages = outDoc.getPages();

  for (let i = 0; i < project.pages.length; i++) {
    const pm = project.pages[i];
    const pdfPage = pdfPages[i];
    if (!pdfPage) continue;

    // Handle visual page dimensions vs rotation cleanly
    const pageW = pdfPage.getWidth();
    const pageH = pdfPage.getHeight();
    const addedRot = normalizeRotation(pm.addedRotation);

    // Helper mapping editor visual (x, y, w, h) top-left into pdf-lib bottom-left coords
    // (When addedRot === 0, this is direct; for rotated pages we transform cleanly.)
    const mapRectToPdf = (r: Rect) => {
      if (addedRot === 90) {
        return {
          x: r.y,
          y: r.x,
          width: r.height,
          height: r.width,
          rotate: degrees(-90),
        };
      }
      if (addedRot === 180) {
        return {
          x: pageW - r.x - r.width,
          y: r.y,
          width: r.width,
          height: r.height,
          rotate: degrees(180),
        };
      }
      if (addedRot === 270) {
        return {
          x: pageW - r.y - r.height,
          y: pageH - r.x - r.width,
          width: r.height,
          height: r.width,
          rotate: degrees(90),
        };
      }
      return {
        x: r.x,
        y: pageH - r.y - r.height,
        width: r.width,
        height: r.height,
        rotate: degrees(0),
      };
    };

    // 1. Paint matched background colors over modified/hidden/cut original rects in BOTH overlay and clean modes
    //    (In clean mode, MuPDF already permanently scrubbed underlying text/pixels; this restores exact bg color.)
    const zones = getEffectiveRedactionsForPage(
      pm,
      options.mode === 'clean' ? options.redactMarginPt : 0
    );
    for (const z of zones) {
      const mapped = mapRectToPdf(z.rect);
      const [r, g, b] = hexToRgbNorm(z.fillColor);
      pdfPage.drawRectangle({
        x: mapped.x,
        y: mapped.y,
        width: mapped.width,
        height: mapped.height,
        color: rgb(r, g, b),
        rotate: mapped.rotate,
      });
    }

    // 2. Sort visible user/modified blocks by zIndex
    const toDraw: Block[] = pm.blocks
      .filter((b) => !b.hidden)
      .filter((b) => {
        if (b.origin === 'user') return true;
        return b.modified || b.needsRedaction;
      })
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const blk of toDraw) {
      if (blk.type === 'rect') {
        const mapped = mapRectToPdf(blk.rect);
        const [fr, fg, fb] = hexToRgbNorm(blk.backgroundColor || '#ffffff');
        const [sr, sg, sb] = hexToRgbNorm(blk.strokeColor || '#334155');
        pdfPage.drawRectangle({
          x: mapped.x,
          y: mapped.y,
          width: mapped.width,
          height: mapped.height,
          color: blk.backgroundMode === 'transparent' ? undefined : rgb(fr, fg, fb),
          borderColor: (blk.strokeWidth ?? 0) > 0 ? rgb(sr, sg, sb) : undefined,
          borderWidth: blk.strokeWidth ?? 0,
          opacity: blk.opacity ?? 1,
        });
        continue;
      }

      if (blk.type === 'image' || blk.type === 'image-patch') {
        let assetId = blk.assetId;
        if (!assetId && blk.origin === 'extracted' && blk.originalRect) {
          try {
            const cropped = await cutPatchFromPage(
              pm.sourceId,
              pm.sourcePageIndex,
              blk.originalRect,
              3
            );
            project.assets[cropped.asset.id] = cropped.asset;
            assetId = cropped.asset.id;
          } catch {
            continue;
          }
        }
        if (!assetId) continue;
        const img = await getEmbeddedAsset(assetId);
        if (!img) continue;
        const mapped = mapRectToPdf(blk.rect);
        pdfPage.drawImage(img, {
          x: mapped.x,
          y: mapped.y,
          width: mapped.width,
          height: mapped.height,
          opacity: blk.opacity ?? 1,
        });
        continue;
      }

      if (blk.type === 'text') {
        // Preserve EXACT original vector font, line breaks, spacing, and selectable text
        // for blocks that were only pushed/moved without editing text/style/dimensions.
        if (isPositionOnlyBlock(blk) && blk.originalRect) {
          const orig = blk.originalRect;
          let drewExactVector = false;
          try {
            const srcLibDoc = await getSrcLibDoc(pm.sourceId);
            const rawSrcPage = srcLibDoc?.getPage(pm.sourcePageIndex);
            if (rawSrcPage) {
              const mb = rawSrcPage.getCropBox?.() ?? rawSrcPage.getMediaBox();
              const pad = 1.5;
              const left = Math.max(mb.x, mb.x + orig.x - pad);
              const right = Math.min(mb.x + mb.width, mb.x + orig.x + orig.width + pad);
              const bottom = Math.max(mb.y, mb.y + mb.height - (orig.y + orig.height) - pad);
              const top = Math.min(mb.y + mb.height, mb.y + mb.height - orig.y + pad);
              const embedded = await outDoc.embedPage(rawSrcPage, { left, bottom, right, top });
              const drawRect: Rect = {
                x: blk.rect.x - (orig.x - (left - mb.x)),
                y: blk.rect.y - (orig.y - (mb.y + mb.height - top)),
                width: right - left,
                height: top - bottom,
              };
              const mapped = mapRectToPdf(drawRect);
              pdfPage.drawPage(embedded, {
                x: mapped.x,
                y: mapped.y,
                width: mapped.width,
                height: mapped.height,
                rotate: mapped.rotate,
              });
              drewExactVector = true;
            }
          } catch {
            drewExactVector = false;
          }

          if (drewExactVector) continue;

          // Fallback: draw each original line at its exact original offset with NO re-wrapping & NO clipping
          if (blk.linesMeta && blk.linesMeta.length > 0) {
            const dxShift = blk.rect.x - orig.x;
            const dyShift = blk.rect.y - orig.y;
            const family: FontFamilyId = blk.fontFamily ?? 'noto-sans';
            const font = await getEmbeddedFont(family, !!blk.bold, !!blk.italic);
            const [tr, tg, tb] = hexToRgbNorm(blk.textColor || '#111827');
            for (const ln of blk.linesMeta) {
              if (!ln.text) continue;
              const sz = ln.fontSize || blk.fontSize || 11;
              const baseTop = ln.rect.y + dyShift + sz * 0.85;
              pdfPage.drawText(ln.text, {
                x: ln.rect.x + dxShift,
                y: pageH - baseTop,
                size: sz,
                font,
                color: rgb(tr, tg, tb),
              });
            }
            continue;
          }
        }

        const text = blk.text ?? '';
        const bgMode = blk.backgroundMode ?? 'auto';
        if (bgMode !== 'transparent') {
          const [br, bg, bb] = hexToRgbNorm(blk.backgroundColor || '#ffffff');
          const bgMapped = mapRectToPdf(blk.rect);
          pdfPage.drawRectangle({
            x: bgMapped.x,
            y: bgMapped.y,
            width: bgMapped.width,
            height: bgMapped.height,
            color: rgb(br, bg, bb),
            rotate: bgMapped.rotate,
          });
        }

        if (!text.trim()) continue;

        const family: FontFamilyId = blk.fontFamily ?? 'noto-sans';
        const bold = !!blk.bold;
        const italic = !!blk.italic;
        const lineHeight = blk.lineHeight ?? 1.25;
        let fontSize = blk.fontSize ?? 11;
        const font = await getEmbeddedFont(family, bold, italic);

        // Apply shrink-to-fit policy if selected
        let lines = wrapTextLines(text, blk.rect.width, cssFontFamily(family), fontSize, bold, italic);
        if (blk.overflowPolicy === 'shrink') {
          const minSize = blk.minFontSize ?? Math.max(6, fontSize * 0.6);
          while (lines.length * fontSize * lineHeight > blk.rect.height + 1 && fontSize > minSize) {
            fontSize = Math.max(minSize, fontSize - 0.5);
            lines = wrapTextLines(text, blk.rect.width, cssFontFamily(family), fontSize, bold, italic);
          }
        }

        const [tr, tg, tb] = hexToRgbNorm(blk.textColor || '#111827');
        const align = blk.textAlign ?? 'left';

        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          if (!line) continue;
          const lineW = font.widthOfTextAtSize(line, fontSize);
          let dx = 0;
          if (align === 'center') dx = Math.max(0, (blk.rect.width - lineW) / 2);
          else if (align === 'right') dx = Math.max(0, blk.rect.width - lineW);

          const baselineFromTop = blk.rect.y + fontSize * 0.88 + li * fontSize * lineHeight;
          pdfPage.drawText(line, {
            x: blk.rect.x + dx,
            y: pageH - baselineFromTop,
            size: fontSize,
            font,
            color: rgb(tr, tg, tb),
          });
        }
      }
    }
  }

  if (options.stripMetadata) {
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.setCreator('');
    outDoc.setProducer('');
    try {
      const infoRef = outDoc.context.trailerInfo.Info;
      if (infoRef) {
        outDoc.context.delete(infoRef as never);
        delete outDoc.context.trailerInfo.Info;
      }
    } catch {
      // ignore
    }
  }

  return await outDoc.save();
}

export async function createSampleVietnamesePdf(): Promise<Uint8Array> {
  const doc = await PDFLibDoc.create();
  doc.registerFontkit(fontkit);

  const regular = await doc.embedFont(await fetchFontBytes('noto-sans', false, false));
  const bold = await doc.embedFont(await fetchFontBytes('noto-sans', true, false));
  const serif = await doc.embedFont(await fetchFontBytes('noto-serif', false, false));

  // Page 1 — Vietnamese structured memo with two columns + footer
  const p1 = doc.addPage([595.28, 841.89]);
  p1.drawRectangle({ x: 48, y: 748, width: 499, height: 50, color: rgb(0.95, 0.96, 0.98) });
  p1.drawText('THÔNG BÁO NỘI BỘ — MẪU THỬ PDF OFFLINE EDITOR', {
    x: 62,
    y: 776,
    size: 14,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Số: 12/2026/TB-NB   |   Ngày 24 tháng 12 năm 2026', {
    x: 62,
    y: 758,
    size: 10,
    font: regular,
    color: rgb(0.35, 0.4, 0.48),
  });

  p1.drawText('1. Giới thiệu cách chỉnh sửa theo khối', {
    x: 48,
    y: 706,
    size: 13,
    font: bold,
    color: rgb(0.11, 0.31, 0.85),
  });
  p1.drawText(
    'Bạn có thể nhấp đúp vào bất kỳ đoạn chữ nào để sửa tiếng Việt có dấu trực tiếp.',
    { x: 48, y: 682, size: 11, font: regular, color: rgb(0.12, 0.15, 0.2) }
  );
  p1.drawText(
    'Khi tăng chiều cao khung, bật chế độ Đẩy cột hoặc Đẩy trang để dời khối bên dưới.',
    { x: 48, y: 664, size: 11, font: regular, color: rgb(0.12, 0.15, 0.2) }
  );

  // Two columns for testing Push Column vs Push Page
  p1.drawRectangle({ x: 48, y: 525, width: 235, height: 110, color: rgb(0.97, 0.98, 0.99) });
  p1.drawText('Cột trái — Thông tin khách hàng', {
    x: 60,
    y: 612,
    size: 11,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Họ tên: Nguyễn Văn An', {
    x: 60,
    y: 590,
    size: 10.5,
    font: regular,
    color: rgb(0.2, 0.24, 0.3),
  });
  p1.drawText('Điện thoại: 0901 234 567', {
    x: 60,
    y: 572,
    size: 10.5,
    font: regular,
    color: rgb(0.2, 0.24, 0.3),
  });
  p1.drawText('Mã số: KH-2026-089 (dữ liệu nhạy cảm)', {
    x: 60,
    y: 554,
    size: 10,
    font: regular,
    color: rgb(0.7, 0.15, 0.15),
  });

  p1.drawRectangle({ x: 312, y: 525, width: 235, height: 110, color: rgb(0.97, 0.98, 0.99) });
  p1.drawText('Cột phải — Ghi chú giao nhận', {
    x: 324,
    y: 612,
    size: 11,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p1.drawText('Địa chỉ: 125 Đường Lê Lợi, Quận 1', {
    x: 324,
    y: 590,
    size: 10.5,
    font: regular,
    color: rgb(0.2, 0.24, 0.3),
  });
  p1.drawText('Thời gian: Trước 17:00 thứ Sáu', {
    x: 324,
    y: 572,
    size: 10.5,
    font: regular,
    color: rgb(0.2, 0.24, 0.3),
  });

  p1.drawText('Khối bên dưới cột trái để thử Đẩy cột', {
    x: 60,
    y: 486,
    size: 11,
    font: serif,
    color: rgb(0.12, 0.15, 0.2),
  });
  p1.drawText('Khối bên dưới cột phải đứng yên khi Đẩy cột', {
    x: 324,
    y: 486,
    size: 11,
    font: serif,
    color: rgb(0.12, 0.15, 0.2),
  });

  p1.drawRectangle({ x: 48, y: 365, width: 499, height: 78, color: rgb(1, 0.98, 0.92) });
  p1.drawText('2. Thử nghiệm Xóa cũ hoàn toàn (True Redact)', {
    x: 62,
    y: 420,
    size: 12,
    font: bold,
    color: rgb(0.55, 0.3, 0.04),
  });
  p1.drawText(
    'Dòng mật mẫu: MA-BI-MAT-998877 — hãy sửa hoặc xóa khối này rồi Xuất sạch.',
    { x: 62, y: 396, size: 10.5, font: regular, color: rgb(0.3, 0.2, 0.08) }
  );
  p1.drawText(
    'Sau đó mở lại file mới và bấm Ctrl+F tìm "998877" sẽ không còn dấu vết nào.',
    { x: 62, y: 378, size: 10, font: regular, color: rgb(0.35, 0.25, 0.1) }
  );

  // Footer
  p1.drawLine({
    start: { x: 48, y: 68 },
    end: { x: 547, y: 68 },
    thickness: 0.75,
    color: rgb(0.8, 0.84, 0.88),
  });
  p1.drawText('Chân trang cố định — Trang 1 / 2 — PDF Offline Editor', {
    x: 48,
    y: 48,
    size: 9.5,
    font: regular,
    color: rgb(0.45, 0.5, 0.58),
  });

  // Page 2
  const p2 = doc.addPage([595.28, 841.89]);
  p2.drawText('PHỤ LỤC — SẮP XẾP TRANG & CHỮ KÝ', {
    x: 48,
    y: 775,
    size: 15,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p2.drawText(
    'Bạn có thể kéo thả thumbnail bên trái để đổi thứ tự trang, xoay trang 90°, hoặc ghép thêm PDF khác.',
    { x: 48, y: 740, size: 11, font: regular, color: rgb(0.15, 0.2, 0.26) }
  );
  p2.drawText(
    'Mở mục Chữ ký để vẽ tay hoặc chụp ảnh chữ ký giấy (tự khử nền trắng thành trong suốt).',
    { x: 48, y: 720, size: 11, font: regular, color: rgb(0.15, 0.2, 0.26) }
  );
  p2.drawText('Đại diện ký xác nhận:', {
    x: 340,
    y: 590,
    size: 11,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  p2.drawLine({
    start: { x: 340, y: 500 },
    end: { x: 520, y: 500 },
    thickness: 0.75,
    color: rgb(0.6, 0.65, 0.72),
  });
  p2.drawText('Chân trang cố định — Trang 2 / 2 — PDF Offline Editor', {
    x: 48,
    y: 48,
    size: 9.5,
    font: regular,
    color: rgb(0.45, 0.5, 0.58),
  });

  return await doc.save();
}
