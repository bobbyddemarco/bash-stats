// Ranking rules for the live page. These must match generate_bash_stats_site.py
// (tests/live.test.mjs checks that they do).

export function percent(wins, losses) {
  const total = wins + losses;
  if (!total) return 0;
  const p = (wins / total) * 100;
  // Python rounds exact halves to the even number (62.5 -> 62); do the same.
  const low = Math.floor(p);
  return p - low === 0.5 ? (low % 2 ? low + 1 : low) : Math.round(p);
}

// games: [{winners, losers, status}]. Disputed and removed games don't count.
export function rankings(games, minGames) {
  const totals = new Map();
  const add = (name, won) => {
    const t = totals.get(name) ?? { name, wins: 0, losses: 0 };
    won ? t.wins++ : t.losses++;
    totals.set(name, t);
  };
  for (const g of games) {
    if (g.status === "disputed" || g.status === "removed") continue;
    g.winners.forEach((n) => add(n, true));
    g.losers.forEach((n) => add(n, false));
  }
  const rate = (t) => t.wins / (t.wins + t.losses);
  const played = (t) => t.wins + t.losses;
  const sorted = [...totals.values()].sort((a, b) => {
    if (rate(a) !== rate(b)) return rate(b) - rate(a);
    // Ties: more games is better at 50% and up, fewer is better below.
    const more = played(b) - played(a);
    if (more) return rate(a) >= 0.5 ? more : -more;
    return a.name < b.name ? -1 : 1;
  });
  return {
    ranked: sorted.filter((t) => played(t) >= minGames),
    unranked: sorted.filter((t) => played(t) < minGames),
  };
}

// Returns a message to show, or "" if the result is fine to submit. "me" is the
// person entering it; leave it out for the admin, who can enter any game.
export function resultProblem({ game, winners, losers, score }, me) {
  if (!game) return "Pick a game.";
  if (!winners.length) return "Pick at least one winner.";
  if (!losers.length) return "Pick at least one loser.";
  if (winners.some((n) => losers.includes(n))) return "Someone is on both teams.";
  if (me !== undefined && !winners.includes(me) && !losers.includes(me)) {
    return "You can only enter games you played in. Add yourself to a team, or have a player enter it.";
  }
  if (score && !/^\d+(\s*-\s*\d+)+$/.test(score)) return "Score should look like 21-15.";
  return "";
}

// True if this person played, someone else entered it, and nobody has answered yet.
export function needsAnswer(entry, me) {
  return entry.status === "unconfirmed" && entry.by !== me
    && [...entry.winners, ...entry.losers].includes(me);
}

// Leaves out results already copied into the official games file.
export function notOfficial(entries, official) {
  return entries.filter((e) => !official.includes(e.id));
}

// The rows to add to data/games.csv, oldest first. Only results that count.
export function toCsv(entries) {
  const cell = (value) => {
    const text = String(value ?? "").replace(/\s+/g, " ");
    return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = entries
    .filter((e) => e.status === "confirmed" || e.status === "unconfirmed")
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map((e) => [e.year, e.time, e.game, e.winners.join(", "), e.losers.join(", "), e.score, e.notes, e.id]);
  return [["Year", "Time", "Game", "Winning Team", "Losing Team", "Score", "Notes", "Live ID"], ...rows]
    .map((r) => `${r.map(cell).join(",")}\r\n`).join("");
}

// Who checked a result, like "Confirmed by Tommy" or "Disputed by Erik".
export function checkedBy({ status, answeredBy }) {
  if (!answeredBy || !["confirmed", "disputed"].includes(status)) return "";
  return `${status === "confirmed" ? "Confirmed" : "Disputed"} by ${answeredBy}`;
}

// Finds the same result entered in the last 10 minutes, since both teams
// may record the same game.
export function likelyDuplicate(result, entries, now) {
  const same = (a, b) => [...a].sort().join() === [...b].sort().join();
  return entries.find((e) => e.game === result.game
    && now - Date.parse(e.at) < 10 * 60 * 1000
    && same(e.winners, result.winners) && same(e.losers, result.losers));
}

// Tidies a typed name. Commas separate names in games.csv, so they can't be used.
export function cleanName(text) {
  return text.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
}
