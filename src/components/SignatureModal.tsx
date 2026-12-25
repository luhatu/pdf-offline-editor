import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Trash2, Upload, X } from 'lucide-react';
import type { SignatureItem } from '../types/pdf';
import {
  deleteSignatureItem,
  loadSavedSignatures,
  processSignaturePhoto,
  saveSignatureItem,
} from '../lib/storage';
import { makeId } from '../lib/layoutMath';

interface SignatureModalProps {
  onClose: () => void;
  onInsertSignature: (sig: SignatureItem) => void;
}

export const SignatureModal: React.FC<SignatureModalProps> = ({
  onClose,
  onInsertSignature,
}) => {
  const [tab, setTab] = useState<'saved' | 'draw' | 'upload'>('draw');
  const [saved, setSaved] = useState<SignatureItem[]>([]);
  const [inkColor, setInkColor] = useState<'blue' | 'black'>('blue');
  const [threshold, setThreshold] = useState(210);
  const [photoSrc, setPhotoSrc] = useState<HTMLImageElement | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [sigName, setSigName] = useState('');

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    loadSavedSignatures().then(setSaved);
  }, []);

  useEffect(() => {
    if (photoSrc) {
      setPhotoPreview(processSignaturePhoto(photoSrc, threshold, inkColor));
    }
  }, [photoSrc, threshold, inkColor]);

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    drawingRef.current = true;
    lastPtRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const r = c.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;

    ctx.strokeStyle = inkColor === 'blue' ? '#1034a6' : '#111827';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(x, y);
    ctx.stroke();

    lastPtRef.current = { x, y };
  };

  const endDraw = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearDraw = () => {
    const c = drawCanvasRef.current;
    if (!c) return;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
  };

  const handleSaveDrawn = async (insertNow: boolean) => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const dataUrl = c.toDataURL('image/png');
    const item: SignatureItem = {
      id: makeId('sig'),
      name: sigName.trim() || `Chữ ký ${saved.length + 1}`,
      dataUrl,
      width: c.width,
      height: c.height,
      createdAt: Date.now(),
    };
    const next = await saveSignatureItem(item);
    setSaved(next);
    setSigName('');
    clearDraw();
    if (insertNow) {
      onInsertSignature(item);
      onClose();
    } else {
      setTab('saved');
    }
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setPhotoSrc(img);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleSavePhoto = async (insertNow: boolean) => {
    if (!photoPreview) return;
    const item: SignatureItem = {
      id: makeId('sig'),
      name: sigName.trim() || `Chữ ký ảnh ${saved.length + 1}`,
      dataUrl: photoPreview.dataUrl,
      width: photoPreview.width,
      height: photoPreview.height,
      createdAt: Date.now(),
    };
    const next = await saveSignatureItem(item);
    setSaved(next);
    setSigName('');
    if (insertNow) {
      onInsertSignature(item);
      onClose();
    } else {
      setTab('saved');
    }
  };

  const handleDeleteSaved = async (id: string) => {
    const next = await deleteSignatureItem(id);
    setSaved(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-3 sm:p-4">
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Chữ ký & con dấu offline</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 px-4 sm:px-5 pt-3">
          <div className="grid grid-cols-3 gap-1 rounded-md bg-slate-100 p-1">
            {(
              [
                { id: 'draw', label: 'Vẽ tay', short: 'Vẽ tay', icon: PenTool },
                { id: 'upload', label: 'Tải ảnh (khử nền)', short: 'Tải ảnh', icon: Upload },
                { id: 'saved', label: `Đã lưu (${saved.length})`, short: `Đã lưu (${saved.length})`, icon: Eraser },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center justify-center gap-1 sm:gap-1.5 rounded px-1.5 sm:px-2 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  tab === t.id ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <t.icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.short}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'draw' && (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600">Màu mực:</span>
                  <button
                    type="button"
                    onClick={() => setInkColor('blue')}
                    className={`rounded border px-2 py-1 text-xs cursor-pointer ${
                      inkColor === 'blue'
                        ? 'border-blue-700 bg-blue-50 text-blue-800 font-medium'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Xanh bút bi
                  </button>
                  <button
                    type="button"
                    onClick={() => setInkColor('black')}
                    className={`rounded border px-2 py-1 text-xs cursor-pointer ${
                      inkColor === 'black'
                        ? 'border-slate-900 bg-slate-100 text-slate-900 font-medium'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    Đen
                  </button>
                </div>
                <button
                  type="button"
                  onClick={clearDraw}
                  className="text-xs text-slate-500 underline hover:text-slate-900 cursor-pointer"
                >
                  Xóa nét vẽ
                </button>
              </div>

              <div className="overflow-hidden rounded-md border border-slate-300 bg-[repeating-conic-gradient(#f8fafc_0%_25%,#f1f5f9_0%_50%)_50%_/_16px_16px]">
                <canvas
                  ref={drawCanvasRef}
                  width={468}
                  height={170}
                  onPointerDown={startDraw}
                  onPointerMove={moveDraw}
                  onPointerUp={endDraw}
                  onPointerLeave={endDraw}
                  className="block w-full cursor-crosshair touch-none"
                />
              </div>

              <input
                type="text"
                placeholder="Tên gợi nhớ (ví dụ: Chữ ký chính)"
                value={sigName}
                onChange={(e) => setSigName(e.target.value)}
                className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveDrawn(false)}
                  className="rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Lưu vào máy
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveDrawn(true)}
                  className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                >
                  Lưu & chèn vào trang
                </button>
              </div>
            </>
          )}

          {tab === 'upload' && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoFile}
                className="hidden"
              />
              {!photoPreview ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 py-10 text-center hover:border-blue-500 cursor-pointer"
                >
                  <Upload className="h-6 w-6 text-slate-400" />
                  <span className="mt-2 text-xs font-medium text-slate-700">
                    Chọn ảnh chữ ký chụp từ giấy
                  </span>
                  <span className="mt-1 text-[11px] text-slate-500">
                    Tự động lọc bỏ nền giấy trắng/xám thành nền trong suốt
                  </span>
                </button>
              ) : (
                <>
                  <div className="flex h-44 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-[repeating-conic-gradient(#f8fafc_0%_25%,#e2e8f0_0%_50%)_50%_/_16px_16px] p-3">
                    <img
                      src={photoPreview.dataUrl}
                      alt="Chữ ký đã khử nền"
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block">
                      <div className="flex justify-between text-[11px] text-slate-600">
                        <span>Độ khử nền giấy</span>
                        <span className="font-mono tabular-nums">{threshold}</span>
                      </div>
                      <input
                        type="range"
                        min={110}
                        max={245}
                        value={threshold}
                        onChange={(e) => setThreshold(parseInt(e.target.value, 10))}
                        className="mt-1 w-full accent-blue-700"
                      />
                    </label>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setInkColor('blue')}
                          className={`rounded border px-2 py-1 text-xs cursor-pointer ${
                            inkColor === 'blue' ? 'border-blue-700 bg-blue-50 text-blue-800' : 'border-slate-200'
                          }`}
                        >
                          Mực xanh
                        </button>
                        <button
                          type="button"
                          onClick={() => setInkColor('black')}
                          className={`rounded border px-2 py-1 text-xs cursor-pointer ${
                            inkColor === 'black' ? 'border-slate-900 bg-slate-100' : 'border-slate-200'
                          }`}
                        >
                          Mực đen
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs text-slate-500 underline cursor-pointer"
                      >
                        Đổi ảnh khác
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleSavePhoto(false)}
                      className="rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Lưu vào máy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSavePhoto(true)}
                      className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                    >
                      Lưu & chèn vào trang
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {tab === 'saved' && (
            <>
              {saved.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Chưa có chữ ký nào được lưu trên trình duyệt này. Dữ liệu lưu cục bộ qua
                  IndexedDB, không gửi đi đâu.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 max-h-64 overflow-y-auto thin-scroll">
                  {saved.map((item) => (
                    <div
                      key={item.id}
                      className="group rounded-md border border-slate-200 p-2 hover:border-blue-500"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onInsertSignature(item);
                          onClose();
                        }}
                        className="flex h-20 w-full items-center justify-center rounded bg-[repeating-conic-gradient(#f8fafc_0%_25%,#f1f5f9_0%_50%)_50%_/_12px_12px] p-1 cursor-pointer"
                      >
                        <img
                          src={item.dataUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="max-h-full max-w-full object-contain"
                        />
                      </button>
                      <div className="mt-1.5 flex items-center justify-between gap-1">
                        <span className="truncate text-[11px] font-medium text-slate-700">
                          {item.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSaved(item.id)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Xóa chữ ký"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
