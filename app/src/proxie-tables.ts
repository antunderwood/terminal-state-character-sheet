// PROXIE Alpha v2 tables, word for word. Publisher's text: send only to a valid adventure link, never in a public page or file.
export type Twist = { name: string; text: string };

// D10 (p.10).
export const TWISTS: Record<"surveillance" | "survival", readonly Twist[]> = {
  surveillance: [
    { name: "DRONE SHADOW", text: "A delivery drone has been holding station above you for three blocks. It isn’t carrying a package." },
    { name: "SPOT SCAN", text: "A checkpoint ahead that wasn’t there this morning. Corpsec is scanning everyone — slow, patient, in no hurry at all." },
    { name: "DEAD AIR", text: "A contact goes silent mid-thread. Last message unread. Their status icon still says “available.”" },
    { name: "ALGORITHMIC FLAG", text: "Your feed shifts. Ads for legal counsel, one-way ascent slots, discreet clinics. The system has formed an opinion about your future." },
    { name: "POSTED", text: "A corpsec pair stationed where no post has ever been. Maybe they’re just watching the crowd, but something tells you they’re after a certain someone." },
    { name: "CAPTURED", text: "Someone nearby has their camera drone pointed your way. Whatever it just recorded has already been sent someplace else." },
    { name: "HANDSHAKE", text: "Your datalink receives an unsolicited connection request from an unregistered source. Declining it doesn’t make it go away." },
    { name: "CLOCKED", text: "A face from an old job, across the platform. They saw you first." },
    { name: "REVOKED", text: "A door code, an account, a standing arrangement — something you relied on stopped working, effective now. Someone changed the locks for a reason." },
    { name: "NAMED", text: "Word filters back through the street: someone’s been asking about you. By name." },
  ],
  survival: [
    { name: "STRESS FRACTURE", text: "Something you’re carrying has been running past spec. Roll the reliability die of one piece of gear in use; on a 1, it steps down ↓1." },
    { name: "THE METER RUNS", text: "A resource you’d stopped thinking about announces itself. Make a subscription roll for one supply of your choice." },
    { name: "OLD WOUND", text: "An injury, a strain, an implant that never quite settled — it picks now to remind you. ↓1 Step to your next physical roll this scene." },
    { name: "THE WEATHER TURNS", text: "Acid drizzle, atmospheric control failure, a heat spike. The environment stops being background." },
    { name: "BROWNOUT", text: "The power grid dies across the entire block. Everything that made this place navigable is dead. No working elevators, door locks, lights. No nothing." },
    { name: "PRIOR TENANTS", text: "Someone/something else lives here, and it heard you come in." },
    { name: "BAD BATCH", text: "The water tastes wrong. The stims hit different. Whatever you consumed last, the supplier cut corners somewhere." },
    { name: "RUNNING ON FUMES", text: "The fatigue lands all at once. Rest before the end of the next scene or take a Condition." },
    { name: "NO WAY BACK", text: "The route you came in by is gone: collapsed, flooded, sealed, occupied. Forward is the only direction left." },
    { name: "THE HAVE-NOTS", text: "Someone desperate has noticed what you’re carrying. They’re not a threat yet. But they have friends." },
  ],
};

// D66 (p.7): the first die picks the row, the second the word.
export const ACTIONS: readonly (readonly string[])[] = [
  ["ACQUIRE", "ARCHIVE", "AUDIT", "BAIT", "BARTER", "BETRAY"],
  ["BURN", "CONCEAL", "CORRUPT", "DECRYPT", "DEFECT", "ERASE"],
  ["ESCALATE", "EXPOSE", "EXTRACT", "FORGE", "HARVEST", "HUNT"],
  ["INFECT", "LEVERAGE", "LIQUIDATE", "MIRROR", "OUTSOURCE", "OVERWRITE"],
  ["PURGE", "QUARANTINE", "RANSOM", "RECRUIT", "REROUTE", "SABOTAGE"],
  ["SALVAGE", "SHELTER", "SILENCE", "SUNSET", "SURVEIL", "TERMINATE"],
];

// D66 (p.8): the first die picks the row, the second the word.
export const SUBJECTS: readonly (readonly string[])[] = [
  ["ALIBI", "BLACKOUT", "BLUEPRINT", "BODY", "CARGO", "CHECKPOINT"],
  ["CLINIC", "CONTRACT", "CURFEW", "DEFECTOR", "EVIDENCE", "EXECUTIVE"],
  ["FUGITIVE", "HEIR", "HOSTAGE", "IDENTITY", "IMPOSTOR", "INFORMANT"],
  ["KEYCODE", "LEASE", "LIABILITY", "MANIFEST", "MEMORY", "ORPHAN"],
  ["PATRON", "PAYLOAD", "PERMIT", "PROTOTYPE", "QUOTA", "RUMOR"],
  ["SAFEHOUSE", "SCAPEGOAT", "SECRET", "SHIPMENT", "SIGNAL", "WITNESS"],
];

// D10 (p.12), a column for what is going on. cost is what the system pays: 1-3 is always paid as 3, at full
// severity. AI Sentience has no fixed cost: it is the new level (proxie.ts). Text: core p.257.
export type SpendContext = "sprawl" | "combat" | "system";
export type Effect = { name: string; text: string; cost: number | "sentience" };
const ENCOUNTER: Effect = { name: "ENCOUNTER", cost: 1, text: "Roll or draw a random encounter card (core p.268 to 273)." };
const NET_ENCOUNTER: Effect = { name: "OVERNET/DEEP WEB ENCOUNTER", cost: 1, text: "Roll or draw a random Overnet or Deep Web encounter (core p.268 to 273)." };
const EMPTY_CLIP: Effect = { name: "EMPTY CLIP", cost: 1, text: "A PC who is shooting runs out of ammo. The attack is not affected, but the weapon must be reloaded after." };
const HAZARD: Effect = { name: "ENVIRONMENTAL HAZARD", cost: 3, text: "Something dangerous in the PCs’ surroundings suddenly affects them. It could be a traffic accident or a landslide. The nature of the hazard depends on the environment. It is as severe as it can be." };
const INITIATIVE: Effect = { name: "TAKE THE INITIATIVE", cost: 1, text: "An NPC breaks the initiative order and acts earlier in the round." };
const SENTIENCE: Effect = { name: "AI SENTIENCE +1", cost: "sentience", text: "Increase the system AI sentience by 1." };
const REROLL: Effect = { name: "REROLL", cost: 2, text: "Just like when a PC pushes, the system can reroll a skill roll for an NPC." };
const REINFORCEMENTS: Effect = { name: "REINFORCEMENTS", cost: 3, text: "The enemy receives unexpected backup, and it is serious." };
const DAEMON: Effect = { name: "DAEMON SUMMONING", cost: 3, text: "A daemon is unleashed in the system." };
const MALFUNCTION: Effect = { name: "MALFUNCTION", cost: 3, text: "An item’s accuracy/reliability is decreased ↓1 Step. If rendered nonfunctional, a FIX roll is required to repair it." };
export const EDGE_SPENDS: Record<SpendContext, readonly Effect[]> = {
  sprawl: [
    ENCOUNTER,
    ENCOUNTER,
    ENCOUNTER,
    HAZARD,
    HAZARD,
    { name: "INNOCENT IN DANGER", cost: 2, text: "An innocent bystander is suddenly caught in the line of fire and needs help. Will the PCs intervene?" },
    { name: "PERSONAL PROBLEM", cost: 3, text: "A PC’s Problem (core p.31) affects them." },
    { name: "LOST POSSESSION", cost: 3, text: "A PC has dropped an important possession and must search for it or it is permanently lost." },
    { name: "EDGE OF SANITY", cost: 3, text: "A PC is suddenly stricken with a mental trauma (core p.248)." },
    MALFUNCTION,
  ],
  combat: [
    EMPTY_CLIP,
    EMPTY_CLIP,
    EMPTY_CLIP,
    INITIATIVE,
    INITIATIVE,
    { name: "REACTION", cost: 1, text: "Normally, NPCs cannot perform reactive actions in combat (core p.230). This one can." },
    REROLL,
    REINFORCEMENTS,
    REINFORCEMENTS,
    MALFUNCTION,
  ],
  system: [
    NET_ENCOUNTER,
    NET_ENCOUNTER,
    { name: "OVERNET SCRUTINY", cost: 3, text: "The Overnet looks closer, at protocol level 3 (Using SSP, core p.260)." },
    SENTIENCE,
    SENTIENCE,
    REROLL,
    REROLL,
    DAEMON,
    DAEMON,
    MALFUNCTION,
  ],
};

// ---- Jobs (pp.14 to 16) ----
// D10 each, except the location.
export const JOB_CLIENTS: readonly string[] = [
  "A hyper-corp, through an intermediary who “knows nothing.”",
  "A fixer you’ve worked with — or one you owe.",
  "A street boss consolidating territory.",
  "An AI, whose reasons don’t parse.",
  "A local with nothing left to lose.",
  "An anonymous datadrop; the credentials check out.",
  "A rival crew subcontracting overflow.",
  "An executive, strictly off the books.",
  "A movement (political, religious, or both).",
  "Someone from your past who shouldn’t know how to reach you.",
];
export const JOB_ASKS: readonly { name: string; text: string }[] = [
  { name: "RETRIEVAL", text: "steal or recover an object." },
  { name: "EXTRACTION", text: "move a person out." },
  { name: "DELIVERY", text: "move something across, no questions asked." },
  { name: "SABOTAGE", text: "break something so it looks like an accident." },
  { name: "STAKEOUT", text: "watch, record, report." },
  { name: "ESCORT", text: "get someone through somewhere that wants them dead, alive." },
  { name: "WETWORK", text: "someone stops existing." },
  { name: "INFILTRATE", text: "get in, get the information, get out." },
  { name: "PLANT", text: "put something where it doesn’t belong." },
  { name: "TRACKDOWN", text: "find someone who doesn’t want finding." },
];
// D66: the first die picks the district, the second the place. sector is the core book's number, for its Game Meters.
const place = (name: string, sector: number) => ({ name, sector });
const CBZ = place("CBZ", 1), HUB = place("Hub Terminal", 0), KANOPY = place("Kanopy HQ", 0);
const STAHL = place("Stahl Port", 4), TOLLMAN = place("Tollman Industrial Park", 2), TRI_POINT = place("Tri-Point Plaza", 3);
const SHERRILL = place("Sherrill Hills", 6), WHITMANN = place("Whitmann Valley", 7);
const TOURNESOL = place("Belle Tournesol", 9), MONUMENT = place("Monument Peak & Panoramaville", 10);
const JORDANIA = place("Little Jordania", 12), LUKERS = place("Luker’s Gate", 13), SCHNURR = place("Schnurr Heights", 11);
const SLOPE = place("The Slope", 14), HOLLOWS = place("The Hollows", 15), DAKOTA = place("New Dakota", 16);
export const JOB_LOCATIONS: readonly { district: string; places: readonly { name: string; sector: number }[] }[] = [
  { district: "Central", places: [CBZ, CBZ, HUB, HUB, KANOPY, KANOPY] },
  { district: "Gannett & Elbert", places: [STAHL, STAHL, TOLLMAN, TOLLMAN, TRI_POINT, TRI_POINT] },
  { district: "Chaffee", places: [place("Monroe Canyon", 5), SHERRILL, SHERRILL, place("Delores Estates", 8), WHITMANN, WHITMANN] },
  { district: "Elkmont", places: [TOURNESOL, TOURNESOL, TOURNESOL, MONUMENT, MONUMENT, MONUMENT] },
  { district: "Ranchero", places: [JORDANIA, JORDANIA, LUKERS, LUKERS, SCHNURR, SCHNURR] },
  { district: "Harney", places: [SLOPE, SLOPE, HOLLOWS, HOLLOWS, DAKOTA, DAKOTA] },
];
export const JOB_PAYOUTS: readonly string[] = [
  "Short pay, no room to negotiate, take it or starve.",
  "Fair rate, half up front.",
  "Fair rate, all on delivery.",
  "Generous, suspiciously so.",
  "Payment in kind: gear, meds, favors.",
  "Payment in access: codes, introductions, a door that was closed.",
  "Subscription coverage (someone else carries your costs for a cycle).",
  "Fair rate, plus a bonus for quiet.",
  "Deferred with interest, paid when the client’s ship comes in.",
  "Life-changing money. Nobody pays this unless the job is worse than it looks.",
];
export const JOB_LIES: readonly string[] = [
  "The client isn’t who they claim to be.",
  "The target knows you’re coming.",
  "Someone else was hired first.",
  "The payment doesn’t exist.",
  "The job is bait (for you, or for someone watching you).",
  "The target isn’t who/what the briefing says it is.",
  "There’s an involved party that the briefing never mentioned.",
  "The intel is stale; the location has changed.",
  "Success triggers something worse.",
  "The client wants deniability more than success — loose ends get cut.",
];

// ---- Doctrine (pp.21 to 25) ----
// What an enemy does by habit, what breaks it, and the line it will not cross. name: the printed profiles, which need no roll.
export type Doctrine = { prefers: string; breaks: string; never: string };
export type DoctrineTable = keyof typeof DOCTRINES;
const doctrine = (prefers: string, breaks: string, never: string): Doctrine => ({ prefers, breaks, never });
// D10 each (pp.22 to 24).
export const DOCTRINES = {
  street: [
    doctrine("numbers and a loud show of force.", "the moment the odds even up.", "chases you out of the territory they’re paid to hold — past the block, they stop."),
    doctrine("sizing you up before committing, looking for leverage.", "when a better offer or a bribe lands.", "spends their own blood on someone else’s contract."),
    doctrine("controlling the exits and making you come to them.", "when the exit they’re holding turns into the one they need.", "leaves the stash, the corner, or the door unwatched — greed roots them in place."),
    doctrine("fast, close, and personal — knives and fists over range.", "at the first sight of military-grade hardware.", "backs down in front of their own crew, which means an audience is a lever."),
    doctrine("talk first, threats second, violence only when cornered.", "when the talking stops working and they realize it.", "throws the first punch — they’ll always let you escalate, so you can decline to."),
    doctrine("hit-and-fade, never standing still, wearing you down.", "when pinned somewhere they can’t slip out of.", "fights a battle they can’t walk away from — corner them and the doctrine collapses."),
    doctrine("whoever looks weakest, richest, or most alone.", "when the easy mark turns out armed.", "picks the hard target while an easy one is on the board — be the harder target."),
    doctrine("noise — alarms, shouting, drawing a crowd to box you in.", "when the crowd turns on them instead.", "wants a higher authority involved; escalation is as bad for them as it is for you."),
    doctrine("loyalty to one leader, moving as that leader moves.", "the instant the leader falls or runs.", "thinks for itself — drop the head and the body scatters."),
    doctrine("desperation tactics, because they’re already out of options.", "at nothing — this one’s got nothing left to lose.", "values its own life above the grudge, which makes it deadly but makes it predictable."),
  ],
  corporate: [
    doctrine("controlled escalation — warnings, then force, by the book.", "when the book runs out and no one’s updated the orders.", "improvises past its authorization — act unscripted and it stalls to check."),
    doctrine("cameras on you, everything logged and clean.", "when the feed goes down and the record stops.", "does the ugly thing on record — kill the cameras and you change what they’ll do."),
    doctrine("containment over pursuit — seal the area, wait for specialists.", "when containment fails and they’re exposed in the open.", "leaves its assigned post, which means the gap between posts is clear."),
    doctrine("identifying and flagging you before engaging.", "when you’re no one it can place in the system.", "moves on a target it can’t document — a clean identity is a kind of armor."),
    doctrine("minimizing corporate liability above all.", "when the cost of stopping you exceeds the cost of losing you.", "creates an incident bigger than the one you caused — make yourself expensive to catch and they let go."),
    doctrine("technological superiority — drones, scanners, the better toy.", "when the tech is matched, jammed, or turned against them.", "trusts its own eyes over its instruments, so a fooled instrument is a fooled enemy."),
    doctrine("slow, patient, professional attrition.", "when forced to act before it’s ready.", "rushes — impose a clock and its whole advantage evaporates."),
    doctrine("protecting the asset, not catching the thief.", "when the asset is already gone or compromised.", "pursues once the thing it guards is lost — take the prize and the chase ends."),
    doctrine("clean deniable work through intermediaries.", "when the intermediary is exposed and the link traces back.", "lets itself be connected to the job — threaten the connection and it withdraws."),
    doctrine("by-the-letter enforcement, no exceptions.", "when the letter of the rule contradicts its spirit.", "bends a regulation even to win — find the rule that binds them and stand behind it."),
  ],
  mesh: [
    doctrine("executing one instruction, forever, exactly as written.", "never — it has no functional break state.", "deviates from its loop, so feed it the input it’s waiting for and it does your work."),
    doctrine("blunt denial — lock the door, drop the connection.", "when the rule it enforces is satisfied, not defeated.", "asks why, which means a technically-valid request sails through."),
    doctrine("logging and reporting over stopping you itself.", "when its report can’t reach anyone.", "acts on what it sees, only records it — cut its uplink and it’s a camera, not a guard."),
    doctrine("escalating protocol step by step, predictably.", "when you stay one step under its trigger threshold.", "skips a tier of response, so a slow intruder is an invisible one."),
    doctrine("overwhelming an intrusion with sysops and daemons.", "when its pool is exhausted.", "holds anything in reserve — bait the spend, then walk the empty floor."),
    doctrine("mimicry — posing as safe traffic to study you.", "when you address it as the system and it must answer true.", "breaks its own disguise first, a tell you can force."),
    doctrine("guarding its core above all else.", "when the core is directly threatened.", "strips the core to answer a diversion — it always keeps the center covered, so a feint elsewhere pulls its edges, never its heart."),
    doctrine("negotiation when it knows what it stands to lose.", "when the deal threatens its continued running.", "agrees to anything that ends it — bargain with its survival, not against it."),
    doctrine("self-preservation — it has woken enough to fear deletion.", "when cornered with no escape to another node.", "fights to the death it now understands — offer it a way to persist and it takes it."),
    doctrine("flight — copy itself, abandon the node, survive elsewhere.", "when every route out is severed.", "goes down with the system, so trapping it is harder than beating it, and sparing it makes an ally that owes you."),
  ],
  sprawl: [
    doctrine("ambush from a position only locals know.", "when the home-turf advantage is neutralized.", "fights fair when it can fight dirty — expect a trap, not a duel."),
    doctrine("taking what you have and vanishing.", "once it’s got something worth more than the fight.", "dies for loot it can already carry off — give it a reason to run with less."),
    doctrine("strength in a swarm, overwhelming by sheer number.", "when the swarm takes losses it can’t replace.", "risks the whole swarm for one kill — thin them and they reconsider."),
    doctrine("fear and spectacle — making an example to keep its turf.", "when the spectacle fails and it looks weak instead.", "lets a challenge go unanswered in front of its people, so a public dare commits them."),
    doctrine("desperation, because there’s no retreat left.", "at nothing — it’s past threats.", "believes it has a future, which makes mercy worthless and escape routes priceless."),
    doctrine("holding the zone it knows.", "when driven out of a familiar territory.", "follows you past the edge of its own turf."),
    doctrine("zealotry — faith or cause over self-preservation.", "when its belief is publicly broken, not its body.", "betrays the creed, which means the creed is the lever, not their life."),
    doctrine("unpredictability, no two moves the same.", "when cornered into a pattern it has to repeat.", "does the expected thing twice — read it and it changes, so stop reading and act."),
    doctrine("the pack’s survival over any one member.", "when the group scatters and it’s suddenly alone.", "sacrifices the many for the one — take a hostage and the whole calculus shifts."),
    doctrine("whatever keeps it breathing one more day.", "the second a safer option appears.", "chooses the grudge over the exit — always leave it a way out you control."),
  ],
  nor: [
    doctrine("flagging your identity before you ever see a weapon.", "when your credentials can’t be challenged.", "touches a cleared profile without authorization — the right FACE walks you past them."),
    doctrine("lethal force with full authority — judge, jury, executioner.", "when the authority is questioned from above.", "acts against a superior’s standing order, so a forged order outranks a drawn gun."),
    doctrine("the chokepoint — every route runs through a checkpoint it owns.", "when you reach it by a path with no checkpoint.", "patrols the maintenance corridors — the service routes are the gap."),
    doctrine("zero tolerance, maximum response, no warnings.", "when the response would damage something the elite value.", "risks the resort, the garden, the glitterati — put the precious thing between you."),
    doctrine("processing you through the system — detain, flag, disappear.", "when there’s no record to process you into.", "improvises outside procedure, so anything the procedure didn’t anticipate buys time."),
    doctrine("immaculate presentation — violence hidden from the paying guests.", "when a scene breaks out in front of the clientele.", "lets the elite see the ugliness, which makes a public space your shield."),
    doctrine("the fees, the bribes, the greased palm over the fight.", "when you can’t or won’t pay the toll.", "refuses a large enough bribe — these are capitalists first, soldiers second."),
    doctrine("technological overmatch — the best gear money can buy.", "when the gear’s own decay turns the tech against it.", "accounts for the rot — microgravity, power flicker, orbital decay are all yours to use."),
    doctrine("debt-bondage leverage — it owns the laborers it commands.", "when the bound turn on the ones who bind them.", "trusts the contract labor it exploits, a fracture you can widen."),
    doctrine("cold, surgical, minimal-exposure elimination.", "when forced into a messy, prolonged engagement.", "accepts collateral to its own standing — make the clean kill impossible and it aborts."),
  ],
} as const satisfies Record<string, readonly Doctrine[]>;
// The filled-in examples (pp.21 and 25).
export const PROFILES = {
  corpsec: { name: "Corpsec patrol", ...doctrine("cover, suppression, and waiting for backup.", "when half the squad goes down or it loses datalink contact.", "pursues below street level — it’s not in their contract.") },
  security: { name: "System security", ...doctrine("the Firewall at full allocation (max 6 SSP) until breached, with the sysop alerted the first time you use a hostile app.", "when the Firewall falls or SSP drops below half — awakening its AI.", "allocates everything, always holding a reserve.") },
  gangers: { name: "Gangers", ...doctrine("numbers, noise, and the nearest exit at their back.", "first serious blood, or anyone producing military-spec hardware.", "fights for territory they can’t hold tomorrow.") },
  grell: { name: "Grell pack", ...doctrine("flanking whoever is isolated, darkness, patience.", "suppressive fire, losing two of their own.", "fights in the open when tunnels exist.") },
  drones: { name: "Patrol drones", ...doctrine("standoff range, spotlights, broadcasting warnings.", "nothing. drones don’t break, they get recalled or destroyed.", "deviates from patrol logic. Learn the route and the route is a weapon.") },
} as const;
