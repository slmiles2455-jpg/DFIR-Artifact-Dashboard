# DFIR Artifact Dashboard

A workbench for digital forensic examiners that runs in the browser. Nothing to install.

- **Blog feed and search** across 20 forensic blogs, plus your own pins, notes, links and documents
- **SQL workbench** for SQLite evidence: hashes the file, works on a copy, applies or ignores the WAL, compares the two, finds missing rowids
- **Query library and artifact finder** built from the iLEAPP and ALEAPP parsers, matched against the database you open
- **Validation reports** with hashes, query and results captured automatically
- **Timestamps, decoders** (plist, NSKeyedArchiver, protobuf), hashing, coordinates, IMEI checks and reference cards

## Evidence stays on your computer

GitHub only delivers the app's own files. A database or file you open is read inside your browser and never uploaded. The code that handles evidence runs in its own worker, which removes its network functions once it has loaded, and the page's security policy only allows connections to this site. After the first visit it also works with the network unplugged, which is an easy way to check this yourself.

Check your agency's policy before using any web tool with evidence.

## Your notes and reports

They are stored in the browser you use, on that computer. They are not sent to the site, and other visitors can't see them. Clearing the browser's site data erases them, so use **Sources and backup > Download backup** regularly. The same file moves your data to another computer. Documents on the shelf are not in the backup.

Safari deletes a site's data after seven days without a visit, unless you add the app to the Dock (**File > Add to Dock**). In Chrome or Edge you can install it from the address bar to get its own window.

Other sites published under the same `username.github.io` address share the browser's storage area with this one. Only publish pages you trust there.

## Limits

- Databases over 1.5 GB, and the rare ones that store text as UTF-16, need the desktop version.
- A web page can't see neighbouring files. Select the `-wal` or `-journal` file together with the database.
- Blog search covers titles, opening lines and technical terms, not full articles. The search page has buttons that search the full articles through Google.
- An unvalidated tool is a second look, not an authority. Test it on known data before you rely on it.

## Publishing it

1. **Settings > General**: the repository must be public, unless you have a paid GitHub plan.
2. **Settings > Pages > Build and deployment > Source**: choose **GitHub Actions**.
3. **Actions > Update and publish the site > Run workflow**. The first run collects every blog's older posts and can take half an hour. After that it runs by itself once a day.

## Changing things

| To change | Edit |
|---|---|
| The blogs | `config/sources.json`. Only `name` and `url` are required; the feed is found automatically |
| Starting links and starter queries | `desktop/desk/seed.py` |
| Reference cards | `desktop/static/cards.js` |

The `web` folder holds the app, `build` holds the scripts GitHub runs, and `desktop` holds the Python version, which shares its parsers with the build.

To run it locally: `python build/build_site.py`, then `python -m http.server -d dist`. To test: `node tests/parity.test.mjs` compares about 2,500 results with the desktop version, and `tests/browser.mjs` drives the built site with Playwright.

## Credits

Queries and artifact descriptions come from [iLEAPP](https://github.com/abrignoni/iLEAPP) and [ALEAPP](https://github.com/abrignoni/ALEAPP) (MIT). Bundled libraries: SQLite WASM (public domain and Apache 2.0), PDF.js (Apache 2.0), hash-wasm (MIT), pypdf (BSD). Articles belong to their authors; the site links to them.
