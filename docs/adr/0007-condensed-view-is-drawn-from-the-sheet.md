# The condensed view is drawn from the sheet's own fields

The sheet has a Full sheet | Condensed toggle. The condensed view shows what a player needs in play on one page. It lives in the sheet file, so the standalone sheet, group characters and solo crew sheets all have it.

- **It holds no data.** It is redrawn from the full sheet's fields after each change, and its buttons click the full sheet's own boxes. It has no `data-k`, so nothing of it is saved and the saved format does not change.
- **It is for playing, not for writing.** It has no fields to type in. In the app, Edit shows the full sheet, Play goes back to the view the player chose, and choosing Condensed while editing goes to Play.
- **The choice is kept per device** (`terminal-state-view` in local storage), never with the character.
- **`data-r` marks what a host may roll**, so the standalone sheet still has no roll controls.

We rejected a second editable layout: every field would exist twice and the two would have to be kept in step.
