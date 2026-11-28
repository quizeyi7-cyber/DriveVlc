import React from 'react';
import { createRoot, Root } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __DRIVEVLC_MOUNTED__?: boolean;
    __DRIVEVLC_ROOT__?: Root;
    __showBootError?: (msg: string) => void;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMsg: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      errorMsg: error instanceof Error ? error.message : 'Unexpected player error',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#06080e] text-[#f8fafc] flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md rounded-2xl bg-[#0d121d] border border-white/15 p-6 shadow-2xl space-y-3">
            <h1 className="text-base font-extrabold text-white">DriveVLC Recovery</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {this.state.errorMsg || 'A cached state conflict occurred.'}
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  if ('caches' in window) {
                    const keys = await caches.keys();
                    await Promise.all(keys.map((k) => caches.delete(k)));
                  }
                  if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map((r) => r.unregister()));
                  }
                } catch (_) {}
                window.location.reload();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#ff7a00] text-white font-bold text-xs"
            >
              Reset Cache &amp; Reload Player
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const container = document.getElementById('root');
if (container && !window.__DRIVEVLC_ROOT__) {
  try {
    window.__DRIVEVLC_ROOT__ = createRoot(container);
    window.__DRIVEVLC_ROOT__.render(
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    );
    window.__DRIVEVLC_MOUNTED__ = true;
  } catch (err) {
    if (window.__showBootError) {
      window.__showBootError(err instanceof Error ? err.message : 'Failed to mount player');
    }
  }
}
