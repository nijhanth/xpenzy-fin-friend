import React from 'react';
import { getOnline } from '@/lib/connectivity';

interface ErrorBoundaryState {
  hasError: boolean;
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
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[Xpenzy] App crashed, showing recovery screen:', error);
  }

  private retry = () => {
    this.setState({ hasError: false });
  };

  private reload = () => {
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
