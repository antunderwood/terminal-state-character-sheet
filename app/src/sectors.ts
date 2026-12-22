// The Hub's sectors and the Game Meter levels printed on each one's spread (core rulebook, C.10.0).
export type Sector = { number: number; name: string; surveillance: number; survival: number; page: number };

const sector = (number: number, name: string, surveillance: number, survival: number, page: number): Sector => ({ number, name, surveillance, survival, page });

export const SECTORS: readonly Sector[] = [
  sector(0, "Hub Terminal and Kanopy HQ", 2, 0, 172),
  sector(1, "Commercial Business Zone and Underside", 1, 0, 174),
  sector(2, "Tollman Industrial Park", 0, 0, 178),
  sector(3, "Tri-Point Plaza", 0, 0, 180),
  sector(4, "Stahl Port", 1, 0, 182),
  sector(5, "Monroe Canyon", 3, 0, 186),
  sector(6, "Sherrill Hills", 1, 2, 188),
  sector(7, "Whitmann Valley", 2, 0, 190),
  sector(8, "Delores Estates", 2, 0, 192),
  sector(9, "Belle Tournesol", 2, 0, 196),
  sector(10, "Monument Peak and Panoramaville", 1, 0, 198),
  sector(11, "Schnurr Heights", 1, 1, 202),
  sector(12, "Little Jordania", 0, 0, 204),
  sector(13, "Luker's Gate", 0, 0, 206),
  sector(14, "The Slope", 1, 1, 210),
  sector(15, "The Hollows", 0, 2, 212),
  sector(16, "New Dakota", 2, 3, 214),
];
