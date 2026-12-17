# PoE 2 castle recorder

Records the history of the Conquerors of Wraeclast castle war. The official API
only returns the current state, so this saves a copy whenever it changes.

A GitHub Action runs every 15 minutes and commits new data to this repo.

## Setup

1. Push this project to a **public** GitHub repo. Public repos get free Actions
   minutes; this schedule can exceed the free allowance on a private one.
2. Open **Actions > Record castles > Run workflow** for the first snapshot.

If the push step is refused, set **Settings > Actions > General > Workflow
permissions** to "Read and write".

## Data

- `data/snapshots/YYYY-MM-DD/HH-MM-SSZ.json`: the untouched API response, named
  by its `meta.last_update` time in UTC.
- `data/captures.jsonl`: one line per castle that changed hands, with the old
  and new owner. It starts from the second snapshot.

If a castle is taken twice between two snapshots, only the last capture is seen.

## Run locally

Needs Node 24 or later. There are no dependencies to install.

    npm run record
    npm test

Fan-made. Not affiliated with or endorsed by Grinding Gear Games.
