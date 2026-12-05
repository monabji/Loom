/**
 * GitHub-hosted Linux runners cannot use Electron's setuid sandbox. Local runs
 * keep the sandbox; CI opts out explicitly with LOOM_E2E_NO_SANDBOX=1.
 */
export const chromiumSandbox = process.env.LOOM_E2E_NO_SANDBOX !== '1';
