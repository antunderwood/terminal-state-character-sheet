# Characters are imported between Campaigns as copies

Added to by ADR 0012: from the start page a character can also be moved.

A signed-in person can see the characters in everything saved to their email, and import one into another Campaign or solo adventure, in any direction between group and solo.

- **An import is a copy of the whole sheet**, with damage, Conditions, Style and notes as they are. The sheet cannot tell which of those the player wants to keep, and unticking is easier than remembering. What belongs to the place rather than the person stays behind: rolls, Snapshots, Game Meters, System Edge and the story.
- **Nothing links the copy to the original.** A character on two Rosters at once would need rules for whose damage counts, and Snapshots and System Edge assume one Campaign each.
- **The session decides what may be copied, the usual link or session decides where to.** This is the one case where a request with a link token also looks at the cookie (compare ADR 0004). The Worker reads the sheet itself, so the page only names an id.
- **A GM's list includes their players' characters**, which a GM can already open and export.
- **Characters held by an Edit link are not listed**, because group players have no sign-in and an Edit link is not tied to an address. Their sheets move by Save to file.
