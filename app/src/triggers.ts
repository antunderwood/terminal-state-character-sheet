// What moves the Game Meters (core T.14.4.2 and T.14.4.3, pp.258 and 259), and the debrief (core p.274), word for word.
// Publisher's text: send only to a valid adventure or Referee link, never in a public page or file.
import type { Meter } from "./proxie";

// changes: what the table allows, lowest first. "+1-2" is a choice of 1 or 2.
export type Trigger = { text: string; changes: readonly number[] };
const t = (text: string, ...changes: number[]): Trigger => ({ text, changes });

export const TRIGGERS: Record<Meter, readonly Trigger[]> = {
  surveillance: [
    t("Minor crime (trespass, small theft)", 1),
    t("Cybercrime detectable by sysops", 1),
    t("Violence with witnesses or cameras", 1, 2),
    t("Publicly visible felonies, explosions, assassinations", 2),
    t("Failed Breach attempt", 1),
    t("Detected unauthorized meshwork activity", 1),
    t("Triggering ICE, AI sentience, or a daemon", 1, 2),
    t("Compromising major meshwork nodes", 2),
    t("Confrontations in surveilled areas", 1),
    t("Recognizable gear, vehicles, or cybernetics", 1),
    t("Fleeing the scene under alert", 1),
    t("Leaving obvious forensic evidence", 1, 2),
    t("Civilians reporting suspicious behavior", 1),
    t("Contacts questioned or detained", 1),
    t("The PCs gain a notorious reputation", 1, 2),
    t("Behavioral anomaly detected", 1),
    t("Caused a Glitch or raised the AI sentience level", 1),
    t("Corporate/bureaucratic escalation", 1),
    t("Blackouts, infrastructure sabotage", 2),
    t("Killing or kidnapping high-value targets", 2),
    t("Overnet system intrusion", 2),
    t("Entering the Dark Web unintentionally", 2),
    t("Laying low for a shift in a safehouse", -1),
    t("Bribing officials or hacking log files", -1),
    t("Changing identities, gear, or avatars", -1, -2),
    t("High-tier anonymization", -2),
  ],
  survival: [
    t("Non-fatal injury", 1),
    t("Mental trauma", 1, 2),
    t("Fatal critical injury", 2),
    t("Loss of a vital tool or personal gear", 1),
    t("Being cut off from power/supply lines", 1),
    t("Losing all remaining resources (broken, empty, starving)", 2),
    t("Staying active without rest (social or physical)", 1),
    t("Sleepless night or intense chase", 1),
    t("Repeated overexertion in a single session", 1, 2),
    t("Major argument or team fracture", 1),
    t("Losing an ally, contact, or safe place", 1),
    t("Betrayal, deep despair, or psyche-shaking event", 2),
    t("Traversing hostile terrain", 1),
    t("Long-term exposure to pollution, radiation, or toxins", 1, 2),
    t("Being trapped in a hostile zone with no help", 2),
    t("Taking on an additional job before recovering", 1),
    t("Splitting up the crew under dangerous conditions", 1),
    t("Staying “on the run” with no Downtime", 2),
    t("Decent rest, basic supplies restored", -1),
    t("Proper medical care, therapy, replenishment", -1, -2),
    t("Securing a safehouse, reconciling with a contact", -1),
    t("Major recovery scene (holiday, sanctuary, major help)", -2),
  ],
};

// Each yes is worth 1. The two about deeds come from the text above the Rep questions. Solo, "session" reads as the job (PROXIE p.19).
export const DEBRIEF = {
  ap: [
    "Did the PC participate in the session?",
    "Did the PC overcome a difficult challenge, to help the group reach its current goal?",
    "Did the PC put themself or the group at risk because of their Problem?",
    "Did the PC learn something new about themself or another PC?",
    "Did the PC sacrifice or risk something for another character?",
    "Did the PC act in accordance with their Pride?",
    "Did the PC work toward advancing/achieving their purpose?",
  ],
  rep: [
    { text: "Something generally considered memorable, and publicly recognized", change: 1 },
    { text: "Did you successfully resolve a sector Plot Hook during the game session?", change: 1 },
    { text: "Did you call in a favor or repay a debt during the game session?", change: 1 },
    { text: "Did your name or likeness spread through the rumor networks by session’s end?", change: 1 },
    { text: "Did you earn more than your current Rep’s Pay Rate multiplier (core p.53)?", change: 1 },
    { text: "Something generally considered destructive, and publicly recognized", change: -1 },
    { text: "Did you fail to resolve any known Plot Hooks during the game session?", change: -1 },
    { text: "Were you caught committing a crime or causing a Glitch during the game session?", change: -1 },
  ],
} as const;
export const PAY_QUESTION = 4;

// What one character's yes answers earn: ap and rep list the rows ticked. Null when they are not that.
export function earned(answer: { ap?: unknown; rep?: unknown } | null | undefined): { ap: number; rep: number } | null {
  const yes = (value: unknown, questions: number) => Array.isArray(value) && new Set(value).size === value.length && value.every((v) => Number.isInteger(v) && v >= 0 && v < questions);
  if (!yes(answer?.ap, DEBRIEF.ap.length) || !yes(answer?.rep, DEBRIEF.rep.length)) return null;
  return { ap: (answer!.ap as number[]).length, rep: (answer!.rep as number[]).reduce((sum, i) => sum + DEBRIEF.rep[i].change, 0) };
}

// Whether the job's payout beats the Pay Rate (PROXIE p.19). lie 4 is "The payment doesn't exist." A job the player made up has no payout roll.
export function payHint(payout: number | null, lie: number): string {
  if (lie === 4) return "No: the payment did not exist.";
  if (payout === null) return "Judge it by the pay you wrote down, or ask PROXIE.";
  if (payout <= 3) return "No: short pay and fair rates do not clear it.";
  if (payout === 4 || payout === 10) return "Yes: this payout clears it.";
  if (payout === 8) return "Only if you kept it quiet.";
  if (payout === 9) return "Not yet: a promise is not payment. Log it in Threads, and count it when it is paid.";
  return "It is not Creds, so ask PROXIE whether it came out ahead of your rate.";
}
