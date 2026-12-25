import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('pdfkhoi:offline-ready'));
    },
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('pdfkhoi:update-ready'));
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
