# A Quiet Sudoku

A quiet sudoku for the phone. Free, no ads, no accounts, no analytics.
Static web app; works offline after the first load.

## Play

GitHub Pages URL: `https://mistourr-app.github.io/a-quiet-sudoku/`

- Version: 1.0.0
- Build: a2c5e8e27e
- Design system: Quiet Grid 0.4.4

## Run locally

```bash
python -m http.server 8080
# http://127.0.0.1:8080/
```

## Notes

- Vanilla HTML/CSS/ES modules; no runtime dependencies.
- PWA: manifest + service worker; ambient track is cached at runtime, not precached.
- Fonts: Inter and JetBrains Mono (SIL OFL).
- Ambient music: **"Ana" provided by mobygratis.** See [CREDITS.md](CREDITS.md).

This repository contains only the production build (`dist` contents), not the
studio workspace or the paused project.
