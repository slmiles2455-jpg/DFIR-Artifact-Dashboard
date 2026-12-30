"""Starting content. Everything here can be edited or removed inside the app."""
WP, BL = "{0}/feed/", "{0}/feeds/posts/default"

# name, page, feed candidates, link pattern for sites without a feed, focus
SOURCES = [
    ("The Forensic Scooter", "https://theforensicscooter.com", [WP], "", "Photos.sqlite, iOS media"),
    ("North Loop Consulting", "https://northloopconsulting.com/blog", ["https://northloopconsulting.com/f.rss", "https://northloopconsulting.com/blog/f.rss"], r"northloopconsulting\.com/blog/f/[^?#]+$", "iOS apps, Biome, Arsenic, Sedgwick"),
    ("The Binary Hick", "https://thebinaryhick.blog", [WP], "", "Android and iOS, public test images"),
    ("DoubleBlak", "https://www.doubleblak.com/blog.php", [], "text:read full article", "iOS artifacts, ArtEx, testing"),
    ("Initialization Vectors (LEAPPs)", "https://abrignoni.blogspot.com", [BL], "", "LEAPP tools, mobile artifacts"),
    ("Magnet Forensics", "https://www.magnetforensics.com/blog/", ["https://www.magnetforensics.com/feed/", "https://www.magnetforensics.com/blog/feed/"], r"magnetforensics\.com/blog/[^/?#]+/?$", "Vendor blog, all platforms"),
    ("This Week in 4n6", "https://thisweekin4n6.com", [WP], "", "Weekly round-up of everything"),
    ("Smarter Forensics", "https://smarterforensics.com", [WP], "", "iOS and Android, mobile methodology"),
    ("mac4n6", "https://www.mac4n6.com/blog", ["https://www.mac4n6.com/blog?format=rss"], "", "macOS and iOS, APOLLO"),
    ("Stark 4N6", "https://www.stark4n6.com", [BL], "", "Android, iOS, LEAPP parsers"),
    ("D20 Forensics", "https://blog.d204n6.com", [BL], "", "iOS and macOS artifacts"),
    ("Zena Forensics", "https://blog.digital-forensics.it", [BL], "", "iOS acquisition and triage"),
    ("Cheeky4n6Monkey", "https://cheeky4n6monkey.blogspot.com", [BL], "", "Scripts, protobuf, mobile research"),
    ("SQL McGee", "https://sqlmcgee.wordpress.com", [WP], "", "SQL queries for iOS databases"),
    ("ThinkDFIR", "https://thinkdfir.com", [WP], "", "Testing and validation"),
    ("Elcomsoft", "https://blog.elcomsoft.com", [WP], "", "iOS extraction and passcodes"),
    ("Forensic Focus", "https://www.forensicfocus.com", [WP], "", "News, interviews, webinars"),
    ("dfir.blog", "https://dfir.blog", ["https://dfir.blog/rss/"], "", "Browsers, Unfurl, Hindsight"),
    ("Windows Incident Response", "https://windowsir.blogspot.com", [BL], "", "Windows, registry, RegRipper"),
    ("The DFIR Report", "https://thedfirreport.com", [WP], "", "Intrusion case studies"),
]
for _i, _s in enumerate(SOURCES):
    SOURCES[_i] = (_s[0], _s[1], [f.format(_s[1]) for f in _s[2]], _s[3], _s[4])

LINKS = {
    "LEAPPs": [("LEAPPs home", "https://leapps.org", "Releases, LAVA, all tools"), ("LEAPP artifact browser", "https://leapps.org/artifacts", "What each parser covers"),
               ("iLEAPP", "https://github.com/abrignoni/iLEAPP", "iOS logs, events, plists"), ("ALEAPP", "https://github.com/abrignoni/ALEAPP", "Android logs, events, protobuf"),
               ("RLEAPP", "https://github.com/abrignoni/RLEAPP", "Provider returns"), ("VLEAPP", "https://github.com/abrignoni/VLEAPP", "Vehicles")],
    "Photos.sqlite": [("Queries by iOS version", "https://theforensicscooter.com/2021/11/23/photos-sqlite-queries/", "Starting point"),
               ("Query documentation and notable artifacts", "https://theforensicscooter.com/2022/05/02/photos-sqlite-query-documentation-notable-artifacts/", "What the fields mean"),
               ("Query variations and WHERE statements", "https://theforensicscooter.com/2022/02/21/photos-sqlite-update/", "Date range, hidden, deleted"),
               ("iLEAPP parsers and Photos.sqlite", "https://theforensicscooter.com/2024/05/18/ileapp-parsers-photos-sqlite-queries/", "iOS 15 to 18"),
               ("iCloud Shared Photo Library", "https://theforensicscooter.com/2024/11/17/icloud-shared-photo-library-forensic-artifacts-explained/", "Who contributed what")],
    "Posters and cheat sheets": [("SANS posters, all", "https://www.sans.org/posters/", "Downloads usually need a free SANS login"),
               ("SANS Windows Forensic Analysis", "https://www.sans.org/posters/windows-forensic-analysis", "Artifacts by question"),
               ("SANS Advanced Smartphone Forensics", "https://www.sans.org/posters/dfir-advanced-smartphone-forensics", "FOR585: iOS and Android locations, SQLite"),
               ("SANS DFIR Cheatsheet Booklet", "https://www.sans.org/posters/sans-dfir-cheatsheet-booklet", "Memory, SIFT, Zimmerman tools"),
               ("Windows Forensic Analysis Playbook", "https://www.sans.org/posters/windows-forensic-analysis-playbook", "Six critical artifacts")],
    "Validation and standards": [("Six Steps to Mobile Validation", "https://www.sans.org/white-papers/six-steps-to-successful-mobile-validation", "Practitioner method, 2021"),
               ("SWGDE Mobile Device Forensic Analysis", "https://www.swgde.org/documents/published-complete-listing/20-f-005-swgde-best-practices-for-mobile-device-forensic-analysis/", "Best practices, 20-F-005"),
               ("SWGDE Evidence Collection and Acquisition", "https://www.swgde.org/documents/published-complete-listing/18-f-003-2/", "Best practices, 18-F-003"),
               ("NIST CFTT, mobile", "https://www.nist.gov/itl/ssd/software-quality-group/computer-forensics-tool-testing-program-cftt/cftt-technical/mobile", "Tool test specifications"),
               ("NIST mobile forensics", "https://csrc.nist.gov/projects/mobile-forensics", "SP 800-101 and related"),
               ("CFReDS", "https://cfreds.nist.gov", "Reference data sets")],
    "Tools": [("Magnet free tools", "https://www.magnetforensics.com/free-tools/", "Acquire, RAM Capture and more"), ("Eric Zimmerman's tools", "https://ericzimmerman.github.io/", "Windows artifacts"),
              ("ArtEx", "https://www.doubleblak.com/", "iOS artifact examiner, by DoubleBlak"), ("North Loop tools", "https://northloopconsulting.com/products", "Arsenic, Sedgwick, Fetch"),
              ("DB Browser for SQLite", "https://sqlitebrowser.org", "SQLite viewer"), ("CyberChef", "https://gchq.github.io/CyberChef/", "Decode anything"),
              ("Autopsy", "https://www.autopsy.com", "Open-source platform"), ("Hindsight", "https://github.com/obsidianforensics/hindsight", "Chrome and Chromium history"),
              ("APOLLO", "https://github.com/mac4n6/APOLLO", "Apple pattern-of-life queries"), ("Unfurl", "https://dfir.blog/unfurl/", "Pulls apart URLs. Online: it sees what you paste"),
              ("Volatility 3", "https://github.com/volatilityfoundation/volatility3", "Memory"), ("ExifTool", "https://exiftool.org", "Metadata"), ("DCode", "https://www.digital-detective.net/dcode/", "Timestamps, second opinion")],
    "Learning and community": [("AboutDFIR", "https://aboutdfir.com", "Directory of the field"), ("DFIR Diva", "https://dfirdiva.com", "Free and low-cost training"),
              ("13Cubed", "https://www.13cubed.com", "Video training"), ("SQLite file format", "https://www.sqlite.org/fileformat2.html", "The official format"), ("SQLite SELECT", "https://www.sqlite.org/lang_select.html", "Language reference")],
}

# Added after the first release. Existing installs get these once, at the next start.
LINKS_2 = {
    "Mac forensics": [("SUMURI Mac Forensics Best Practices Guide 2026", "https://sumuri.com/media/2026/09/Mac-Forensics-Best-Practices-Guide-2026.pdf", "Acquisition, encryption and analysis. Open PDF"),
               ("SUMURI Mac Forensic Imaging Guide", "https://sumuri.com/mac-imaging-guide/", "Imaging by Mac model"),
               ("SUMURI knowledge base", "https://sumuri.com/knowledge-base/", "Check here for newer editions")],
    "Posters and cheat sheets": [("SANS macOS and iOS Forensic Analysis", "https://www.sans.org/posters/macos-ios-forensic-analysis", "SANS login to download"),
               ("SANS iOS Third-Party Apps", "https://www.sans.org/security-resources/posters/dfir/ios-third-party-apps-forensics-reference-guide-poster-300", "SANS login to download"),
               ("SANS Android Third-Party Apps", "https://www.sans.org/security-resources/posters/dfir/android-third-party-apps-forensics-330", "SANS login to download"),
               ("SANS Memory Forensics", "https://www.sans.org/posters/dfir-memory-forensics", "SANS login to download"),
               ("SANS DFIR Fundamentals", "https://www.sans.org/posters/dfir-fundamentals-poster", "SANS login to download")],
}

# Generic, schema-independent patterns. Each one is executed by the test suite.
QUERIES = [
    ("Convert the common timestamps", "timestamps", "SELECT\n  datetime(0 + 978307200, 'unixepoch')                       AS cocoa_seconds,\n  datetime(0 / 1000000000 + 978307200, 'unixepoch')          AS cocoa_nanoseconds,\n  datetime(1700000000000 / 1000, 'unixepoch')                AS unix_ms,\n  datetime(13344473600000000 / 1000000 - 11644473600, 'unixepoch') AS webkit;",
     "Replace the numbers with your column. Results are UTC. Add 'localtime' only if you want the EXAMINER machine's zone."),
    ("Keep milliseconds when converting", "timestamps", "SELECT strftime('%Y-%m-%d %H:%M:%f', 700000000.123 + 978307200, 'unixepoch') AS utc_ms;", "datetime() drops fractions. %f keeps three decimals."),
    ("List every table with its SQL", "schema", "SELECT type, name, tbl_name, sql\nFROM sqlite_master\nORDER BY type, name;", "Start here with an unknown database."),
    ("Find a column by name in any table", "schema", "SELECT m.name AS table_name, p.name AS column_name, p.type\nFROM sqlite_master m\nJOIN pragma_table_info(m.name) p\nWHERE m.type = 'table' AND p.name LIKE '%date%'\nORDER BY 1, 2;", "Change %date% to %time%, %lat%, %phone% and so on."),
    ("AUTOINCREMENT high-water marks", "deleted records", "SELECT name, seq FROM sqlite_sequence ORDER BY name;", "seq is the highest rowid ever used. If it is above MAX(rowid), the newest rows are gone. Fails if no table uses AUTOINCREMENT."),
    ("Free pages that may hold deleted data", "deleted records", "SELECT page_count, freelist_count, page_size, freelist_count * page_size AS free_bytes\nFROM pragma_page_count, pragma_freelist_count, pragma_page_size;", "Free pages can still hold old records unless secure_delete or VACUUM cleared them."),
    ("Find missing rowids in a table", "deleted records", "WITH r AS (\n  SELECT rowid AS id, LAG(rowid) OVER (ORDER BY rowid) AS prev\n  FROM sqlite_master   -- change to your table\n)\nSELECT prev + 1 AS first_missing, id - 1 AS last_missing, id - prev - 1 AS missing\nFROM r WHERE id - prev > 1;", "A gap fits a deletion. Rolled-back inserts and sync can also leave gaps, so corroborate."),
    ("CASE labels that keep the raw value", "patterns", "SELECT v AS raw,\n  CASE v WHEN 0 THEN 'Incoming' WHEN 1 THEN 'Outgoing' ELSE 'Unknown (' || v || ')' END AS label\nFROM (SELECT 0 AS v UNION ALL SELECT 1 UNION ALL SELECT 7);", "Always show the raw value and an ELSE, so values you have not tested stay visible."),
    ("Check whether a JOIN multiplies rows", "validation", "WITH a(id) AS (VALUES (1),(2)), b(a_id) AS (VALUES (1),(1),(2))\nSELECT (SELECT COUNT(*) FROM a) AS base_rows,\n       (SELECT COUNT(*) FROM a LEFT JOIN b ON b.a_id = a.id) AS joined_rows;", "If joined_rows is higher, one record is appearing several times in your output."),
    ("Mixed storage types in one column", "validation", "SELECT typeof(sql) AS stored_as, COUNT(*) AS n\nFROM sqlite_master GROUP BY 1;", "Change the column and table. SQLite allows any type in any column, which breaks conversions quietly."),
    ("Events per day", "patterns", "WITH t(ts) AS (VALUES (700000000),(700000500),(700090000))\nSELECT date(ts + 978307200, 'unixepoch') AS utc_day, COUNT(*) AS n\nFROM t GROUP BY 1 ORDER BY 1;", "A quick way to spot quiet days. Remember that these are UTC days."),
    ("Look at a BLOB's first bytes", "patterns", "SELECT hex(substr(b, 1, 8)) AS header, length(b) AS bytes\nFROM (SELECT x'62706C6973743030' AS b);", "62706C697374 is bplist, 1F8B is gzip, FFD8FF is JPEG."),
]
