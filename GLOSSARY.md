# Terminal State Character Sheet

A fillable character sheet for the Terminal State tabletop RPG (Year Zero Engine). The rulebook is the authority: where the sheet and the rulebook disagree, the rulebook wins.

## Language

### Campaign app

**Campaign**:
A named group of characters and Scenarios run by one Referee.
_Avoid_: Game, party, table

**Scenario**:
One adventure within a Campaign. Holds a name, notes, the characters who took part, and their start and end Snapshots.
_Avoid_: Session (one night of play, not stored), mission

**Referee**:
The person running a Campaign, by the rulebooks' own name. Can see and edit every character in it. The code, the API and the `#gm=` address still say GM; the start page says it once, in brackets.
_Avoid_: GM on screen, admin

**Player**:
Someone who owns one or more characters in a Campaign.

**Character record**:
The live, stored copy of one character's sheet. Distinct from the Character sheet, which is the form.

**Snapshot**:
A read-only copy of a Character record frozen at the start or end of a Scenario.
_Avoid_: Backup, version

**Edit link**:
The secret link that lets its holder edit one character. Replaces an account.

**Referee link** (in the code, GM link):
The secret link that lets its holder run a Campaign and edit all its characters.

**My campaigns** (in the code, saved to an email):
The Campaigns and solo adventures that open, without their secret links, for whoever signs in with one address. Each is on at most one address's list: put there when started signed in, or by Add to my campaigns.
_Avoid_: Account, owned

**Archived**:
Said of a Campaign or Adventure its owner has moved out of the main list of My campaigns. Everything in it still works.
_Avoid_: Closed, inactive

**Deleted**:
Said of a Campaign or Adventure that nobody can open, and that its owner can put back for 30 days, after which it is removed with everything in it.

**My characters**:
The characters in all of My campaigns, and those on the Shelf. Importing one copies its sheet as it is into another Campaign or adventure; the two are separate from then on. Moving one does the same and puts the original in the trash. Characters a Player holds by an Edit link in someone else's Campaign are not among them.
_Avoid_: Library, transfer, move

**Shelf**:
Where a signed-in person's characters made on the Start page are kept, outside any Campaign. The app says "not in a campaign".
_Avoid_: Library, pool, unassigned

**Start page**:
What the bare address shows: sign-in, My campaigns, My characters, and ways to start something new.
_Avoid_: Home, dashboard (that is the Referee's)

**Join link**:
The campaign link that lets a Player create their own character and receive its Edit link. The Referee dashboard always shows it.

**Edit mode**:
The app's sheet mode in which every field is editable, as the standalone sheet always is. A new character and the builder open in it; the builder's last button, Ready to play, goes to Play mode. The mode is shown and switched by an Edit | Play toggle that the app adds, never printed and absent from the standalone sheet. Saved character data does not record it. It has no roll controls.

**Play mode**:
The app's sheet mode in which the text, number, select and dice fields are locked (read-only, or disabled for selects, and announced as such) so a stray click cannot change the character. Tick boxes and toggles stay clickable and still autosave: the Health, Resolve and Firewall tracks (Crits/Damage, Trauma/Stress, Glitches/Breach), Style, the four Conditions (Wounded, Fatigued, Confused, Unnerved), Credit checks, Radiation, Dependency / tolerance and Overdose, the Hazards, Wrecked? (drone and vehicle), Broken? and the reliability track (weapons), On the NOR, and the Contacts and Rivals tick boxes. An existing character opens in it (from an Edit link or the GM dashboard). Nothing is remembered between characters; opening the builder or loading a file switches to Edit mode first. Clear sheet and Recalculate are hidden in Play mode; New session and New scenario are there, and ask first. Each of the four attributes and twelve skills (not Drive), and the armor, Firewall, ammo and credit boxes, is a click target that rolls at once in the Dice panel, by mouse or by Enter or Space; there are no Roll buttons.

**Condensed view**:
The one-page view of the Character sheet for use in play: identity, attributes and skills, Health, Resolve, Firewall, armor, Style, talents, augments and equipment. Switched by the Full sheet | Condensed toggle and drawn from the full sheet, which holds the data. On a phone, Play mode opens in it until the player has chosen one. Health, Resolve and Firewall show what is left, not the maximum, and an attribute with a Condition shows its stepped-down die.
_Avoid_: Compact sheet, summary, second sheet

**Table** (the Referee's):
The tab of the Referee's page for running the game: Edge, the Game Meters if used, each character's Health, Resolve, Firewall, Style and Conditions, and Rolls as they are made. Everything else is on the Setup tab. Players never see it.
_Avoid_: Dashboard (the whole page), party

**End session**:
The Referee's debrief after a session (core p.274): its questions, answered for each character, put AP and Rep on every sheet. Edge is lost with the session.

**Edge**:
The Referee's pool of points in a group (core p.257). Every Style a player spends on a Roll adds 1; the Referee adds what is spent on talents and takes off what they spend. Start session and End session set it to 0.
_Avoid_: System Edge (PROXIE's, solo only)

**Roster**:
The Referee's list of a Campaign's characters with a summary row each.

### Character creation

**Character builder**:
The guided walk through the rulebook's 13 creation steps. It fills in the sheet and never holds character data of its own.
_Avoid_: Wizard, generator

**Creation step**:
One of the rulebook's 13 ordered stages of making a character, from Humanity type to Contacts. Steps can be revisited in any order.

**Starting kit**:
The free set of gear and apps a Concept grants at creation, picked one from each row of that Concept's table.
_Avoid_: Loadout, starting gear (alone)

**Starting augment allowance**:
The one choice of augments every character begins with (two consumer cybernetics, one military cybernetic or one biomorphic), adjusted by Humanity type and Crew theme.

**Creation budget**:
The fixed number of Steps a character may spend raising attributes and skills at creation.

### Character background

**Humanity type**:
What kind of person the character is: Fabricant, Human, Neo or Ringer. Changes Rep, adjusts attributes or skills, and modifies the Social status roll.
_Avoid_: Race, species

**Social status**:
The character's standing in society: Exile, Cop, Punk, Citizen, Corp or Elite. Rolled, not chosen, with one optional downgrade of a single level.
_Avoid_: Caste, class

**Ringer caste**:
The caste of a Ringer: Security, Labor, Command or Operations. Sets which attribute's skill gets a free step and which biomorphic augment is gained. Used only for Ringers.
_Avoid_: Social status

**Origin**:
The terminal or arcoplex the character comes from, which determines the available Corp authority.

**Corp authority**:
The corporation with local authority over the character's Origin.

**Crew theme**:
An optional group identity that gives one skill step and a piece of gear or a Rep bonus.

**Concept**:
The character's broad archetype (such as Hacker or Tank). Sets the key attribute, a Rep change, a concept talent and three Concept abilities.

**Concept ability**:
One of the three abilities under a Concept. A character starts with one.
_Avoid_: Ability (alone), perk

**Profession**:
A specialisation within a Concept. Names a required skill, two suggested skills and a professional talent.

### Attributes and skills

**Attribute**:
One of Body, Flex, Tech or Cool, each held as a die.

**Key attribute**:
The one attribute of a Concept that can reach D12. All others stop at D10.

**Max**:
The die size of an attribute (D8 is 8). Derived values use Max, not the current die.

**Skill**:
One of thirteen trained abilities, three per attribute plus Drive. Each is held as a die.

**Step**:
One move up or down the die ladder D6, D8, D10, D12. On a Roll, a Step up raises the higher die first until it is a D12, then the other, never above two D12s, and each surplus Step gives 1 Style. A Step down lowers the lower die first, and a D6 stepped down is removed.

**Condition**:
A lasting penalty tied to one attribute (Wounded, Fatigued, Confused, Unnerved). Steps down that attribute's die, not its skills.

**Roll**:
Rolling the attribute die and the skill die (the base dice) for an action. A 6 or higher is a success, a 10 or higher on a single die is two, and a 1 on every base die is a Mishap. A Step modifier changes the dice first; with no dice left it rolls 2D6 and both must show a success. The app rolls on the Worker and writes the Roll to the Roll log. The sheet it was made on then marks the Style spent or gained, and the Condition after a Mishap without gear; the player can change any of them.
_Avoid_: Check, throw

**Push**:
Re-rolling every die except accuracy, ammo and datalink dice, once (twice with some talents), after a Roll that had no mishap on the base dice. Not allowed on a passive roll, or for a Fabricant on a skill below D8. All dice count after the Push. Success with no 1s has no ill effect and its surplus successes can buy Style. Failure costs a Condition (physical for BODY and FLEX, mental for TECH and COOL) and gives 1 Style; with gear, a reliability die is rolled and a 1 lowers reliability one Step. A 1 on any of the roller's own dice after the Push, re-rolled or not, is a fumble, or a jam with gear, and on a hack also a Glitch. The app records the outcome on the same Roll log entry, and the sheet marks the Condition and Style (not reliability); the word is the rulebook's (pushing your roll).

**Pride re-roll**:
A failed Roll made again with an extra D12, once per session, when the character's Pride fits. No Style, and no Push. If it fails too, the character loses their Pride. The app marks it as used on the sheet; New session clears the mark.

**Reroll**:
Taking back the newest roll of an Adventure, with the Style, System Edge, meters, twist and Conditions it changed, and making it again. The player's choice against the rules' advice, so the app warns first. Solo only. A Style spent on the first roll comes back, and is spent again only if the player says so.
_Avoid_: Push and Pride re-roll (which are rules of the game, and have a price)

**Accuracy die** and **Datalink die**:
An extra die added to a Roll for a weapon (accuracy; two for a rare weapon, a burst or a called shot, none for a quick shot) or for hacking (datalink). It is rolled and its successes count, a Step modifier never changes it, and a Push never re-rolls it. A 1 on it is not a Mishap, but after a Push it is a fumble or a jam.

**Helper**:
Another character who helps a Roll. Each helper rolls only their skill die, their successes are added to the roller's, and a 1 on a helper die is not a Mishap for the roller. At most three helpers on one Roll.

**Passive roll**:
A Roll marked passive, such as one made without actively acting. It cannot be Pushed.

**Dice panel**:
The panel in the corner of the sheet, in Play mode, that shows the dice landing in 3D and the result in words. Style to spend on the next Roll is always in view there, up to what the sheet has left and never more than 3. Before a roll it is one row, so that it covers little of the sheet. Its folded "Next roll" line holds what else one Roll adds: Steps, how a weapon is used, a Datalink die and helpers. The Worker decides every Roll; the 3D dice only show it.
_Avoid_: Roll panel

**Check**:
A throw of dice from the sheet that is not a skill Roll: armor, Firewall, ammo or credit. It is written to the Roll log and cannot be Pushed. The app says what it means and never changes the sheet.

**NPC roll**:
A Roll the Referee makes with no character, for an NPC or anything else without a sheet: the roller is shown as Referee, the dice are entered by hand and a label is required. Hidden from the players until the Referee shows it. NPCs have no Style, and a Push costs the Referee 2 Edge.
_Avoid_: Free roll

**Mishap**:
A 1 on every base die: on both, or on the only one. It stops a Push. A single 1 beside another base die is not a Mishap.
_Avoid_: Fumble (a fumble is a 1 after a Push, or a jam when using gear)

**Roll log**:
The Campaign's record of Rolls, newest first, readable with any of its three links. It shows who rolled, what for, the dice, the successes and any mishap, as text. The Referee can clear it; entries older than 30 days are removed automatically.
_Avoid_: History, chat

**Broken**:
The state of being unable to act, reached when Health or Resolve hits zero or when all four Conditions are held. On the sheet it stops every skill Roll except ENDURE; a Broken Fabricant keeps operating.

### Derived values

**Health**, **Resolve**, **Firewall**:
The three damage tracks (physical, mental and digital), each worked out from two attributes' Max.

**Augmentation Limit (AL)**:
How many augment slots a character can carry before suffering permanent stress or damage. Augments cost fractional slots.

**Carrying Capacity (CC)**:
How many item rows a character can carry. Items weigh from a quarter of a row to several rows.

**Contact Pool (CP)**:
The number of Contacts a character can maintain, based on Social status and Rep.

### Reputation and money

**Rep**:
Reputation, a number built from Social status, Humanity type, Concept and some abilities.
_Avoid_: Reputation score, fame

**Rating**:
The die that a Rep falls into: none, D6, D8, D10 or D12.
_Avoid_: Rep rating (acceptable, but use Rating on the sheet)

**Cred**:
Spending power, a die that starts equal to the Rating and can fall below it in play.
_Avoid_: Credit (alone), money

**Credit check**:
A limited number of purchases per session, up to half of Rep, maximum six.

**DMZ Rep**:
A Rep adjustment applied inside demilitarised zones, set by Social status.
_Avoid_: DMZ (alone)

**Style**:
A session resource, from 0 up to a maximum of 10.

**Lifestyle**:
The combined cost of the chosen lifestyle level, dress code and accommodation. If it exceeds Rep, Cred drops one step per point over.

**Session**:
One play session. Resets Credit checks and Pride, and puts Style back to its start. Begun by New session on one sheet, or by the Referee's Start session for every character of a Campaign, which also empties Edge. Never automatic.

**Adventure**:
A solo game run with PROXIE: a campaign row with both Game Meters and its own log, opened by one secret link. It has a Crew, but no Referee and no Join link.
_Avoid_: Solo campaign

**View-only link**:
A second link to an Adventure, made and turned off by its player, that shows its Journal, Crew, Threads and Cast to anyone who has it and lets them change nothing. A lie or secret the player still holds is left out.

**Backup**:
A file holding a whole Adventure, held secrets included, from which its player can start a separate copy.

**Query**:
A yes or no question put to PROXIE at a stated confidence, worded so that YES is the good answer for the player. A NO that can be pushed is open until it is accepted or pushed; every other answer stands at once.

**Journal**:
An Adventure's story in order: its scenes, answers, sheet rolls and meter changes, with the player's notes between them. Downloads as Markdown.
_Avoid_: Log (for the whole story)

**Removed**:
Taken out of the Journal by the player: an entry, a piece of writing or a whole scene. It is gone from the Markdown and the View-only link, stays in a Backup, and can be put back. Meters and System Edge change only if the player asks; sheets, Jobs, tracks and secrets never do.
_Avoid_: Undo (which would reverse everything an entry did), Delete

**Check**:
The one Query every scene starts with: does it begin the way the player expects?

**Threads and Cast**:
An Adventure's two lists: open questions and debts, and the people met, each with a name, an attitude and a location.

**Job**:
What an Adventure's crew is hired to do: client, ask, target, location and payout. An offer until it is taken or turned down. Rolled by PROXIE, or made up by the player, who then takes it at once.

**Lie**:
What a Job's briefing hides. Rolled when the Job is taken, known to the player at once, and held out of the story until it surfaces.

**Close**:
The end of a scene: what happened in it moves the Game Meters, and the Threads and Cast are brought up to date.

**Downtime scene**:
A scene of rest between Jobs. Closing it may lower one meter by one entry, and empties the System Edge.

**Downtime event**:
A roll on the core book's table for what a Downtime scene looks like, solo or at the Referee's Table. Colour only: it changes no numbers.

**Encounter**:
A random card from the core book, drawn when the system spends its Edge on one, or by a group's Referee, for 1 Edge or as one of the shift's own. Four decks, one for each kind of place. Its printed meter changes happen at once.

**After the job**:
The list between a finished job and the next one: rest, debrief, spend AP, next job. It ticks itself off, any of it can be skipped, and it goes when a job is taken or an ordinary scene starts.

**Stop line**:
One line the player leaves on where they are and what is next (PROXIE p.18). Shown at the top of the journal until the next event in the story. Never shown to a viewer or put in the Markdown.

**Debrief**:
The questions asked after a finished Job. Each yes is AP or a change of Rep, added to the character's sheet. It leads to each sheet, where AP buys Advances.

**Advance**:
What AP buys (core p.274): a Step in a skill or an attribute, a talent or a concept ability. Bought on the sheet with Spend AP.

**Held secret**:
Something from a scenario that the player knows and the story does not yet, held like a Lie until it surfaces.

**Track**:
A scenario's own gauge, such as a Heat Meter, which moves a step at a time beside the Game Meters.

**Doctrine**:
How an enemy runs itself: what it prefers, what breaks it, and what it never does.

**Crew**:
The characters of an Adventure, all played by one person. They share its Game Meters and System Edge; each has their own sheet, Style and Conditions.
_Avoid_: Party (a group's characters)

**System Edge**:
The pool PROXIE spends against the crew. Every Style spent on anything adds 1. At 3 or more the system is armed, and it spends after each scene's Check and after each later Twist. A Twist fired by the Check is that spend.

**Styled query**:
A Query on which 1 Style was spent: one Step up, and no push.

**Twist**:
An event from the relevant Game Meter's D10 table, when the die read for the final answer is equal to or under that meter.

**Game Meters**:
Surveillance and survival, from 0. PROXIE reads them for Twists. In a Campaign they are optional: the Referee turns them on and moves them. From 3 they also take Steps off the characters' sheet rolls: surveillance off TECH and COOL, survival off BODY and FLEX.
