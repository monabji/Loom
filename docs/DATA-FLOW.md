# Data flow and network destinations

Applies to Loom 0.2.1 (December 2026). This is the operational version of [TRUST.md](TRUST.md):
every destination, what it receives, when, and how to stop it. There is no in-app global offline
switch; individual features are manual, and a firewall or network namespace is the only complete
stop.

## External destinations

| Destination and exact origin                                                                                                                | Data sent                                                                                                                        | When                                                                       | How to disable                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| GitHub updater feed: `https://github.com/monabji/loom/releases.atom`, `.../releases/latest`, `.../releases/download/<tag>/latest-linux.yml` | HTTP headers including `x-user-staging-id` (the random UUID from `.updaterId`), user agent, repository path. No manuscript data. | Automatic check 10 s after launch and at most once per 24 h; manual Check. | Settings → Updates: uncheck automatic checks. Do not press Check.      |
| GitHub API: `https://api.github.com/repos/monabji/loom/releases/latest`                                                                     | `Accept`, `X-GitHub-Api-Version`, `User-Agent: Loom-Update-Checker`; repository path. No updater UUID, no project data.          | Only in builds that cannot self-update, when checking.                     | Same as above.                                                         |
| GitHub asset hosts: `https://objects.githubusercontent.com` or `https://release-assets.githubusercontent.com`                               | AppImage bytes. It may see standard HTTP headers and the download URL.                                                           | Only after you press Download and confirm.                                 | Do not download. Use the release page manually if you prefer.          |
| arXiv: `https://export.arxiv.org/api/query`                                                                                                 | Search words or arXiv identifier; `User-Agent: Loom/0.1 literature search`. No project files.                                    | When you search arXiv.                                                     | Do not use arXiv search.                                               |
| Crossref: `https://api.crossref.org/works/...` and `https://api.crossref.org/works?query.bibliographic=...`                                 | Title or DOI query; `Accept: application/json`; `User-Agent: Loom-LaTeX-Editor/0.2 (metadata lookup; no telemetry)`.             | When you press Look up with Crossref or DOI.                               | Do not press Look up.                                                  |
| OpenAlex: `https://api.openalex.org/works/...` and `https://api.openalex.org/works?search=...`                                              | Title or DOI query; `Accept: application/json`; Loom user agent.                                                                 | When you press Look up with OpenAlex.                                      | Do not press Look up.                                                  |
| Better BibTeX local JSON-RPC: `http://127.0.0.1:23119/better-bibtex/json-rpc`                                                               | `item.search` query and a JSON-RPC envelope. Loopback only.                                                                      | When you press Look up with Better BibTeX.                                 | Do not use Better BibTeX lookup; close Zotero.                         |
| Zotero local API: `http://localhost:23119/api/users/0/items/top`                                                                            | Search query `q`, `limit=50`, `format=json`, `include=data,bibtex`; `Zotero-API-Version: 3`. Loopback only.                      | When you search Zotero.                                                    | Do not use Zotero search; close Zotero.                                |
| Agent provider: configured in OpenCode or Codex, not fixed by Loom                                                                          | Prompt, selected/attached file contents, images, diagnostic context, conversation excerpts and whatever the agent reads itself.  | When you send an agent request.                                            | Disconnect the agent, do not send, or run the harness with no network. |
| Git remote: the HTTPS or SSH URL in the repository's Git configuration                                                                      | Repository objects, refs, commits; credentials are handled by Git's own helper or SSH agent.                                     | When you clone, fetch, pull or push.                                       | Do not use Git network actions.                                        |
| External links: any `https:` URL you click                                                                                                  | The URL only. The system browser then sends its own requests.                                                                    | When you click a release, provider, TeX, TexLab or record link.            | Do not click external links.                                           |
| DNS resolver                                                                                                                                | Hostnames for the destinations above.                                                                                            | Any request above.                                                         | Firewall or network namespace.                                         |

Loom does not contact advertising, analytics, crash-reporting, account, payment or remote-config
services. Apart from the destinations above, the source contains documentation and release-page
URLs that are handed to the system browser only after a click; there are no other automatic
application origins. The GitHub API path is used only by the check-only fallback; a packaged
AppImage uses `electron-updater`, which requests the release feed and `latest-linux.yml` from
`github.com`.

## What each request contains

### Update checks

In a packaged AppImage, `electron-updater` performs the automatic check ten seconds after startup
when `autoCheck` is true, then no more than once every 24 hours. A manual **Check** runs when the
updater is idle. The updater writes `.updaterId` in `userData` and sends it as
`x-user-staging-id`; the value is a random UUID, not a hardware or account identifier. Loom does
not use staged rollouts, so it has no functional effect, but GitHub sees it. Delete the file to
rotate it.

The updater verifies the SHA-512 value in `latest-linux.yml` before installing. Download and
install are separate user actions. The fallback check to `api.github.com` sends no updater UUID
and cannot install an update.

### arXiv

The request is a GET with either `id_list` (an arXiv identifier) or `search_query` (words joined
with `AND`), plus `max_results=30`. Loom rate-limits searches to one every three seconds, aborts
after 18 seconds, refuses redirects, and rejects responses larger than 2 MiB. There is no API key.

### Crossref, OpenAlex and DOI

A DOI lookup with the DOI provider is sent to `api.crossref.org`. Crossref and OpenAlex accept a
title/DOI query and return up to eight records. Requests carry a Loom user agent, abort after 20
seconds and refuse redirects. The query is the only project-derived data sent; no files or
abstracts are uploaded.

### Zotero and Better BibTeX

Zotero search queries the local API on `localhost:23119`; it requires Zotero's “Allow other
applications on this computer to communicate with Zotero” setting. The query and up to 50 items
stay on the loopback interface. **Copy CSL-JSON for Better BibTeX** writes to the clipboard; it
does not contact Zotero's sync servers.

### Agent requests

Loom builds the prompt and sends it through the external harness. It can include the paper name,
the author request, a selected passage, attached/imported file contents, images, build diagnostics
and a bounded public conversation handoff. The agent can then read project files within its own
permissions and send them to its model provider. That provider, its endpoint and its retention
policy are chosen in OpenCode or Codex, not by Loom. Typical origins include `api.openai.com`,
`api.anthropic.com`, `openrouter.ai`, `generativelanguage.googleapis.com` or a local model server;
this list is illustrative, not exhaustive.

Codex runs its tool sandbox with network access disabled by default. That restricts shell/tool
egress, not the model API call needed to answer. OpenCode starts a loopback server on a random
`127.0.0.1` port with a random password. Loom can also attach to an existing OpenCode server, but
only on a loopback address. Loom does not proxy or store provider credentials.

### Git

Loom invokes the installed `git` binary with argument arrays, not a shell. Clone, fetch, pull and
push contact the URL configured in the repository. Authentication is whatever Git already uses:
credential helper, SSH agent or token. Loom does not read or store those credentials.

## Local-only endpoints

| Endpoint                                | Purpose                                                                                      | Lifetime                                    |
| --------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `http://127.0.0.1:<random>/mcp`         | Loom's MCP tool server for the agent: project structure, file lists, diagnostics, save/move. | While an agent is connected.                |
| `http://127.0.0.1:<random>`             | OpenCode server started by Loom, protected by a random password.                             | While OpenCode is connected.                |
| `http://localhost:23119/...`            | Zotero local API.                                                                            | While Zotero is running and search is used. |
| `ws://127.0.0.1:5173`                   | Vite renderer hot reload.                                                                    | Development builds only.                    |
| IndexedDB, local storage, SQLite, files | Recovery journals, preferences, checkpoints, crash log.                                      | Until you delete application data.          |

These loopback services are not reachable from another machine by default. They still carry
manuscript data, so a local process running as your user can query them while they are open.

## How to run with no egress

1. Open **Settings → Updates**, uncheck automatic checks and do not press Check or Download.
2. Do not use arXiv, Crossref, OpenAlex, DOI or Zotero search.
3. Disconnect OpenCode and Codex; do not send an agent request.
4. Do not use Git clone, fetch, pull or push.
5. Block the application at the OS firewall, or run it in a network namespace:

   ```sh
   firejail --net=none ./Loom-<version>.AppImage
   ```

   If the AppImage cannot start under the sandbox, extract it and run the unpacked binary under
   the same restriction. Editing, local builds and export should still work.

There is no supported “offline mode” switch in 0.2.1. If you need one, treat it as a feature
request, not a hidden setting. The update check can happen before you reach the preference if the
app starts with automatic checks enabled, so a firewall is the reliable control.

## Verify on the wire

```sh
# List listening and connected sockets while Loom is open.
ss -tupn | rg -i 'loom|electron'

# Trace DNS and TCP for one scenario, then inspect the log.
strace -f -e trace=network -o /tmp/loom-net.log ./Loom-<version>.AppImage
```

Compare what you see with the table. Hostnames can resolve to CDN addresses that change; judge by
the hostname and the request path, not by a fixed IP. TLS hides content, not the destination,
timing or approximate size. See [TRUST.md](TRUST.md) for the source-grep checks and the threat
model.
