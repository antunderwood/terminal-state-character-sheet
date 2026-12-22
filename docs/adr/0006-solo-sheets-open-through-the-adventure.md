# Solo sheets open through their adventure

The characters of a solo adventure are ordinary `character` rows in the adventure's campaign row, so the sheet, its saves, its rolls and its trash work as in a group. In a group each character has an Edit link of its own. One person plays the whole crew of an adventure, so more secret links would only be more to lose.

- **The address of a crew sheet is the adventure's own, plus the character**: `/#adventure=<token>&character=<id>`, or `/#id=<adventure>&character=<id>` when signed in. The page sends the id in `x-character`. The Worker checks that the caller can open that adventure and that the character is in it, then treats the call as that character's Edit link.
- **The character's Edit token is random and shown to nobody**, because the column must hold one.
- **What a crew sheet rolls or pushes is also written into the Journal**, in words, because the Roll log is purged after 30 days and the story is not. Style spent on the roll becomes system Edge.

We rejected giving the solo page the Edit link of each character (many secrets for one player) and showing the sheet inside the journal page (two large pages in one, and no room for it on a phone).
