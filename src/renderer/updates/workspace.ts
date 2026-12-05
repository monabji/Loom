import { createSignal, onCleanup, onMount } from 'solid-js';
import type { UpdateCommand, UpdateResult, UpdateState } from '../../contracts/update';

export function createUpdateWorkspace() {
  const [state, setState] = createSignal<UpdateState | null>(null);
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const request = async (command: UpdateCommand): Promise<UpdateResult | undefined> => {
    if (!window.loom) {
      setError('Updates require the desktop app.');
      return undefined;
    }
    setBusy(true);
    try {
      const result = await window.loom.update(command);
      if (result.ok) {
        setState(result.value);
        setError('');
      } else setError(result.error.message);
      return result;
    } catch {
      setError('The update service is unavailable. Retry.');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  onMount(() => {
    void request({ type: 'status' });
    const unsubscribe = window.loom?.onUpdateEvent?.((next) => {
      setState(next);
      if (next.error) setError(next.error);
      else if (next.phase !== 'error') setError('');
    });
    onCleanup(() => unsubscribe?.());
  });
  return {
    state,
    error,
    setError,
    busy,
    check: () => request({ type: 'check' }),
    download: () => request({ type: 'download' }),
    install: () => request({ type: 'install' }),
    skip: () => request({ type: 'skip' }),
    setAutoCheck: (enabled: boolean) => request({ type: 'set-auto-check', enabled }),
    openRelease: () => request({ type: 'open-release' }),
    refresh: () => request({ type: 'status' }),
  };
}
