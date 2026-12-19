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

The site uses relative paths and can be hosted from the repository root with GitHub Pages or any
static host. The Linux download and source links point to the main [Loom repository](https://github.com/monabji/Loom).
Windows availability is shown as coming soon until a supported installer is published.

The desktop screenshots were captured from Loom's actual workspace in each of its six themes in
both light and dark mode. The sample paper is typeset in a two-column IEEE style, with a Kalman
filter diagram and trajectory plot drawn directly in LaTeX using TikZ and PGFPlots.

## Licensing

Website source follows GPL-3.0-or-later. The Loom name and logo remain subject to
[TRADEMARK.md](TRADEMARK.md). KaTeX font license terms are included in `fonts/KaTeX-LICENSE.txt`.
