# Loom website

A dependency-free static site for Loom: one HTML file, one CSS file, and the
existing brand assets and product screenshots. No build step, no JavaScript,
no analytics.

## Cheapest way to put it online

**Hosting: $0.** This site is plain static files, so it fits the free tier of
Cloudflare Pages (unlimited requests and bandwidth for static assets, 500
builds/month, 20,000 files) or GitHub Pages (1 GB published site, ~100 GB/month
soft bandwidth limit). A free subdomain also costs nothing:
`monabji.github.io/Loom` or a `*.pages.dev` address.

**Domain: about $10/year if you want `loom.something`.** As of 18 December 2026:

| Domain        | Status (RDAP check) | Typical price                                                         | Verdict                                                   |
| ------------- | ------------------- | --------------------------------------------------------------------- | --------------------------------------------------------- |
| `loom.com`    | Taken since 1997    | —                                                                     | The video company. Not for sale.                          |
| `loom.dev`    | Taken               | —                                                                     |                                                           |
| `loom.app`    | Taken               | —                                                                     |                                                           |
| `loom.io`     | Taken               | —                                                                     |                                                           |
| `loom.page`   | **Not registered**  | ~$10.20/yr at Cloudflare, $10.81/yr at Porkbun, same price every year | **Recommended.** Short, credible, flat renewal.           |
| `loom.site`   | Not registered      | ~$1–3 first year, then $15–34/yr to renew                             | Cheap today, expensive tomorrow; `.site` reads as spammy. |
| `loom.online` | Not registered      | ~$1 first year, then $15–29/yr to renew                               | Same renewal trap as `.site`.                             |

`.page` wins on total cost of ownership: the first year and every renewal are
the same ~$10, with no promo-price cliff. Availability above was checked via
RDAP on 18 December 2026; a name can still be listed as premium by a registrar,
so confirm the price at checkout before deciding.

Total running cost with `loom.page` on Cloudflare Pages: **about $10/year**,
the domain only. With no custom domain at all: **$0/year**.

## Deploy

### Cloudflare Pages (recommended for `loom.page`)

1. Register `loom.page` at Cloudflare Registrar (or Porkbun) and confirm the
   printed renewal price matches the table above.
2. In the Cloudflare dashboard: Workers & Pages → Create → Pages → Upload
   assets, and upload the contents of this `site/` folder (not the folder
   itself). Framework preset: None. Build command: (empty). Output directory:
   `/`.
3. Custom domains → add `loom.page`. If the domain is also at Cloudflare,
   DNS is added automatically; otherwise add the CNAME it shows you at your
   registrar.
4. HTTPS is issued automatically. Done.

Alternatively connect the GitHub repo and set the root directory to `site/`
so every push to `main` redeploys:

```
Framework preset: None
Build command: (leave empty)
Build output directory: site
```

### GitHub Pages (no extra account)

1. Push this repo with `site/` committed.
2. Settings → Pages → Source: GitHub Actions, and either use the workflow in
   `.github/workflows/pages.yml` (added with this site) or deploy the branch:
   choose the `main` branch and the `/site` folder isn't selectable, so the
   Actions workflow is the reliable path.
3. For a custom domain, add it under Settings → Pages → Custom domain and
   point DNS at GitHub as documented there.

### Any static host / your own server

Serve the `site/` directory as the document root of any static file server
(Caddy, nginx, S3 + CloudFront, Netlify, Vercel — all work with zero build).

## Editing the site

- Copy lives in `index.html`; styles in `styles.css`. There is no build step.
- Screenshots in `assets/` come from `design/screenshots/site/` (regenerate
  them there, then copy). The Open Graph card `assets/og-workspace.jpg` is a
  1200×630 crop of `docs/assets/workspace.png`.
- Logo files are copies of `design/brand/loom-logo-*.svg` (project trademarks,
  see `../TRADEMARK.md`); the font is the bundled `Manrope-variable.ttf` with
  `Manrope-OFL.txt` keeping its OFL terms alongside.
- Release links point at the GitHub releases page, so they never go stale.
  The version in the terminal snippet (`0.3.0`) should be bumped per release.

## Preview locally

```sh
cd site
python3 -m http.server 8000
# open http://localhost:8000
```
