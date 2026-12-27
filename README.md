# everydaysystems.com

Static export of the core everydaysystems.com pages for GitHub Pages.

Shared look and feel lives in `css/site.css` (fonts, textures, layout), with
self-hosted Libre Caslon Text and Libre Franklin in `assets/fonts/` and the
paper textures in `assets/images/`, matching podcast.everydaysystems.com.
Every page links `/css/site.css?v=N`; bump `N` on every page when the
stylesheet changes so GitHub Pages' CDN serves the new version.

## Systems explorer

The original Low Smoking page and its illustrations were restored at
`/lowsmoking/` from the [January 12, 2026 Wayback snapshot](https://web.archive.org/web/20260112211137/https://everydaysystems.com/lowsmoking/).
The illustrations come from the archive's September 2013 captures of
`lowsmoking/faust.jpg` and `lowsmoking/low-smoking.png`. Original prose is
preserved; layout and links use the current site. Its original publication date
is unknown, so this undated homepage does not add a dated timeline reference.

The table shows system, description, family, topics, Live?, first and last mentions linked to their sources,
total References (sortable), and a shared timeline. The thin family-colored line
spans the first through latest dated reference, with gray outside that interval.
Single-date activity uses a narrow marker; systems without dated sources have
no colored interval. Last mentioned uses the latest dated podcast or web source
through today. Click once to sort newest first, or open `/systems/?sort=last`.
CSV uses the same nine columns, retaining dates and source URLs together. Bump the stylesheet and script `?v=`
in the template when changing either asset, then rebuild.

Reference counts open the corresponding source list (Close or Escape returns
focus to the count). The timeline heading shows its legend on hover, keyboard
focus, or tap, keeping the table compact.

`metadata/system-practice.json` records Reinhard's personal practice review:
`reviewed_month` is the actual review month (`YYYY-MM`), and `systems` maps
the podcast's stable system IDs to `true` (still practicing) or `false` (not
practicing). For each December refresh, review those entries, add any new
systems, update the month, and run `python3 scripts/build_systems.py`.
Git retains previous reviews. Do not advance the review month automatically.
Systems missing from the review show Unreviewed, including new systems from
live podcast metadata. Recent mentions never change practice status.
The Live? header shows the review month and its info button explains the
annual review on hover, focus, or tap. The toolbar filters by topic and
Live status (`?live=yes` or `?live=no`). All includes new systems that have
yet to be reviewed. CSV labels the review month
even for an empty result.

`/systems/` is one row per system, using the podcast's stable IDs, names,
families, colors, and episode relationships. The browser refreshes both
`https://podcast.everydaysystems.com/metadata/{systems,episodes}.json` together
on every visit (an 8-second timeout retains the complete saved snapshot).
New episodes, corrected tags, and new catalog systems therefore flow through
without editing this site. The podcast host must continue to allow cross-origin
JSON reads; its current `Access-Control-Allow-Origin: *` header does so.

Click any topic in the Topics column to filter the table. Click it again
to clear that filter. The All topics menu and text search use the podcast's `metadata/systems.json`
topic assignments and keywords. Link to a filtered view with
`/systems/?topic=tidiness`. A topic can include different systems and episodes,
so mentioning a system in an episode does not automatically tag the system.

Edit `metadata/system-descriptions.json` by podcast system ID, then rebuild.
Use the blurb from a single matching episode title even if other episodes
also focus on that system. Where titles differ, use a unique solo-focus
episode or a custom description. Explicit wording takes precedence.
For example, `{"episode": 96}` follows
the Greenishness episode, including live corrections, even when later episodes
mention it. To use custom wording instead, replace the entry with
`{"description": "Your text", "sources": ["https://podcast.everydaysystems.com/episode/96/"]}`.
Search and CSV include the displayed descriptions. The saved snapshot keeps
the resolved text if the podcast is unavailable.

The saved HTML remains readable without JavaScript or network access. Refresh
its fallback snapshot after podcast updates when convenient:

```sh
python3 scripts/build_systems.py
# Or point at another checkout:
python3 scripts/build_systems.py --podcast-root /path/to/podcast.everydaysystems.com
```

Edit `scripts/systems_template.html`, `systems/app.js`, and `systems/style.css`;
do not hand-edit the generated `systems/index.html`. Fonts (including their OFL
license) and textures are copied from the podcast for a self-contained fallback.

System names link to the dedicated page or episode specified in the
`homepages` section of `metadata/system-pages.json`. Otherwise they link to
the episode supplying the description. The build checks that each system
has a destination. For newly added systems awaiting a rebuild, the browser
prefers a focus episode, then a mention, and leaves the name as plain text
if neither exists.

The `pages` section adds curated, dated web references. Add an ISO publication date, title, URL, stable system IDs,
and an evidence note for each verified source, then rebuild. Do not infer a
publication date from copyright years or the date someone began a habit.
The initial six sources are verified local archive posts, not an exhaustive
web history. First mention always means earliest indexed dated evidence.
All timelines start in the earliest indexed year and end at the visitor's
current date, regardless of filters. Future-dated sources stay in the reference
list but receive no misleading mark at today's endpoint.

Checks:

```sh
node --test tests/systems.test.cjs
python3 scripts/build_systems.py
```

For browser checks, serve the repository with `python3 -m http.server 8765`
and run `node tests/systems.browser.cjs` with Playwright on Node's module path
(for the globally installed copy here, prefix with
`NODE_PATH=/opt/homebrew/lib/node_modules`). The suite exercises offline and
live metadata, deep links, CSV, timeline links, keyboard access, and mobile.
