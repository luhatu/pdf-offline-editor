import { get, set } from 'idb-keyval';
import type { SignatureItem } from '../types/pdf';

const SIGNATURES_KEY = 'pdfkhoi_signatures_v1';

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
