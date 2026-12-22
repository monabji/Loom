# Loom website

Static product website source for Loom, the agent native LaTeX editor. It contains the landing
page, screenshots, Orbit IX launch film, Getting Started guide, and privacy summary.

## Preview locally

Serve this directory with any static file server. For example:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. The site has no build step or package dependencies.

## Publishing

Production uses [Cloudflare Pages](https://loom-latex.pages.dev/) with direct uploads.
The Pages project is configured by `wrangler.toml` at the repository root: `site` is the static
output, `functions/` holds the Pages Functions, and the `DB` binding points at the
`loom-analytics` D1 database. From the repository root, run:

```sh
npx wrangler pages deploy --branch main
```

The Linux download and source links point to the main
[Loom repository](https://github.com/monabji/Loom). Windows availability is shown as coming
soon until a supported installer is published.

## Analytics

The site counts pageviews and clicks with `site/track.js`. Events go to `/api/event`
(`functions/api/event.js`) and are stored in D1. No cookies, IP addresses, or user-agent
strings are stored; Do Not Track and Global Privacy Control are honored. The dashboard at
[loom-latex.pages.dev/dashboard](https://loom-latex.pages.dev/dashboard) reads aggregates from
`/api/stats` (`functions/api/stats.js`).

Create or update the table with:

```sh
npx wrangler d1 execute loom-analytics --remote --file=./site/analytics-schema.sql
```

The dashboard and `/api/stats` are protected by HTTP Basic auth when a `DASHBOARD_KEY` secret
is set on the Pages project (any username, the key as the password). Set or rotate it with:

```sh
npx wrangler pages secret put DASHBOARD_KEY --project-name loom-latex
```

Without the secret, the dashboard and stats API are public.

The desktop screenshots were captured from Loom's actual workspace in each of its six themes in
both light and dark mode. The sample paper is typeset in a two-column IEEE style, with a Kalman
filter diagram and trajectory plot drawn directly in LaTeX using TikZ and PGFPlots.

## Licensing

Website source follows GPL-3.0-or-later. The Loom name and logo remain subject to
[TRADEMARK.md](TRADEMARK.md). KaTeX font license terms are included in `fonts/KaTeX-LICENSE.txt`.
