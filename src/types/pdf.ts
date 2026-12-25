export type FontFamilyId = 'noto-sans' | 'noto-serif' | 'jetbrains-mono';

export type TextAlign = 'left' | 'center' | 'right';

export type BackgroundMode = 'transparent' | 'auto' | 'solid';

export type OverflowPolicy = 'shrink' | 'grow-push' | 'warn';

export type MoveMode = 'only' | 'push-column' | 'push-page';

export type PageKind = 'text' | 'scan' | 'mixed';

export type BlockType = 'text' | 'image-patch' | 'image' | 'rect';

export type ToolId =
  | 'select'
  | 'text-add'
  | 'cut-image'
  | 'eyedropper'
  | 'redact-box'
  | 'rect-add';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RegionSelection {
  rect: Rect;
  fillColor: string;
}

export interface TextLineMeta {
  text: string;
  rect: Rect;
  fontSize: number;
}

export interface Block {
  id: string;
  type: BlockType;
  origin: 'extracted' | 'user';
  rect: Rect;
  originalRect?: Rect;
  zIndex: number;
  locked: boolean;
  hidden: boolean;
  /** Whether this block's original position should be permanently scrubbed in clean export */
  needsRedaction: boolean;
  /** Optional explicit background fill at originalRect when block is moved or cut */
  fillHoleColor?: string;
  /** Whether original block position or content was modified */
  modified: boolean;
  /** Whether text, style, background, or dimensions were edited (false when only pushed/moved) */
  contentModified?: boolean;

  // Text properties
  text?: string;
  originalText?: string;
  originalFontName?: string;
  fontWarning?: string;
  fontFamily?: FontFamilyId;
  fontSize?: number;
  minFontSize?: number;
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  textAlign?: TextAlign;
  lineHeight?: number;
  backgroundMode?: BackgroundMode;
  backgroundColor?: string;
  overflowPolicy?: OverflowPolicy;
  linesMeta?: TextLineMeta[];

  // Image / patch properties
  assetId?: string;
  opacity?: number;

  // Shape / rect properties
  strokeColor?: string;
  strokeWidth?: number;
}

export interface RedactionZone {
  id: string;
  rect: Rect;
  fillColor: string;
  sourceBlockId?: string;
  enabled: boolean;
  label?: string;
}

export interface PageModel {
  id: string;
  /** Reference into source PDF byte registry */
  sourceId: string;
  sourcePageIndex: number;
  sourceFileName: string;
  widthPt: number;
  heightPt: number;
  /** Original rotation reported by PDF (0/90/180/270) */
  baseRotation: number;
  /** Additional rotation applied by user (0/90/180/270) */
  addedRotation: number;
  kind: PageKind;
  charCount: number;
  hasLargeImage: boolean;
  headerLockY: number | null;
  footerLockY: number | null;
  blocks: Block[];
  redactions: RedactionZone[];
  blocksLoaded: boolean;
  thumbnailUrl?: string;
}

export interface AssetEntry {
  id: string;
  mimeType: 'image/png' | 'image/jpeg';
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
}

export interface SourceDocumentInfo {
  id: string;
  name: string;
  pageCount: number;
  sizeBytes: number;
  hasSignaturesWarning: boolean;
  hasFormWarning: boolean;
  isEncrypted?: boolean;
}

export interface RecentDocumentMeta {
  id: string;
  title: string;
  pageCount: number;
  updatedAt: number;
  sizeBytes: number;
  isEncrypted: boolean;
}

export interface SavedDocumentRecord {
  id: string;
  title: string;
  updatedAt: number;
  sources: Array<{ info: SourceDocumentInfo; bytes: Uint8Array }>;
  pages: PageModel[];
  assets: Record<string, AssetEntry>;
}

export interface DocumentProject {
  id: string;
  title: string;
  sources: SourceDocumentInfo[];
  pages: PageModel[];
  assets: Record<string, AssetEntry>;
  skipPersist?: boolean;
}

export interface ExportOptions {
  mode: 'overlay' | 'clean';
  stripMetadata: boolean;
  redactMarginPt: number;
  redactImagesOnClean: boolean;
  redactLinesOnClean: boolean;
  fileName: string;
}

export interface SignatureItem {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number;
}

export interface LayoutWarning {
  blockId: string;
  kind: 'overlap' | 'page-overflow' | 'footer-collision' | 'font-missing' | 'text-overflow';
  message: string;
}
