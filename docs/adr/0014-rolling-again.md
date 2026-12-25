# Rolling again in solo play

A solo player can reroll the newest roll. The page says first that a solo player should usually go with the dice, and what goes back.

- **Everything the roll did is taken back first**: meters, System Edge, a spend the system owes, Style spent or gained, twists, and what a job added to the lists. Style spent comes back, and is spent on the new roll only if the player ticks it.
- **Only the newest entry, while nothing has changed since.** Each roll keeps, in `solo_event.undo`, the levels it found and left and the request that made it. If the levels now are not the ones it left, there is no reroll. So nothing later ever has to be recalculated.
- **The old roll is gone**, not marked as Removed (ADR 0013). The new one takes its number, so writing after it stays in place.
- **A push is rerolled alone.** An accepted NO is not a roll, so the reroll starts from its question.
- **A sheet roll is rerolled on the sheet**, in place. The Worker changes the roll, its story entry and the Edge. The page sets back the Style and Condition boxes it ticked itself, as it does for a roll (ADR 0006), so a roll can be rerolled there only until the sheet is closed.
- **Not for keyword searches**, which have their own single reroll in the rules (PROXIE p.7), and not in group Campaigns, where the Referee decides.

This is not undo (issue #46), which would step back through the story and reverse changes made by hand.
