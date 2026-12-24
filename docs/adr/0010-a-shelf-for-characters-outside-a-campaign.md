# A shelf for characters outside a Campaign

A signed-in person can make a character on the start page before there is anywhere to play it, then import it (ADR 0009) into any Campaign or adventure.

- **The shelf is a campaign row of its own, one for each address** (table `shelf`), so the sheet, its saves, rolls and 30-day trash work unchanged. A character with no Campaign would have meant rebuilding the `character` table and an exception in every query that reads it.
- **It is not in `saved_campaign`**, so it is never listed or opened as a Campaign, and cannot be removed from the person's list and lost.
- **A shelf sheet opens at `/#mine=<character>`** with the session alone, through `x-character` as a crew sheet does (ADR 0006). It has no Edit link to keep or leak, and so cannot be shared.
- **Importing copies, as everywhere.** The original stays on the shelf until its owner deletes it.

We rejected asking for a Campaign first, since the point is to make a character without one.
