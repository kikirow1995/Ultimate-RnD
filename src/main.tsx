import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { App } from '@/app/App';
import { runStartupTasks } from '@/app/startup';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void runStartupTasks();

if (import.meta.env.DEV) {
  // Dev helpers for manual testing and screenshots: window.__urnd.seed() / .reset()
  void import('@/dev/seed').then((m) => m.exposeDevHelpers());
}
