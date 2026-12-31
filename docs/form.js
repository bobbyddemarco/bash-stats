// Pieces shared by the live entry page and the admin page.
import { percent, rankings } from "./liveStats.js?v=817e7851";

export function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

// Fills a drop-down, keeping the current choice if it's still there.
export function fillSelect(select, names, text, placeholder, addText) {
  const chosen = select.value;
  select.replaceChildren(
    new Option(placeholder, ""),
    ...names.map((n) => new Option(text(n), n)),
    ...(addText ? [new Option(addText, "+new")] : []));
  select.value = names.includes(chosen) ? chosen : "";
}

// Name buttons for both teams. Picking someone for one team takes them off
// the other. Expects boxes with ids winners/losers and winnerCount/loserCount.
export function teamPicker(people) {
  const teams = { winners: new Set(), losers: new Set() };
  const byId = (id) => document.getElementById(id);

  function draw() {
    for (const [mine, other, count] of [
      ["winners", "losers", "winnerCount"], ["losers", "winners", "loserCount"],
    ]) {
      byId(mine).replaceChildren(...people.map((name) => {
        const chip = el("button", { type: "button", className: "chip", textContent: name });
        chip.setAttribute("aria-pressed", teams[mine].has(name));
        chip.onclick = () => {
          if (!teams[mine].delete(name)) {
            teams[mine].add(name);
            teams[other].delete(name);
          }
          draw();
        };
        return chip;
      }));
      byId(count).textContent = teams[mine].size ? `(${teams[mine].size})` : "";
    }
  }

  return {
    get: () => ({ winners: [...teams.winners], losers: [...teams.losers] }),
    set(winners = [], losers = []) {
      teams.winners = new Set(winners);
      teams.losers = new Set(losers);
      draw();
    },
  };
}

// Fills the rankings table: every past year plus these live results.
export function drawRankings(site, entries) {
  const past = site.results.map(([, winners, losers]) => ({ winners, losers }));
  const { ranked, unranked } = rankings([...past, ...entries], site.minGames);
  const medals = ["🥇", "🥈", "🥉"];
  const row = (t, place) => el("tr", {},
    el("td", { textContent: place }), el("td", { textContent: t.name }),
    el("td", { textContent: `${t.wins}-${t.losses}` }),
    el("td", { textContent: `${percent(t.wins, t.losses)}%` }));
  document.getElementById("rankings").replaceChildren(
    ...ranked.map((t, i) => row(t, medals[i] ?? i + 1)),
    ...unranked.map((t) => row(t, "–")));
}
