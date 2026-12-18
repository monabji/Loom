# Loom launch page

Open [index.html](index.html) directly or build a standalone copy with Node from the repository root.

```sh
node website/build.mjs
node website/check.mjs
```

The build checks local links and copies the page to `website/dist/`. The test uses the repository Playwright dependency and an installed Chromium. Set `CHROMIUM_PATH` to use another local Chromium executable. Set `AXE_PATH` to a local copy of `axe-core/axe.min.js` to also run accessibility checks with the page and film dialog open. The tests intercept requests locally, need no server and write screenshots to `artifacts/launch-review/`.

The page links to the current [GitHub release](https://github.com/monabji/Loom/releases/latest). Check the asset names, architecture and [installation steps](../README.md) again before making the site public. It includes no analytics, external embeds or remote fonts. The desktop app has its own [data flows](../docs/DATA-FLOW.md).

## Assets

- [Brand](../design/brand) and [workspace screenshots](../docs/assets) come from this repository. The [trademark policy](../TRADEMARK.md) applies.
- The 22-second WebM and three stills come from the supplied Orbit IV launch film. The local media copy is 1280 × 720 VP9 with Opus audio. The square WebP stills use frames at 4.36, 4.91 and 6.32 seconds. Keep the [film and figure credits](assets/credits.txt) with copies. The original editing project stays outside the site.
- Manrope is supplied with its [OFL](assets/OFL.txt). The math type is KaTeX Main from the locked KaTeX package, with the [KaTeX license](assets/KaTeX-LICENSE.txt).

The automated checks cover layout, local resources, still and screenshot controls, the skip link, keyboard playback, Escape and focus return. They cannot certify accessibility or video codec support across browsers.
