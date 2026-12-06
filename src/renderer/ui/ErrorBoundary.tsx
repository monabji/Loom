import { ErrorBoundary, type JSX } from 'solid-js';
import { Icon } from './Icon';

function describe(error: unknown): string {
  if (error instanceof Error) return error.stack || `${error.name}: ${error.message}`;
  try {
    return JSON.stringify(error, null, 2);
  } catch {
    return String(error);
  }
}

/**
 * Last line of defence for rendering failures. Project files, drafts and recovery
 * records live in the service process, so a reload never sacrifices saved work.
 */
export function RecoveryBoundary(props: { children: JSX.Element }) {
  return (
    <ErrorBoundary
      fallback={(error, reset) => {
        const detail = describe(error);
        try {
          sessionStorage.setItem('loom:last-render-error', detail);
        } catch {
          /* Storage may be unavailable; the visible details remain. */
        }
        console.error('Loom renderer error', detail);
        const copy = async () => {
          try {
            await navigator.clipboard.writeText(detail);
          } catch {
            /* The visible details remain available for manual copying. */
          }
        };
        return (
          <div class="recovery-screen">
            <div class="recovery-card" role="alert" aria-labelledby="recovery-title">
              <span class="recovery-mark" aria-hidden="true">
                <Icon name="warning" size={22} />
              </span>
              <h1 id="recovery-title">Loom hit an unexpected error</h1>
              <p>
                Your project files, recovery records and conversation data are kept on this
                computer. Reload the window to recover the workspace.
              </p>
              <div class="button-row">
                <button class="primary-button" onClick={() => location.reload()}>
                  Reload workspace
                </button>
                <button class="secondary-button" onClick={reset}>
                  Try to continue
                </button>
                <button class="text-button" onClick={() => void copy()}>
                  Copy diagnostics
                </button>
              </div>
              <details>
                <summary>Technical details</summary>
                <pre>{detail}</pre>
              </details>
            </div>
          </div>
        );
      }}
    >
      {props.children}
    </ErrorBoundary>
  );
}
