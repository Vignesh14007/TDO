import React from 'react';
import { Button } from './Button';

interface State {
  hasError: boolean;
}

/** Remove every TDO key (token, cached user, settings) so a bad cached value can't crash the next load. */
function clearTdoStorage() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('tdo_'))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage unavailable: reloading is all we can do.
  }
}

/**
 * Last line of defence: an uncaught render error shows a recovery screen instead of a white page.
 * Details go to the console only; users never see a stack trace.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('Unhandled error in TDO', error, info.componentStack);
  }

  private reload = () => {
    window.location.reload();
  };

  private resetAndSignIn = () => {
    clearTdoStorage();
    window.location.hash = '';
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <main className="min-h-screen bg-day-ground text-day-ink font-sans flex items-center justify-center p-6">
        <div
          role="alert"
          className="w-full max-w-sm bg-day-surface border border-day-line rounded-container p-6 flex flex-col gap-4"
        >
          <h1 className="font-display text-day-lg font-bold">Something went wrong.</h1>
          <p className="text-day-sm text-day-muted">
            Reload to try again. If that doesn't help, reset TDO on this device and sign in again. Your tasks are saved
            on the server.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button onClick={this.reload}>Reload</Button>
            <Button variant="secondary" onClick={this.resetAndSignIn}>
              Reset and sign in again
            </Button>
          </div>
        </div>
      </main>
    );
  }
}
