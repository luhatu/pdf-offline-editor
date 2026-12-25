import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Load local Vietnamese fonts cleanly relative to the HTML document (works on dev & GitHub Pages subpaths)
const LOCAL_FONTS: Array<[string, string, string, string]> = [
  ['Noto Sans', './fonts/NotoSans-Regular.ttf', '400', 'normal'],
  ['Noto Sans', './fonts/NotoSans-Italic.ttf', '400', 'italic'],
  ['Noto Sans', './fonts/NotoSans-Bold.ttf', '700', 'normal'],
  ['Noto Sans', './fonts/NotoSans-BoldItalic.ttf', '700', 'italic'],
  ['Noto Serif', './fonts/NotoSerif-Regular.ttf', '400', 'normal'],
  ['Noto Serif', './fonts/NotoSerif-Italic.ttf', '400', 'italic'],
  ['Noto Serif', './fonts/NotoSerif-Bold.ttf', '700', 'normal'],
  ['Noto Serif', './fonts/NotoSerif-BoldItalic.ttf', '700', 'italic'],
  ['JetBrains Mono', './fonts/JetBrainsMono-Regular.ttf', '400', 'normal'],
  ['JetBrains Mono', './fonts/JetBrainsMono-Italic.ttf', '400', 'italic'],
  ['JetBrains Mono', './fonts/JetBrainsMono-Bold.ttf', '700', 'normal'],
  ['JetBrains Mono', './fonts/JetBrainsMono-BoldItalic.ttf', '700', 'italic'],
];

if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
  for (const [family, url, weight, style] of LOCAL_FONTS) {
    const face = new FontFace(family, `url(${url})`, { weight, style, display: 'swap' });
    face
      .load()
      .then((loaded) => {
        document.fonts.add(loaded);
      })
      .catch(() => {
        // Ignore font fetch failure and fall back to system font gracefully
      });
  }
}

if (import.meta.env.PROD) {
  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        window.dispatchEvent(new CustomEvent('pdfkhoi:offline-ready'));
      },
      onNeedRefresh() {
        window.dispatchEvent(new CustomEvent('pdfkhoi:update-ready'));
      },
    });
  } catch {
    // Ignore SW registration error on unsupported/private contexts
  }
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[#eef0f3] p-6">
          <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-slate-900 shadow-sm">
            <h1 className="text-sm font-semibold text-red-700">Đã xảy ra lỗi hiển thị</h1>
            <p className="mt-2 font-mono text-xs text-slate-600 break-words">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Tải lại trang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}
