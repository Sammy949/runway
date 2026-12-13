# Submission images

| File | Size | Use |
| --- | --- | --- |
| `primitive-database.png` | 3200×1800 | The form's "How does your app use the primitive?" upload: how Netlify Database powers Runway |
| `cover-16x9.png` | 3200×1800 | Showcase cover, social card |
| `thumb-a.png`, `thumb-b.png`, `thumb-c.png` | 1920×1080 | YouTube thumbnail options (A is the one for the demo video), from `src/thumb.html` at 1.5x of 1280×720, one variant per body class `a`, `b`, `c` |

Both are rendered from `src/*.html` at 2x (1600×900 CSS pixels). The product crops in `src/` are screenshots of the
production sample report, so every number in them is real output for the synthetic sample team.

To re-render: open `src/<name>.html` in a browser at a 1600×900 viewport with device scale 2 and screenshot the page.
