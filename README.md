# personal-portfolio-website

Nikolai Prosjanykov's portfolio: data science and analytics engineering.

A static site with no build step: `index.html`, `style.css` and `script.js`, with fonts from Google Fonts (Archivo, Newsreader and IBM Plex Mono).

- **Loading screen:** a database fills up while the page loads. It shows once per browser session and can be skipped.
- **Hero:** a typed SQL query reveals the name. The canvas figure turns ledger entries into a scatter plot and fits a least-squares line in the browser. Hover a point to see its residual, or press Resample.
- **Selected work:** filter by tool, and expand a row for the problem, approach and result. The income statement dashboard is rebuilt in HTML/SVG with a FY22/FY21 toggle, a revenue-to-net-income waterfall and a seven-year trend.
- **Pipeline:** an animated diagram of records moving through five stations, with failed tie-outs diverted to an exception queue. It pauses when off screen.
- **SQL console:** real SQL ([AlaSQL](https://github.com/AlaSQL/alasql), bundled in `vendor/`) runs on a synthetic sales-tax dataset generated in the browser, with saved queries such as a three-way rate check.
- **Accessibility:** reduced-motion preferences are respected, and the layout works on phones.

To preview locally, open `index.html` in a browser, or run `python -m http.server` in this folder.

Earlier versions of the site are in git history and `htmlbackups/`.
