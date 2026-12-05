/**
 * Shared credential-path policy for agent permissions, paper tools and source export.
 * Matching is segment-aware so ordinary names such as `environment.tex` or
 * `credentials.tex` are not mistaken for secrets.
 */
const sensitiveDirectories = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.azure',
  '.gnupg',
  '.opencode',
  '.codex',
  'credentials',
  'secrets',
]);

const sensitiveNames = new Set([
  '.env',
  '.envrc',
  '.npmrc',
  '.netrc',
  '.pypirc',
  '.git-credentials',
  'credentials.json',
  'secrets.json',
]);

const allowedEnvNames = new Set(['.env.example', '.env.sample', '.env.template']);
const allowedEnvSuffix = /\.env\.(?:example|sample|template)$/;
const envFile = /\.env(?:\..+)?$/;
const dotfileSuffixes = ['.envrc', '.npmrc', '.netrc', '.pypirc', '.git-credentials'];
const privateKeyName = /^id_(?:rsa|ed25519|ecdsa|dsa)(?:\..*)?$/;
const serviceAccountName = /service[-_]account.*\.json$/;
const sensitiveExtension = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx)$/;

/** True when any path segment names a credential file or secret directory. */
export function isSensitivePath(path: string): boolean {
  return path
    .split(/[\\/]+/)
    .filter(Boolean)
    .some((raw) => {
      const segment = raw.toLowerCase();
      if (sensitiveDirectories.has(segment)) return true;
      if (allowedEnvNames.has(segment) || allowedEnvSuffix.test(segment)) return false;
      if (sensitiveNames.has(segment)) return true;
      if (envFile.test(segment)) return true;
      if (dotfileSuffixes.some((suffix) => segment.endsWith(suffix))) return true;
      if (privateKeyName.test(segment)) return true;
      if (serviceAccountName.test(segment)) return true;
      if (sensitiveExtension.test(segment)) return true;
      return false;
    });
}

const sensitivePathPatterns = [
  '.env',
  '*.env',
  '*.env.*',
  '*/.env',
  '*.envrc',
  '*/.envrc',
  '.npmrc',
  '*.npmrc',
  '*/.npmrc',
  '.netrc',
  '*.netrc',
  '*/.netrc',
  '.pypirc',
  '*.pypirc',
  '*/.pypirc',
  '.git-credentials',
  '*.git-credentials',
  '*/.git-credentials',
  'id_rsa',
  'id_rsa.*',
  '*/id_rsa',
  '*/id_rsa.*',
  'id_ed25519',
  'id_ed25519.*',
  '*/id_ed25519',
  '*/id_ed25519.*',
  'id_ecdsa',
  'id_ecdsa.*',
  '*/id_ecdsa',
  '*/id_ecdsa.*',
  'id_dsa',
  'id_dsa.*',
  '*/id_dsa',
  '*/id_dsa.*',
  '.git',
  '.git/*',
  '*/.git',
  '*/.git/*',
  '.ssh',
  '.ssh/*',
  '*/.ssh',
  '*/.ssh/*',
  '.aws',
  '.aws/*',
  '*/.aws',
  '*/.aws/*',
  '.azure',
  '.azure/*',
  '*/.azure',
  '*/.azure/*',
  '.gnupg',
  '.gnupg/*',
  '*/.gnupg',
  '*/.gnupg/*',
  '.opencode',
  '.opencode/*',
  '*/.opencode',
  '*/.opencode/*',
  '.codex',
  '.codex/*',
  '*/.codex',
  '*/.codex/*',
  'credentials',
  'credentials/*',
  '*/credentials',
  '*/credentials/*',
  'secrets',
  'secrets/*',
  '*/secrets',
  '*/secrets/*',
  'credentials.json',
  '*/credentials.json',
  'secrets.json',
  '*/secrets.json',
  '*service-account*.json',
  '*service_account*.json',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  '*.jks',
  '*.keystore',
  '*.kdbx',
];
const allowPatterns = ['*.env.example', '*.env.sample', '*.env.template'];

/**
 * Permission patterns for OpenCode. `*` also matches `/`, so suffix patterns
 * cover nested project paths. Keep allow patterns after deny patterns: the last
 * matching rule wins. OpenCode pattern matching is case-sensitive on non-Windows
 * platforms, so include the upper-case form of every literal rule as well.
 */
export const sensitivePathGlobs: readonly string[] = Object.freeze([
  ...new Set(sensitivePathPatterns.flatMap((pattern) => [pattern, pattern.toUpperCase()])),
]);

/** Explicit template files that may be read or edited despite the env deny rules. */
export const sensitiveAllowGlobs: readonly string[] = Object.freeze([
  ...new Set(allowPatterns.flatMap((pattern) => [pattern, pattern.toUpperCase()])),
]);
