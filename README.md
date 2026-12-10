# Checked code of the book sources

Written by the workflow "Book source check" (scripts/book-pins.mjs in the main branch); the
NovelReader apps read it. Do not edit by hand.

- `pins.json`: for each LNReader book source, the SHA-256 of its approved versions (newest
  first) and the versions waiting to be approved.
- `code/<sha256>.js`: those approved versions, copied unchanged from
  [lnreader/lnreader-plugins](https://github.com/lnreader/lnreader-plugins) (MIT License,
  Copyright (c) 2021 Rajarshee Chatterjee), for the apps to run while a newer version waits.
