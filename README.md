# personal-portfolio-website

Nikolai Prosjanykov's portfolio: data science and analytics engineering.

A static site with no build step: `index.html`, `style.css` and `script.js`, with fonts from Google Fonts (Archivo and Newsreader).

- The hero figure (canvas) animates ledger entries into a scatter plot and fits a least-squares line computed in the browser. Hover or tap a point to see its residual, or press Resample to draw a new sample.
- Selected work entries expand to show problem, approach and result.
- Light and dark themes follow the visitor's system setting, and the animation respects reduced-motion preferences.

To preview locally, open `index.html` in a browser, or run `python -m http.server` in this folder.

Earlier versions of the site are in git history and `htmlbackups/`.
