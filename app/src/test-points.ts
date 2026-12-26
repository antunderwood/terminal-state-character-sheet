// Ready-made adventures for trying a feature by hand, on staging only (ADR 0015). The solo page plays a point's steps
// through the same requests as a player, so a point is always in a state the app itself makes.
//
// To add one for a new feature or a fix: add an entry to POINTS. {crew}, {job} and {open} in a step are the ids of the
// newest character, job and unanswered NO. Type every die, or a point is not the same twice. Then say in test/test-points.test.ts what must be true there.
export type Step = [method: "POST" | "PUT" | "PATCH", path: string, body?: object];
export type TestPoint = { name: string; try: string; steps: Step[] };

// The variable is in wrangler.jsonc for staging alone. Without it the page has no list and every roll is fair.
export const testPointsOn = (env: { TEST_POINTS?: string }) => env.TEST_POINTS === "on";

// A character with this name fails every new skill roll, without a mishap, so that Push, Pride and Reroll can be tried.
// Those three roll fair dice.
export const UNLUCKY = "Unlucky (first roll always fails)";
export const UNLUCKY_DICE = () => 0.2; // a 2 on a D6 and D8, a 3 on a D10 and D12

const sheet = (name: string, style: number, more: object = {}) => ({
  _v: 1, name, co: "Ghost", pr: "Courier", ht: "Ringer", pd: "I never leave a job half done", ap: "0", rep: "1", cred: "D6", hp: "5", rs: "4", fw: "5",
  bodym: "D8", body: "D8", endure: "D8", force: "D6", melee: "D6", flexm: "D10", flex: "D10", agility: "D8", shoot: "D8", stealth: "D10",
  techm: "D8", tech: "D8", datamine: "D6", fix: "D6", heal: "D6", coolm: "D8", cool: "D8", observe: "D6", persuade: "D6", street: "D8",
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`st${i}`, i < style])),
  ...more,
});
const crew = (name: string, style: number, more: object = {}): Step => ["POST", "/crew", { sheet: sheet(name, style, more) }];
const vex = crew("Vex", 3);
const scene = (title: string): Step => ["POST", "/scenes", { title }];
const ask = (question: string, face: number, more: object = {}): Step => ["POST", "/queries", { question, confidence: "even", meter: "survival", by: "{crew}", typed: [face], ...more }];
const check = ask("Does the scene start the way I expect?", 8, { check: true });
const offer: Step = ["POST", "/jobs", { typed: [2, 1, 4, 5, 6, 2, 8] }];
const take: Step = ["POST", "/jobs/{job}/take", { typed: [7] }];
const playing = [vex, offer, take, scene("The tenement"), check];
const finished: Step[] = [...playing, ["POST", "/closes", {}], ["POST", "/jobs/{job}/finish"]];

export const POINTS: TestPoint[] = [
  { name: "Before the first scene", try: "A character is ready. Roll or write a job, set the meters, start a scene.", steps: [vex] },
  { name: "Job on offer", try: "Take it, turn it down, or roll its target again.", steps: [vex, offer] },
  { name: "Job taken, lie still held", try: "Bring out the lie, or start the first scene.", steps: [vex, offer, take] },
  { name: "Scene waiting for its Check", try: "Make the Check.", steps: [vex, scene("The tenement")] },
  { name: "A NO to accept or push", try: "Accept it, push it or reroll it.", steps: [vex, scene("The tenement"), check, ask("Is the stairwell empty?", 4)] },
  { name: "A twist just fired", try: "Survival is 4 and the last question rolled a 2.", steps: [vex, ["PUT", "/meters", { surveillance: 1, survival: 4 }], scene("The tenement"), check, ask("Is the stairwell empty?", 2), ["POST", "/queries/{open}/accept"]] },
  { name: "Skill roll that fails", try: "Open the sheet and roll any skill: it always fails. Then Push, use Pride or Reroll, which roll fair dice.", steps: [crew(UNLUCKY, 3), scene("The tenement"), check] },
  { name: "No Style left", try: "Spending Style should be out of reach, here and on the sheet.", steps: [crew("Vex", 0), scene("The tenement"), check] },
  { name: "System Edge armed", try: "Edge is 3. Make the scene's Check, and the system spends.", steps: [vex, ["PUT", "/edge", { edge: 3 }], scene("The tenement")] },
  { name: "System about to spend", try: "Roll what the system spends, or draw an encounter.", steps: [vex, ["PUT", "/edge", { edge: 5 }], scene("The tenement"), check] },
  { name: "Last scene of a job", try: "Close the scene and tick Job finished.", steps: playing },
  { name: "Job finished, debrief next", try: "The list under After the job: take downtime, debrief, spend AP, find the next job.", steps: [...finished, ["PUT", "/edge", { edge: 2 }]] },
  { name: "Rested, debrief next", try: "Rest is ticked off and the Edge is empty. Debrief, and the list moves on to AP.", steps: [...finished, ["PUT", "/edge", { edge: 2 }], ["POST", "/scenes", { title: "The bathhouse", downtime: true }], ["POST", "/closes", {}]] },
  { name: "Back after a break", try: "Your line is at the top. Make the Check, and it goes. Leave another at the bottom.", steps: [vex, scene("The tenement"), ["PUT", "/stop", { text: "On the stairs outside unit 9. Next: find out who is inside." }]] },
  {
    name: "Debriefed, AP to spend",
    try: "Press Spend AP. The sheet holds 15 AP, 3 of them from the debrief.",
    steps: [crew("Vex", 3, { ap: "12" }), ...finished.slice(1), ["POST", "/jobs/{job}/debrief", { members: [{ id: "{crew}", ap: [0, 1, 6], rep: [0] }] }]],
  },
  { name: "Downtime scene", try: "Roll a Downtime Event, recover, then close it to empty the system's Edge.", steps: [...finished, ["PUT", "/edge", { edge: 2 }], ["POST", "/scenes", { title: "The bathhouse", downtime: true }]] },
];

// Group Campaigns, on staging's start page. Each step is sent with the Referee's link or that of the nth character, counting
// the characters as they are added. A group's dice cannot be typed, so what a point promises must not depend on them.
export type GroupStep = [who: "gm" | number, method: "POST" | "PUT" | "PATCH", path: string, body?: object];
export type GroupPoint = { name: string; try: string; steps: GroupStep[] };
const player = (name: string, style: number, more: object = {}): GroupStep => ["gm", "POST", "/api/roster/characters", { sheet: sheet(name, style, more) }];
const rolls = (who: number, label: string, attribute: string, more: object = {}): GroupStep => [who, "POST", "/api/rolls", { label, dice: [8, 8], modifier: 0, attribute, ...more }];

export const GROUP_POINTS: GroupPoint[] = [
  {
    name: "Three players at the table",
    try: "The Referee's view in mid-session, with 3 Edge. Then open one of the three from the start page in a second window and roll: the roll, the Style and the Edge show up at the table. Style spent on a talent does too: set the Style under the dice, and a button for it appears. Press Roll for an NPC for dice only you see. Press End session for the debrief: Vex has 4 AP, so 1 more buys an advance. Under Encounters and downtime, draw a card for 1 Edge.",
    steps: [
      player("Vex", 2, { ap: "4" }),
      player("Juno", 4, { co: "Hacker", pr: "Black Hat", hpt0: true, hpt1: true, bodyc: true, rst0: true }),
      player("Moth", 0, { co: "Tank", pr: "Bodyguard", rst0: true, rst1: true, rst2: true, rst3: true, coolc: true, flexc: true }),
      ["gm", "POST", "/api/table/session"],
      rolls(0, "STEALTH", "flex", { styleSpent: 1 }),
      rolls(1, "DATAMINE", "tech", { styleSpent: 2 }),
      rolls(2, "ENDURE", "body"),
      [0, "POST", "/api/rolls", { label: "Armor", check: "armor", dice: [8, 8], modifier: 0 }],
    ],
  },
];
