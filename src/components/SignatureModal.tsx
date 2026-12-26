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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/30 p-0 sm:p-4 anim-fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[16px] sm:rounded-[16px] bg-white shadow-[0_16px_48px_rgba(17,24,39,0.2)] pb-[env(safe-area-inset-bottom)] sm:pb-0 anim-slide-up sm:anim-scale-in"
      >
        <div className="flex shrink-0 items-center justify-between px-5 py-3.5 border-b border-black/[0.06]">
          <h3 className="text-[15px] lg:text-[14px] font-semibold text-[#111827]">
            Chữ ký & con dấu offline
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-[32px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] hover:text-[#111827] transition-colors cursor-pointer"
            aria-label="Đóng"
            title="Đóng"
          >
            <X className="h-[22px] w-[22px] lg:h-[18px] lg:w-[18px]" strokeWidth={1.75} />
          </button>
        </div>

        <div className="shrink-0 px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 rounded-[8px] bg-[#F4F5F7] p-1">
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
                className={`flex min-h-[40px] lg:min-h-[34px] items-center justify-center gap-1.5 rounded-[6px] px-2 text-[13px] lg:text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  tab === t.id
                    ? 'bg-white text-[#2563EB] shadow-[0_1px_2px_rgba(17,24,39,0.08)]'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <t.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.short}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'draw' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] text-[#4B5563]">Mực:</span>
                  <button
                    type="button"
                    onClick={() => setInkColor('blue')}
                    className={`min-h-[36px] lg:min-h-[30px] rounded-[8px] px-2.5 text-[13px] lg:text-[12px] font-medium transition-colors cursor-pointer ${
                      inkColor === 'blue'
                        ? 'bg-[#EFF6FF] text-[#2563EB]'
                        : 'bg-[#F4F5F7] text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Xanh bút bi
                  </button>
                  <button
                    type="button"
                    onClick={() => setInkColor('black')}
                    className={`min-h-[36px] lg:min-h-[30px] rounded-[8px] px-2.5 text-[13px] lg:text-[12px] font-medium transition-colors cursor-pointer ${
                      inkColor === 'black'
                        ? 'bg-[#111827] text-white'
                        : 'bg-[#F4F5F7] text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    Đen
                  </button>
                </div>
                <button
                  type="button"
                  onClick={clearDraw}
                  className="min-h-[36px] lg:min-h-0 px-2 text-[13px] lg:text-[12px] font-medium text-[#4B5563] underline hover:text-[#111827] cursor-pointer"
                >
                  Xóa nét
                </button>
              </div>

              <div className="overflow-hidden rounded-[10px] ring-1 ring-black/10 bg-[repeating-conic-gradient(#F9FAFB_0%_25%,#F3F4F6_0%_50%)_50%_/_16px_16px]">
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
                className="h-[44px] lg:h-[36px] w-full rounded-[8px] bg-[#F4F5F7] px-3 text-[16px] lg:text-[13px] text-[#111827] placeholder-[#4B5563] border border-transparent focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveDrawn(false)}
                  className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#F4F5F7] px-3.5 text-[14px] lg:text-[13px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
                >
                  Lưu vào máy
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveDrawn(true)}
                  className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#2563EB] px-4 text-[14px] lg:text-[13px] font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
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
                  className="flex w-full flex-col items-center justify-center rounded-[12px] border border-dashed border-black/20 bg-[#F4F5F7]/60 py-10 px-4 text-center hover:border-[#2563EB] hover:bg-[#EFF6FF]/40 transition-colors cursor-pointer"
                >
                  <Upload className="h-6 w-6 text-[#4B5563]" strokeWidth={1.75} />
                  <span className="mt-2.5 text-[14px] lg:text-[13px] font-medium text-[#111827]">
                    Chọn ảnh chữ ký chụp từ giấy
                  </span>
                  <span className="mt-1 text-[12px] text-[#4B5563]">
                    Tự động lọc bỏ nền giấy trắng/xám thành nền trong suốt
                  </span>
                </button>
              ) : (
                <>
                  <div className="flex h-44 items-center justify-center overflow-hidden rounded-[10px] ring-1 ring-black/10 bg-[repeating-conic-gradient(#F9FAFB_0%_25%,#E5E7EB_0%_50%)_50%_/_16px_16px] p-3">
                    <img
                      src={photoPreview.dataUrl}
                      alt="Chữ ký đã khử nền"
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="space-y-3">
                    <label className="block">
                      <div className="flex justify-between text-[12px] text-[#4B5563]">
                        <span>Độ khử nền giấy</span>
                        <span className="font-mono tabular-nums text-[#111827]">{threshold}</span>
                      </div>
                      <input
                        type="range"
                        min={110}
                        max={245}
                        value={threshold}
                        onChange={(e) => setThreshold(parseInt(e.target.value, 10))}
                        className="mt-2 h-2 w-full accent-[#2563EB] cursor-pointer"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInkColor('blue')}
                          className={`min-h-[36px] lg:min-h-[30px] rounded-[8px] px-2.5 text-[13px] lg:text-[12px] font-medium cursor-pointer ${
                            inkColor === 'blue'
                              ? 'bg-[#EFF6FF] text-[#2563EB]'
                              : 'bg-[#F4F5F7] text-[#4B5563]'
                          }`}
                        >
                          Mực xanh
                        </button>
                        <button
                          type="button"
                          onClick={() => setInkColor('black')}
                          className={`min-h-[36px] lg:min-h-[30px] rounded-[8px] px-2.5 text-[13px] lg:text-[12px] font-medium cursor-pointer ${
                            inkColor === 'black'
                              ? 'bg-[#111827] text-white'
                              : 'bg-[#F4F5F7] text-[#4B5563]'
                          }`}
                        >
                          Mực đen
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-[13px] lg:text-[12px] font-medium text-[#4B5563] underline hover:text-[#111827] cursor-pointer"
                      >
                        Đổi ảnh khác
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleSavePhoto(false)}
                      className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#F4F5F7] px-3.5 text-[14px] lg:text-[13px] font-medium text-[#111827] hover:bg-[#E5E7EB] transition-colors cursor-pointer"
                    >
                      Lưu vào máy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSavePhoto(true)}
                      className="min-h-[44px] lg:min-h-[38px] rounded-[8px] bg-[#2563EB] px-4 text-[14px] lg:text-[13px] font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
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
                <p className="py-8 text-center text-[13px] text-[#4B5563]">
                  Chưa có chữ ký nào được lưu trên trình duyệt này. Dữ liệu lưu cục bộ qua
                  IndexedDB, không gửi đi đâu.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 max-h-64 overflow-y-auto thin-scroll">
                  {saved.map((item) => (
                    <div
                      key={item.id}
                      className="group rounded-[10px] bg-[#F4F5F7]/70 p-2 hover:bg-[#EFF6FF] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onInsertSignature(item);
                          onClose();
                        }}
                        className="flex h-20 w-full items-center justify-center rounded-[6px] bg-white p-1.5 shadow-[0_1px_2px_rgba(17,24,39,0.06)] cursor-pointer"
                      >
                        <img
                          src={item.dataUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="max-h-full max-w-full object-contain"
                        />
                      </button>
                      <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                        <span className="truncate text-[12px] font-medium text-[#111827]">
                          {item.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteSaved(item.id)}
                          className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-[6px] text-[#4B5563] hover:bg-red-50 hover:text-[#DC2626] transition-colors cursor-pointer"
                          title="Xóa chữ ký"
                          aria-label="Xóa chữ ký"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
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
