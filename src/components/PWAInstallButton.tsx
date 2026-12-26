import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'desktop' | 'mobile-menu';
  onAction?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'desktop',
  onAction,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;
  if (!isInstallable && !isIOS) return null;

  const handleClick = () => {
    if (isInstallable) {
      void install();
      onAction?.();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'mobile-menu' ? (
        <button
          type="button"
          onClick={handleClick}
          className="flex min-h-[48px] w-full items-center gap-3 rounded-[8px] px-3 text-[15px] font-medium text-[#111827] hover:bg-[#F4F5F7] active:bg-[#E5E7EB] transition-colors cursor-pointer"
        >
          <Download className="h-[22px] w-[22px] shrink-0 text-[#4B5563]" strokeWidth={1.75} />
          <span>{isInstallable ? 'Cài app offline' : 'Cài app trên iPhone'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="flex h-[36px] items-center gap-1.5 rounded-[8px] px-2.5 text-[13px] font-medium text-[#4B5563] transition-colors duration-150 hover:bg-[#F4F5F7] hover:text-[#111827] active:bg-[#E5E7EB] whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          title={
            isInstallable
              ? 'Cài đặt ứng dụng để dùng offline'
              : 'Hướng dẫn thêm ứng dụng vào Màn hình chính iPhone / iPad'
          }
          aria-label="Cài app"
        >
          <Download className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
          <span className="hidden xl:inline">Cài app</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 anim-fade-in"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[16px] bg-white p-5 shadow-[0_12px_36px_rgba(17,24,39,0.18)] anim-scale-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#111827]">
                Cài đặt lên iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[8px] text-[#4B5563] hover:bg-[#F4F5F7] cursor-pointer"
                aria-label="Đóng"
                title="Đóng"
              >
                <X className="h-[22px] w-[22px]" strokeWidth={1.75} />
              </button>
            </div>
            <p className="mt-3 text-[14px] leading-relaxed text-[#4B5563]">
              1. Nhấn nút <strong className="text-[#111827]">Chia sẻ (Share)</strong> trên thanh
              công cụ Safari.
              <br />
              2. Cuộn xuống chọn{' '}
              <strong className="text-[#111827]">Thêm vào Màn hình chính</strong>.
            </p>
            <button
              type="button"
              onClick={() => {
                setShowIOSGuide(false);
                onAction?.();
              }}
              className="mt-5 min-h-[44px] w-full rounded-[8px] bg-[#2563EB] py-2.5 text-[14px] font-medium text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] lg:bottom-4 left-3 z-40 flex max-w-[calc(100vw-24px)] items-center gap-2 rounded-[8px] bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-900 shadow-[0_4px_14px_rgba(17,24,39,0.12)] anim-fade-in">
      <WifiOff className="h-4 w-4 shrink-0" strokeWidth={1.75} />
      <span>Đang offline — chạy từ bộ nhớ cục bộ</span>
    </div>
  );
};
