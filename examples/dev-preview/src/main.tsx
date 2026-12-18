import React from 'react';
import { createRoot } from 'react-dom/client';
import { PreviewWorkbench } from './PreviewWorkbench';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <PreviewWorkbench />
    </React.StrictMode>
  );
}
