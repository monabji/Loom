import { render } from 'solid-js/web';
import { Workspace } from './workspace/Workspace';
import { RecoveryBoundary } from './ui/ErrorBoundary';
import './ui/tokens.css';
import './ui/error-boundary.css';
import './workspace/workspace.css';
import './appearance/appearance.css';

render(
  () => (
    <RecoveryBoundary>
      <Workspace />
    </RecoveryBoundary>
  ),
  document.getElementById('root')!,
);
