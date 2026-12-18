import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { App } from '@/app/App';
import { requestPersistentStorage } from '@/db/db';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Resume or mark research that was running when the app was last closed.
// (Loaded on demand so the AI SDK stays out of the first paint.)
void import('@/ai/jobs').then((m) => m.initJobRunner());
// Ask the browser not to evict the library under storage pressure.
void requestPersistentStorage();

if (import.meta.env.DEV) {
  // Dev helpers for manual testing and screenshots: window.__urnd.seed() / .reset()
  void import('@/dev/seed').then((m) => m.exposeDevHelpers());
}
