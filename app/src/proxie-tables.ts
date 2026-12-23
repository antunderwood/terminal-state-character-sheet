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
