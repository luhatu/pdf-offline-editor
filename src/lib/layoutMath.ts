import type {
  Block,
  FontFamilyId,
  LayoutWarning,
  MoveMode,
  PageModel,
  Rect,
  SnapGuide,
} from '../types/pdf';

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`;
}

export function rectsIntersect(a: Rect, b: Rect, tolerance = 0.5): boolean {
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

export function horizontalOverlapRatio(a: Rect, b: Rect): number {
  const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  if (overlap <= 0) return 0;
  const minW = Math.min(a.width, b.width);
  if (minW <= 0) return 0;
  return overlap / minW;
}

export function unionRects(rects: Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) };
}

export function clampRect(r: Rect, pageW: number, pageH: number): Rect {
  const width = Math.max(8, Math.min(r.width, pageW));
  const height = Math.max(6, Math.min(r.height, pageH));
  const x = Math.max(0, Math.min(r.x, pageW - width));
  const y = Math.max(0, Math.min(r.y, pageH - height));
  return { x, y, width, height };
}

export function mapPdfFontToFamily(fontName: string | undefined): {
  family: FontFamilyId;
  bold: boolean;
  italic: boolean;
  warning?: string;
} {
  if (!fontName) {
    return { family: 'noto-sans', bold: false, italic: false };
  }
  const clean = fontName.replace(/^[A-Z]{6}\+/, '');
  const lower = clean.toLowerCase();
  const isSubset = /^[A-Z]{6}\+/.test(fontName);
  const bold = /bold|black|heavy|semibold|demi|med|bd\b|-b\b/.test(lower);
  const italic = /italic|oblique|slant|-i\b|it\b/.test(lower);

  let family: FontFamilyId = 'noto-sans';
  if (/mono|courier|consolas|menlo|code|typewriter|fixed/.test(lower)) {
    family = 'jetbrains-mono';
  } else if (/times|serif|garamond|georgia|cambria|palatino|mincho|tinos|liberationserif|ptserif|book/.test(lower)) {
    family = 'noto-serif';
  }

  let warning: string | undefined;
  if (isSubset && !/noto|arial|times|helvetica|calibri|roboto|inter|courier|liberation/.test(lower)) {
    warning = `Font gốc "${clean}" là font rút gọn, đã thay bằng font tiếng Việt gần nhất.`;
  }

  return { family, bold, italic, warning };
}

export function cssFontFamily(id?: FontFamilyId): string {
  switch (id) {
    case 'noto-serif':
      return '"Noto Serif", Georgia, serif';
    case 'jetbrains-mono':
      return '"JetBrains Mono", ui-monospace, monospace';
    default:
      return '"Noto Sans", system-ui, sans-serif';
  }
}

export function fontFamilyLabel(id?: FontFamilyId): string {
  switch (id) {
    case 'noto-serif':
      return 'Noto Serif (có chân)';
    case 'jetbrains-mono':
      return 'JetBrains Mono (cách đều)';
    default:
      return 'Noto Sans (không chân)';
  }
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToRgbNorm(hex?: string): [number, number, number] {
  if (!hex) return [1, 1, 1];
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [1, 1, 1];
}

/**
 * Sample the dominant (mode) background color along a thin ring just outside `rectPx`.
 * Quantizes channels to buckets of 8 so JPEG/anti-alias noise groups together cleanly.
 */
export function sampleBorderBackgroundColor(
  ctx: CanvasRenderingContext2D,
  rectPx: { x: number; y: number; width: number; height: number },
  canvasW: number,
  canvasH: number
): string {
  const pad = 3;
  const x0 = Math.max(0, Math.floor(rectPx.x - pad));
  const y0 = Math.max(0, Math.floor(rectPx.y - pad));
  const x1 = Math.min(canvasW - 1, Math.ceil(rectPx.x + rectPx.width + pad));
  const y1 = Math.min(canvasH - 1, Math.ceil(rectPx.y + rectPx.height + pad));
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(x0, y0, w, h).data;
  } catch {
    return '#ffffff';
  }

  const counts = new Map<string, { count: number; r: number; g: number; b: number }>();
  const samplePixel = (lx: number, ly: number) => {
    if (lx < 0 || ly < 0 || lx >= w || ly >= h) return;
    const idx = (ly * w + lx) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const qr = Math.round(r / 8) * 8;
    const qg = Math.round(g / 8) * 8;
    const qb = Math.round(b / 8) * 8;
    const key = `${qr},${qg},${qb}`;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
      existing.r += r;
      existing.g += g;
      existing.b += b;
    } else {
      counts.set(key, { count: 1, r, g, b });
    }
  };

  for (let lx = 0; lx < w; lx += 2) {
    samplePixel(lx, 0);
    samplePixel(lx, Math.min(h - 1, 1));
    samplePixel(lx, h - 1);
    samplePixel(lx, Math.max(0, h - 2));
  }
  for (let ly = 0; ly < h; ly += 2) {
    samplePixel(0, ly);
    samplePixel(Math.min(w - 1, 1), ly);
    samplePixel(w - 1, ly);
    samplePixel(Math.max(0, w - 2), ly);
  }

  let best: { count: number; r: number; g: number; b: number } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) {
      best = entry;
    }
  }
  if (!best) return '#ffffff';
  return rgbToHex(best.r / best.count, best.g / best.count, best.b / best.count);
}

export function isPositionOnlyBlock(b: Block): boolean {
  if (b.origin !== 'extracted' || b.type !== 'text' || !b.originalRect) return false;
  if (b.hidden || !b.modified || b.contentModified) return false;
  if ((b.text ?? '') !== (b.originalText ?? '')) return false;
  return (
    Math.abs(b.rect.width - b.originalRect.width) < 0.75 &&
    Math.abs(b.rect.height - b.originalRect.height) < 0.75
  );
}

/**
 * Push other blocks vertically when a block moves or resizes downward/upward.
 * Respects locked blocks, headerLockY, and footerLockY barriers.
 * Preserves contentModified=false on untouched extracted blocks so their original
 * PDF font, line breaks, and size remain intact.
 */
export function applyVerticalPush(
  blocks: Block[],
  anchorBlockId: string,
  oldBottom: number,
  newBottom: number,
  anchorRect: Rect,
  mode: MoveMode,
  footerLockY: number | null,
  pageHeight: number
): { blocks: Block[]; hitBarrier: boolean } {
  const deltaY = newBottom - oldBottom;
  if (mode === 'only' || Math.abs(deltaY) < 0.25) {
    return { blocks, hitBarrier: false };
  }

  const limitBottom = footerLockY ?? pageHeight;
  let hitBarrier = false;

  const updated = blocks.map((b) => {
    if (b.id === anchorBlockId || b.hidden || b.locked) return b;
    // Only affect blocks whose top started below (or near) the old bottom
    if (b.rect.y < oldBottom - 4) return b;
    if (mode === 'push-column' && horizontalOverlapRatio(anchorRect, b.rect) < 0.3) {
      return b;
    }
    const nextY = Math.max(anchorRect.y + anchorRect.height + 2, b.rect.y + deltaY);
    if (nextY + b.rect.height > limitBottom) {
      hitBarrier = true;
    }
    return {
      ...b,
      rect: { ...b.rect, y: Math.max(0, nextY) },
      modified: b.origin === 'extracted' ? true : b.modified,
      needsRedaction: b.origin === 'extracted' ? true : b.needsRedaction,
    };
  });

  return { blocks: updated, hitBarrier };
}

export function computeSnapGuides(
  movingRect: Rect,
  otherBlocks: Block[],
  pageW: number,
  pageH: number,
  threshold = 4
): { snappedRect: Rect; guides: SnapGuide[] } {
  const guides: SnapGuide[] = [];
  let x = movingRect.x;
  let y = movingRect.y;

  const xTargets = [0, pageW / 2, pageW];
  const yTargets = [0, pageH / 2, pageH];

  for (const b of otherBlocks) {
    if (b.hidden) continue;
    xTargets.push(b.rect.x, b.rect.x + b.rect.width / 2, b.rect.x + b.rect.width);
    yTargets.push(b.rect.y, b.rect.y + b.rect.height / 2, b.rect.y + b.rect.height);
  }

  let bestDx = threshold + 1;
  let bestGuideX: number | null = null;
  const moveXs = [
    { offset: 0, val: movingRect.x },
    { offset: movingRect.width / 2, val: movingRect.x + movingRect.width / 2 },
    { offset: movingRect.width, val: movingRect.x + movingRect.width },
  ];
  for (const mx of moveXs) {
    for (const tx of xTargets) {
      const diff = Math.abs(mx.val - tx);
      if (diff < bestDx) {
        bestDx = diff;
        x = tx - mx.offset;
        bestGuideX = tx;
      }
    }
  }
  if (bestGuideX !== null && bestDx <= threshold) {
    guides.push({ axis: 'x', position: bestGuideX });
  } else {
    x = movingRect.x;
  }

  let bestDy = threshold + 1;
  let bestGuideY: number | null = null;
  const moveYs = [
    { offset: 0, val: movingRect.y },
    { offset: movingRect.height / 2, val: movingRect.y + movingRect.height / 2 },
    { offset: movingRect.height, val: movingRect.y + movingRect.height },
  ];
  for (const my of moveYs) {
    for (const ty of yTargets) {
      const diff = Math.abs(my.val - ty);
      if (diff < bestDy) {
        bestDy = diff;
        y = ty - my.offset;
        bestGuideY = ty;
      }
    }
  }
  if (bestGuideY !== null && bestDy <= threshold) {
    guides.push({ axis: 'y', position: bestGuideY });
  } else {
    y = movingRect.y;
  }

  return {
    snappedRect: { ...movingRect, x, y },
    guides,
  };
}

/**
 * Simple canvas-based word wrapper using browser font metrics so on-screen preview
 * and auto-shrink/grow calculations accurately match Vietnamese glyph widths.
 */
export function wrapTextLines(
  text: string,
  maxWidthPt: number,
  fontFamily: string,
  fontSize: number,
  bold: boolean,
  italic: boolean
): string[] {
  if (typeof document === 'undefined') {
    return text.split('\n');
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return text.split('\n');

  const style = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontSize}px ${fontFamily}`;
  ctx.font = style;

  const usableW = Math.max(12, maxWidthPt - 2);
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const lines: string[] = [];

  for (const p of paragraphs) {
    if (p.trim() === '') {
      lines.push('');
      continue;
    }
    const words = p.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width <= usableW || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function measureTextBlockFit(block: Block): {
  fits: boolean;
  neededHeight: number;
  suggestedFontSize: number;
  lines: string[];
} {
  const text = block.text ?? '';
  const baseSize = block.fontSize ?? 11;
  const lineHeight = block.lineHeight ?? 1.28;
  const font = cssFontFamily(block.fontFamily);
  const bold = !!block.bold;
  const italic = !!block.italic;

  const lines = wrapTextLines(text, block.rect.width, font, baseSize, bold, italic);
  const neededHeight = Math.max(baseSize * lineHeight, lines.length * baseSize * lineHeight + 2);
  if (neededHeight <= block.rect.height + 1.5) {
    return { fits: true, neededHeight, suggestedFontSize: baseSize, lines };
  }

  // Try shrinking down to 60% of current size or minFontSize
  const minSize = block.minFontSize ?? Math.max(6, Math.round(baseSize * 0.6 * 2) / 2);
  let testSize = baseSize - 0.5;
  while (testSize >= minSize) {
    const testLines = wrapTextLines(text, block.rect.width, font, testSize, bold, italic);
    const h = testLines.length * testSize * lineHeight + 2;
    if (h <= block.rect.height + 1.5) {
      return { fits: false, neededHeight, suggestedFontSize: testSize, lines: testLines };
    }
    testSize -= 0.5;
  }

  return { fits: false, neededHeight, suggestedFontSize: minSize, lines };
}

export function detectPageWarnings(page: PageModel): LayoutWarning[] {
  const warnings: LayoutWarning[] = [];
  const visible = page.blocks.filter((b) => !b.hidden);

  for (let i = 0; i < visible.length; i++) {
    const b = visible[i];
    if (b.fontWarning && b.modified) {
      warnings.push({ blockId: b.id, kind: 'font-missing', message: b.fontWarning });
    }
    if (
      b.rect.x < -1 ||
      b.rect.y < -1 ||
      b.rect.x + b.rect.width > page.widthPt + 1 ||
      b.rect.y + b.rect.height > page.heightPt + 1
    ) {
      warnings.push({
        blockId: b.id,
        kind: 'page-overflow',
        message: 'Khối vượt ra ngoài lề trang.',
      });
    }
    if (page.footerLockY !== null && !b.locked && b.rect.y + b.rect.height > page.footerLockY + 1) {
      warnings.push({
        blockId: b.id,
        kind: 'footer-collision',
        message: 'Khối chạm vào vùng chân trang đang khóa.',
      });
    }
    if (b.type === 'text' && b.modified && b.overflowPolicy === 'warn') {
      const fit = measureTextBlockFit(b);
      if (!fit.fits) {
        warnings.push({
          blockId: b.id,
          kind: 'text-overflow',
          message: 'Nội dung chữ vượt quá chiều cao khung.',
        });
      }
    }
    for (let j = i + 1; j < visible.length; j++) {
      const c = visible[j];
      if (!b.modified && !c.modified) continue;
      if (b.type === 'rect' || c.type === 'rect') continue;
      if (rectsIntersect(b.rect, c.rect, 2)) {
        warnings.push({
          blockId: b.id,
          kind: 'overlap',
          message: 'Có khối bị chồng lấn với khối khác.',
        });
        break;
      }
    }
  }
  return warnings;
}

export function normalizeRotation(deg: number): number {
  const n = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  return n;
}
