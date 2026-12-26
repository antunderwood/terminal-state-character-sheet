# Test points are played, not stored

To try a feature by hand, staging offers adventures that are already at the right point (`app/src/test-points.ts`).

- **A point is a list of requests**, the ones a player's page would send, with every die typed. A stored backup file was the other choice. It would go stale when the app changes, and it does not hold what a reroll needs (ADR 0014).
- **The page sends them**, one by one. The Worker has no route for it, and nothing here can do what a player could not.
- **Groups too.** The start page lists ready-made Campaigns the same way (`GROUP_POINTS`), sent with the links of the Referee and the players. A group's dice cannot be typed, so what such a point promises does not depend on them. The characters' links are kept on the device, so one can be opened beside the Referee's page.
- **Staging only**: `TEST_POINTS` is set for the staging environment in `wrangler.jsonc`. Without it the page is served an empty list. A test fails if production is ever given it.
- **One exception to fair dice.** A skill roll's dice cannot be typed, so where `TEST_POINTS` is on, a character with one exact name fails every new skill roll. Push, Pride and Reroll stay fair.
- **Every point is tested** (`app/test/test-points.test.ts`): a point that a change breaks, or that says nothing about its state, fails the tests.
