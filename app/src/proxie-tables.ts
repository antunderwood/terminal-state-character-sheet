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
