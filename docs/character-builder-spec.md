# Character builder spec

Add a guided option that builds a character using the rulebook's 13 steps of character creation (T.1.0.1, printed p.13). Terms are defined in `GLOSSARY.md`. The rulebook wins over the sheet where they disagree.

## Behaviour

- A "Build character" button in the top bar (under More once the sheet has a name and a concept) opens a panel with 13 step chips (completed steps ticked), Back and Next. Chips allow jumping to any step.
- A step moves on by itself only when its last pick leaves nothing more to do. Steps with optional entries, or choices people rework, wait for Next: Status, Name, Pride, Relationships, Attributes, Lifestyle and Skills.
- Starting the builder asks for confirmation, clears the sheet, then begins at step 1. Reopening resumes at the first incomplete step. The current step and rolled results persist with the sheet.
- The builder writes straight into the sheet fields. The sheet is the only source of truth. Leaving the builder leaves a normal, editable sheet.
- Everything stays in the single HTML file. Rulebook tables are inline data. Nothing here changes print output.
- Derived values update live, because later choices (concept ability, augments) change earlier numbers.

## Steps

| Step | Builder behaviour |
|---|---|
| 1 Humanity type | Roll (D8) or choose. Neo also rolls or chooses a conversion type (D6: Cyke, Modbod, Juvie), kept as a line in the background notes. |
| 2 Social status | Roll first (D10 plus Humanity modifier, D10 as 1 to 10), optional one-level downgrade. Elite may switch to Fabricant. |
| 3 Origin | Roll (D66) or choose, then Corp authority. |
| 4 Crew theme | Optional. Roll (D12) or choose or skip. |
| 5 Name, age, appearance | Roll (2D10 name by Humanity column, age by Humanity, D10 appearance parts, Fabricant D12 chassis) or type. |
| 6 Concept and profession | Roll the Concept (2D10) or choose, choose the Profession. |
| 7 Pride, Problem, Purpose | Suggestion buttons for the Concept, or free text. |
| 8 Relationships | One short sentence per other PC, with Ally and Rival ticks. |
| 9 Attributes, Rep, Cred, Style | Attributes start at D8 with 2 steps up. One more step by dropping exactly one attribute to D6. Fabricant has one extra step up. Ringer must step one attribute down. Only the key attribute can reach D12, all others stop at D10. Steppers show steps left and stop at the limits. Rep, Rating, Cred, Style and derived stats fill from the existing rules. |
| 9b Lifestyle | Existing three dropdowns, with points left against Rep. |
| 10 Skills and talents | Skills start at D6, key attribute skills D8, required profession skill D10, then 2 free steps. Start cap D10 (Ringer required skill may reach D12). Fabricant steps one skill down, Ringer one skill up by caste, Citizen one TECH skill up. Talents: one free Concept ability, the fixed professional talent, plus one general talent for Neos. |
| 11 Augments | Shows the starting augment allowance (2 consumer cybernetics, or 1 military cybernetic, or 1 biomorphic, adjusted by Humanity type and crew 12), Augmentation Limit slots left, and the profession's suggested augments as reminders. Names are typed on the sheet. |
| 12 Gear and apps | The Concept's pick-one starting kit table (5 gear rows plus apps) fills the Gear rows with effect and weight. An option that names a kind of gear (a light weapon, a compact vehicle, a drug of choice) is picked from the core book's list, and the first weapon, armor, drone or vehicle also fills its own block. Rolled quantities stay with the player. Apps fill the Apps rows. The kit is free (assumption: no credit checks at creation). |
| 13 Contacts | Shows Contact Pool, rank budget (rank 1 to 3, 1 point per rank) and the contact categories. Names typed on the sheet. |

## Rules for enforcement

- In the builder, limits are enforced (steppers stop). On the sheet itself the existing warn-never-block behaviour remains.
- Choices the rulebook leaves to the player stay with the player (free skill steps, Citizen TECH step, Fabricant step-down).

## Gear after building

Add gear, in the Gear section of the full sheet and the Equipment block of the condensed view, opens every core book gear list with a search. It works in Edit and in Play. A pick fills the next empty Gear row, and its own weapon, armor, drone or vehicle block if that is empty. Undo takes back the last pick. A starting kit option that names a kind of gear and has no choice yet comes first, and the button counts them.

Each weapon block has an Edit weapon button (Choose weapon while it is empty), on both views. Its window fits and takes off upgrades, changes the weapon, or removes it with its Gear row. An upgrade changes the numbers it names, and changes them back when it comes off. More upgrades than the size allows (p.87) are pointed out, not blocked. Changing to a weapon already in the Gear rows puts the old one back there, and its upgrades, nickname and damage return with it. The × beside a Gear row removes the item and empties its own block. Every one of these has an Undo and works in Play. Costs are shown, but credit is never rolled and Cred never changes.

## Spending AP

Spend AP, in the top bar, beside Advancement points and in the condensed view's Equipment block, lists every advance with its cost, and why one can't be bought. It works in Edit and in Play. A pick changes the sheet at once and takes its AP off; Undo takes back the last one. + and - set the AP a Referee gives. Costs are from p.274: a skill Step, professional talent or general talent 5 AP, an attribute Step 3 AP for each side of the new die, a concept ability 5 AP for each one held, the new one included. Advances are kept when the builder is opened again.

## Data needed

Humanity bands, Neo type bands, names (2D10 by Humanity), age, appearance and chassis tables, Origin D66, Crew D12, Concept 2D10, per Concept Pride, Problem, Purpose suggestions and relationship prompts, per Concept starting kit table, per profession suggested augments.

## Known ambiguities (flagged in the builder)

- Whether starting gear and augments need credit checks at creation. Assumed free.
- Whether crew skill steps may exceed the D10 start cap. Capped at D10.
- Ringer forced attribute drop versus the voluntary drop. D6 is the floor, so they must differ.
- Cred as a die versus a number. The sheet stores the die.
- The Neo "Cred bonus" wording (p.16).

- "Never raise a skill level above 5" (p.274), while skills run D6 to D12 (p.58). D12 is the top.
- An attribute Step to D12 by AP (p.274), while only the key attribute can be D12 (p.51). Kept to the key attribute.

## Out of scope

Full item catalogues for augments, weapons, gear and apps, credit-check tracking at creation, group creation across several sheets, a second page or file.
