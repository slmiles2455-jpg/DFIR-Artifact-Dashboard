# DFIR Artifact Dashboard, desktop version

The Python version, formerly ForensicDesk. Use it for very large databases, UTF-16 databases, full-text blog search, or machines without internet. It has: blog feed and searchable archive, pins, notes, links, SQL workbench, query library, artifact finder, timestamp decoder and small validation tools.

## Start it

You need Python 3.9 or newer, and nothing else to install.

- **Windows:** double-click `Start DFIR Dashboard.bat`
- **Mac:** double-click `Start DFIR Dashboard.command`. See below for the first time.
- **Linux:** run `./start.sh`

It opens in its own window through Edge or Chrome. Keep the console window open while you work. Closing it quits the app.

### First time on a Mac

1. Install Python from https://www.python.org/downloads/ if you don't have it.
2. macOS blocks downloaded scripts the first time. Try to open `Start DFIR Dashboard.command` once, then go to **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**.
3. If macOS asks whether Terminal may access a folder, allow it for the folder holding your files. For protected places, add Terminal under **Privacy & Security > Full Disk Access**.

It opens in Chrome or Edge if installed, otherwise in your default browser, such as Safari.

## First run

1. **Check feeds now** pulls the newest posts.
2. **Sources and backup > Build the archive** walks back through older posts so search covers them. Do it once. It can take several minutes.
3. **Links > Check for dead links** shows any starter link that has moved.

A source marked "failed" usually means the blog moved or blocks automated readers. Remove it and add the right address.

## Where things are

Your data lives in `DFIR-Dashboard-Data` in your home folder, or in `ForensicDesk-Data` if you used the earlier version, separate from the program, so you can replace the program folder without losing anything. It is not encrypted. Set `FORENSICDESK_HOME` to keep it elsewhere, and `FORENSICDESK_PORT` if port 8765 is taken.

The document shelf is the `Documents` folder inside it. Search reads their text and opens the right page. Scanned pages have no text to search. The backup file does not include them.

The backup file works in both the desktop and the web version, so you can move notes, pins, links, queries and reports between them. Reports made in the web version show no file path, because a web page can't see one.

## How evidence is handled

- SQLite never opens the original database. It is hashed, copied to a temporary folder and checked, and queries run on the copy with writes blocked.
- If a `-wal` or `-journal` file sits beside it, you can query with it applied, without it, or compare the two.
- Working copies are deleted when you open another database or quit with Ctrl+C. If you close the console window instead, they are deleted at the next start.
- Still use a write blocker or a working copy, and follow your lab's procedure. This is a second look, not a validated forensic tool.

## What goes online

Nothing, until you press a button. Feeds, archive and link checks contact the sites you list. The library update contacts GitHub. "Google" and "OpenStreetMap" links send your search or coordinates to those sites. The app itself listens only on this computer.

On an offline machine, everything except those buttons works.

## Validation reports

Run a query in the workbench and choose **Make validation report**. The app records the hashes, query, row counts and results, and those can't be edited in the app. You add the comparison and conclusion. **Preview and print** can save it as a PDF. This is a record of your check, not tamper-proof: hash the PDF if you need to show it hasn't changed.

"Fits" in the workbench means every table and column a query names exists in that database. It does not mean the query is right for that OS or app version.

## Tests

    python -m unittest discover tests
    node tests/timestamps.test.js

## Credit

The artifact and query library is extracted from [iLEAPP](https://github.com/abrignoni/iLEAPP) and [ALEAPP](https://github.com/abrignoni/ALEAPP) by Alexis Brignoni and contributors, under the MIT licence in `data/LEAPP-LICENSE.txt`. PDF text is read by [pypdf](https://github.com/py-pdf/pypdf) (BSD-3-Clause), bundled in `vendor` with typing_extensions (PSF-2.0). Their licences are inside those files.
