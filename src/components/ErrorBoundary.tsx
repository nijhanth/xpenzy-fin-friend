import React from 'react';
import { getOnline } from '@/lib/connectivity';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Last line of defence against a white screen.
 *
 * Any render crash (bad cached data, a stale JS chunk after a deploy, an
 * offline-only code path) used to unmount the whole app and leave a blank
 * white page with no way out except force-closing. This boundary always
 * shows a plain message with a working Retry, using inline styles only so
 * it still renders even if the app CSS failed to load.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, message: error instanceof Error ? error.message : String(error ?? '') };
  }

  componentDidCatch(error: unknown) {
    console.error('[Xpenzy] App crashed, showing recovery screen:', error);
  }

  private retry = () => {
    this.setState({ hasError: false, message: '' });
  };

  private reload = async () => {
    // A stale cached bundle after a deploy can keep crashing on reload
    // (old shell + old assets served by the service worker). When online,
    // drop the app-shell caches and unregister the worker first so the
    // reload fetches the current build. User data lives in localStorage /
    // Supabase, not Cache Storage, so nothing of theirs is removed.
    try {
      if (getOnline() && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if (getOnline() && 'serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((registration) => registration.unregister()));
      }
    } catch {
      // Best effort only; reload regardless.
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const offline = !getOnline();
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 24,
          textAlign: 'center',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          background: '#ffffff',
          color: '#111827',
        }}
      >
        <div style={{ fontSize: 40 }} aria-hidden="true">🌿</div>
        <h1 style={{ fontSize: 22, margin: 0 }}>Xpenzy</h1>
        <p style={{ margin: 0, maxWidth: 340, lineHeight: 1.5, color: '#374151' }}>
          {offline
            ? 'You are offline. Your last saved data is on this device — tap Retry, or reconnect to the internet and reload.'
            : 'Something went wrong while opening the app. Tap Retry, or reload the app.'}
        </p>
        {this.state.message ? (
          <p style={{ margin: 0, maxWidth: 340, fontSize: 12, lineHeight: 1.4, color: '#6b7280', wordBreak: 'break-word' }}>
            {this.state.message}
          </p>
        ) : null}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={this.retry}
            style={{
              minHeight: 48,
              padding: '0 22px',
              borderRadius: 999,
              border: 'none',
              background: '#047857',
              color: '#ffffff',
              fontSize: 16,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Retry
          </button>
          <button
            type="button"
            onClick={this.reload}
            style={{
              minHeight: 48,
              padding: '0 22px',
              borderRadius: 999,
              border: '1px solid #d1d5db',
              background: '#ffffff',
              color: '#111827',
              fontSize: 16,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
