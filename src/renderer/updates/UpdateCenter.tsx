import { createSignal, Show } from 'solid-js';
import { Icon } from '../ui/Icon';
import type { createUpdateWorkspace } from './workspace';
import { APP_VERSION } from '../../version';
import './updates.css';

type UpdateWorkspace = ReturnType<typeof createUpdateWorkspace>;

function checkedLabel(value: number | undefined): string {
  if (!value) return 'Not checked yet';
  return `Checked ${new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))}`;
}

export function UpdatesPanel(props: {
  updates: UpdateWorkspace;
  beforeInstall: () => Promise<boolean>;
}) {
  const [confirming, setConfirming] = createSignal(false);
  const state = () => props.updates.state();
  const install = async () => {
    if (!(await props.beforeInstall())) {
      props.updates.setError(
        'Save your writing and stop the active build or agent request before installing.',
      );
      return;
    }
    setConfirming(false);
    await props.updates.install();
  };
  return (
    <div class="update-center">
      <header class="update-heading">
        <div>
          <h3>Loom {state()?.currentVersion ?? APP_VERSION}</h3>
          <p class="muted">
            Updates are checked from GitHub Releases. Loom never installs one without your
            confirmation.
          </p>
        </div>
        <span class="update-badge" classList={{ ready: state()?.phase === 'ready' }}>
          <Icon
            name={
              state()?.phase === 'ready' || state()?.phase === 'up-to-date' ? 'check' : 'download'
            }
            size={15}
          />
          {state()?.phase === 'unsupported'
            ? 'Manual updates'
            : state()?.phase === 'available'
              ? 'Update available'
              : state()?.phase === 'ready'
                ? 'Ready to install'
                : state()?.phase === 'downloading'
                  ? 'Downloading'
                  : state()?.phase === 'checking'
                    ? 'Checking'
                    : state()?.phase === 'up-to-date'
                      ? 'Up to date'
                      : state()?.phase === 'error'
                        ? 'Check failed'
                        : 'Not checked'}
        </span>
      </header>

      <Show
        when={state()}
        fallback={
          <>
            <p class="muted">Reading update state…</p>
            <Show when={props.updates.error()}>
              <p class="inline-error" role="alert">
                {props.updates.error()}
              </p>
            </Show>
          </>
        }
      >
        {(value) => (
          <>
            <Show when={!value().supported && value().reason}>
              <p class="muted">{value().reason}</p>
            </Show>

            <Show when={value().phase === 'up-to-date'}>
              <div class="update-latest" role="status">
                <Icon name="check" size={18} />
                <span>
                  <strong>You’re on the latest version</strong>
                  <small>
                    Loom {value().currentVersion}
                    {value().latestVersion && value().latestVersion !== value().currentVersion
                      ? ` · latest release ${value().latestVersion}`
                      : ''}
                    {value().checkedAt ? ` · ${checkedLabel(value().checkedAt)}` : ''}
                  </small>
                </span>
              </div>
            </Show>

            <Show when={value().latestVersion && value().phase !== 'up-to-date'}>
              <div class="update-version-row">
                <strong>Latest release {value().latestVersion}</strong>
                <span class="muted">{checkedLabel(value().checkedAt)}</span>
              </div>
            </Show>

            <Show when={value().releaseNotes}>
              <pre class="update-notes">{value().releaseNotes}</pre>
            </Show>

            <Show when={value().phase === 'downloading'}>
              <div class="update-progress" role="status">
                <progress max="100" value={value().progress ?? 0} />
                <span>
                  {Math.round(value().progress ?? 0)}% downloaded
                  {value().total
                    ? ` · ${Math.round((value().transferred ?? 0) / 1024 / 1024)} of ${Math.round(
                        (value().total ?? 0) / 1024 / 1024,
                      )} MB`
                    : ''}
                </span>
              </div>
            </Show>

            <Show when={value().phase === 'ready'}>
              <p class="update-install-note">
                The update has downloaded. Save your work and restart Loom to install it.
              </p>
            </Show>
            <Show when={value().skipped && value().latestVersion}>
              <p class="muted">
                You skipped {value().latestVersion}. It remains available here if you change your
                mind.
              </p>
            </Show>

            <div class="button-row">
              <Show
                when={
                  value().canCheck || value().phase === 'checking' || value().phase === 'up-to-date'
                }
              >
                <button
                  class={
                    value().canDownload || value().canInstall
                      ? 'secondary-button'
                      : 'primary-button'
                  }
                  disabled={
                    props.updates.busy() ||
                    value().phase === 'checking' ||
                    value().phase === 'up-to-date'
                  }
                  onClick={() => void props.updates.check()}
                >
                  {value().phase === 'checking' || props.updates.busy()
                    ? 'Checking…'
                    : value().phase === 'up-to-date'
                      ? 'Latest version installed'
                      : 'Check for updates'}
                </button>
              </Show>
              <Show when={value().canDownload}>
                <button
                  class="primary-button"
                  disabled={props.updates.busy()}
                  onClick={() => void props.updates.download()}
                >
                  Download update
                </button>
              </Show>
              <Show when={value().phase === 'available' && !value().canDownload}>
                <button class="primary-button" onClick={() => void props.updates.openRelease()}>
                  Download from GitHub
                </button>
              </Show>
              <Show when={value().canInstall}>
                <Show
                  when={confirming()}
                  fallback={
                    <button class="primary-button" onClick={() => setConfirming(true)}>
                      Restart and install
                    </button>
                  }
                >
                  <button class="primary-button" onClick={() => void install()}>
                    Confirm restart and install
                  </button>
                  <button class="secondary-button" onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                </Show>
              </Show>
              <Show when={value().phase === 'available' && value().latestVersion}>
                <button class="text-button" onClick={() => void props.updates.skip()}>
                  Skip this version
                </button>
              </Show>
              <button class="text-button" onClick={() => void props.updates.openRelease()}>
                Release page
              </button>
            </div>

            <Show when={props.updates.error()}>
              <p class="inline-error" role="alert">
                {props.updates.error()}
              </p>
            </Show>

            <label class="check-row update-auto">
              <input
                type="checkbox"
                checked={value().autoCheck}
                onChange={(event) => void props.updates.setAutoCheck(event.currentTarget.checked)}
              />
              Check for updates automatically once a day
            </label>
            <p class="help-text">
              {value().supported
                ? 'Updates are downloaded only after you choose Download. Installation replaces the AppImage. Keep a separate copy if you need to roll back.'
                : 'This build checks GitHub Releases for the latest version, but in-app installation is not enabled on this platform yet. Download the release asset for your platform — if one is published for your version — to update manually.'}
            </p>
          </>
        )}
      </Show>
    </div>
  );
}

export function AboutPanel(props: {
  updates: UpdateWorkspace;
  onUpdates: () => void;
  onDiagnostics: () => void;
}) {
  const state = () => props.updates.state();
  return (
    <div class="about-panel">
      <h3>Loom {state()?.currentVersion ?? APP_VERSION}</h3>
      <p class="muted">
        A local-first scientific writing workspace. Your files stay in ordinary folders on your
        computer.
      </p>
      <dl class="about-grid">
        <dt>Platform</dt>
        <dd>{state() ? `${state()!.platform} · ${state()!.arch}` : 'Desktop'}</dd>
        <dt>Electron</dt>
        <dd>{state()?.electron ?? 'Unknown'}</dd>
        <dt>Update channel</dt>
        <dd>Stable · GitHub Releases</dd>
        <dt>License</dt>
        <dd>GPL-3.0-or-later · third-party notices included with packaged builds</dd>
      </dl>
      <div class="button-row">
        <button
          class="secondary-button"
          disabled={state()?.phase === 'up-to-date' || props.updates.busy()}
          onClick={props.onUpdates}
        >
          {props.updates.busy() || state()?.phase === 'checking'
            ? 'Checking…'
            : state()?.phase === 'up-to-date'
              ? `Up to date · v${state()?.currentVersion ?? APP_VERSION}`
              : 'Check for updates'}
        </button>
        <button class="secondary-button" onClick={() => void props.updates.openRelease()}>
          Release notes
        </button>
        <button
          class="secondary-button"
          onClick={() => void window.loom?.openSource('https://github.com/monabji/loom')}
        >
          GitHub repository
        </button>
        <button class="secondary-button" onClick={props.onDiagnostics}>
          Open diagnostics folder
        </button>
      </div>
      <p class="help-text">
        Loom has no account, telemetry, or crash upload. Local crash logs and recovery data stay in
        your application data folder.
      </p>
      <p class="help-text">
        Built with Electron, SolidJS, CodeMirror 6, Yjs, PDF.js and SQLite. Agent connections use
        the authentication and permissions of OpenCode or Codex.
      </p>
    </div>
  );
}
