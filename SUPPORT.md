# Support

Loom is maintained by volunteers. Response times depend on who is available.

## Questions and ideas

Use [GitHub Discussions](https://github.com/monabji/Loom/discussions) for setup help, workflow questions, ideas that are not yet a bug report and show-and-tell posts.

## Connecting Codex or OpenCode

When launched from the desktop, Loom checks the inherited PATH first, then common local install locations, including `~/.opencode/bin` for OpenCode and `~/.local/bin` for both agents. If your CLI lives elsewhere, use **Agent connections → Runtime → Binary path** and enter the absolute executable path reported by `command -v codex` or `command -v opencode`. Leave it blank for automatic detection.

Loom checks the local API, not a release number. An unknown version alone does not block a connection. For a sign-in warning, run `codex login` or `opencode auth login` in your terminal, then reconnect. If the handshake fails, verify that the chosen binary supports `codex app-server --help` or `opencode serve --help`. Loom does not install, downgrade or reconfigure your CLI to connect.

## Bug reports

Open a [bug report](https://github.com/monabji/Loom/issues/new?template=bug_report.yml) with a synthetic reproduction, your operating system and version, the Loom version and the relevant TeX or agent version. For Windows installer or SmartScreen reports, add the Windows version, antivirus product and detection name, and the installer SHA-256. Remove private manuscript content, credentials and personal logs.

## Feature requests

Open a [feature request](https://github.com/monabji/Loom/issues/new?template=feature_request.yml). Describe the task you are trying to complete, not only the control you want added. Check [ROADMAP.md](ROADMAP.md) first.

## Security

Do not report vulnerabilities in a public issue. Follow [SECURITY.md](SECURITY.md).

## What is not supported

- Recovering files that were never saved or checkpointed.
- Debugging a modified build from an unknown source.
- Sharing licenses, accounts or credentials for OpenCode, Codex, Zotero or TeX distributions.
- Private one-to-one support.
