# ADR-018: What a Steam import may overwrite

Status: Accepted (2026-12-07, module `steam-import`).

## Context

A Steam import writes library entries on the user's behalf: the server builds the ops and writes them into the user's op log through the same push path and door checks as a device's, so every device gets them through normal sync. The door knows which ops came from the import: those alone may set the import-only field below. Imports run again (a Sync button, and daily) to bring in new purchases and playtime.

Per-field last-writer-wins (ADR-008) alone gets this wrong. An import op carries a clock from import time, so it beats every edit made before it: a re-import would set a game's status back to Backlog after the user moved it to Completed. The rule has to keep every edit the user made, while still letting Steam's playtime arrive.

## Options considered

1. **Create only.** An import adds games not yet in the library and never touches an existing entry. Safe, but playtime never updates.
2. **A per-field source table.** The server records which fields the import last wrote, per entry, and only rewrites those. Explicit, but a second record of who wrote what, which must stay in step with every merge.
3. **The import's own node id, with the rules below.** Import ops carry a node id reserved for imports, so an import write is recognisable in any clock, and new entries can be given clocks that lose to every device write. Existing entries are protected by writing almost nothing to them, not by reading clocks.

## Decision

Option 3. The door refuses a device op whose clock carries the import node id, so a device can't pass its writes off as the import's. Rules for each owned game the import has matched:

- **A new entry** is created with the domain's `createEntry`, every field set: status Playing if played in the last two weeks, else Backlog; playtime from Steam; owned on Steam. Its clocks are **the earliest possible** (wall time 0, import node), so a device that added the same game offline and syncs later wins every field.
- **An existing entry** gets only:
  - **owned on Steam**, a field only the import writes (the door refuses it from devices);
  - **playtime, added**: Steam's playtime is added to the app's. The server keeps the last Steam figure it used per user and game. The first import meeting an entry adds all of Steam's playtime, and each later one adds only Steam's increase since. A device's playtime edit is kept, and later increases go on top of it. A lower Steam figure (a refund, family sharing) adds nothing and becomes the new last figure.
  - **nothing else**: status, rating, platform, favourite and the rest are set only when the import creates the entry.

  On an entry the server already holds, fields it lacks are filled at the earliest clock, so they never overwrite a device's, and the playtime increase takes a clock past every field clock the row holds, so it lands after every edit the server has seen, even from a device whose clock runs ahead.

- **Playtime is added exactly once.** The playtime op and the new last Steam figure are written in one transaction, so a job retried after a crash (ADR-013) finds the figure already moved and adds nothing again.
- **Unmatched games matched by hand** are remembered for that user's later imports only. The shared `external_ids` table is filled from IGDB's answers alone, so one account can't change another's matches.

## Consequences

- An import never undoes a device's edit to any field but playtime, and playtime only grows by what Steam adds.
- **Known limit:** when a device's offline add of a game wins over the import's create, the device's playtime wins too, and Steam's minutes up to that import are never added (later increases are).
- **Known limit (owner's choice, 2026-12-07):** a user who already typed their Steam playtime into the app gets it counted twice by the first import, because Steam's playtime is added, not compared. They can correct it once; later imports add only increases.
- A device's playtime edit not yet pushed when an import writes races it like any concurrent edit: the later clock wins. If the device's is later, that import's increase is lost; if the import's is later, the typed value is (revised 2026-12-07, #76).
- The status clock also tells the phone which imported games the user hasn't sorted yet: owned on Steam, status clock from the import node. The Library's status chips and Now Playing shelf leave those out (the Steam chip lists every owned game), and picking a status (even the same one) writes a device clock that sorts the game (2026-12-07, #83).
- The reserved node id must never be issued to a device; a device's random one matching it is a 1 in 2^64 chance.

## Revisit if

- Users want Steam to own playtime outright (replace, not add).
- A second import source arrives (another store): each source needs its own node id and its own last figures.
