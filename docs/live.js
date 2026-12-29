import { cleanName, likelyDuplicate, percent, rankings, resultProblem } from "./liveStats.js";
import { store } from "./demoStore.js";

const DEMO_CODE = "demo"; // Not a secret: the real code will be checked by the database.
const ME_KEY = "bashLiveMe";
const $ = (id) => document.getElementById(id);

const site = await (await fetch(new URL("liveData.json", import.meta.url))).json();
const hidden = new Set(site.people.filter((p) => !p.show).map((p) => p.name));
const uncounted = new Set(site.games.filter((g) => !g.counts).map((g) => g.name));
const gameLabels = new Map(site.games.map((g) => [g.name, g.label]));
const label = (game) => gameLabels.get(game) ?? game;

let state;
let me = localStorage.getItem(ME_KEY);
let winners = new Set();
let losers = new Set();

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const byText = (a, b) => a.localeCompare(b);
const allPeople = () => [...site.people.map((p) => p.name), ...state.people].sort(byText);
const allGames = () => [...site.games.map((g) => g.name), ...state.games]
  .sort((a, b) => byText(label(a), label(b)));

// Asks for a new name. Returns the existing spelling if it's already listed,
// or null if cancelled.
function askForName(question, existing, save) {
  const name = cleanName(prompt(question) ?? "");
  if (!name) return null;
  const match = existing.find((n) => n.toLowerCase() === name.toLowerCase()
    || label(n).toLowerCase() === name.toLowerCase());
  if (match) return match;
  save(name);
  return name;
}

const newPerson = () => askForName(
  "Name? If two people share a first name, add a last initial, like Kevin K.",
  allPeople(), store.addPerson);

function fillSelect(select, names, text, placeholder, addText) {
  const chosen = select.value;
  select.replaceChildren(
    new Option(placeholder, ""),
    ...names.map((n) => new Option(text(n), n)),
    new Option(addText, "+new"));
  select.value = names.includes(chosen) ? chosen : "";
}

function drawTeam(box, mine, other) {
  const chips = allPeople().map((name) => {
    const chip = el("button", { type: "button", className: "chip", textContent: name });
    chip.setAttribute("aria-pressed", mine.has(name));
    chip.onclick = () => {
      if (!mine.delete(name)) {
        mine.add(name);
        other.delete(name);
      }
      drawTeams();
    };
    return chip;
  });
  const add = el("button", { type: "button", className: "chip add", textContent: "+ New person" });
  add.onclick = () => {
    const name = newPerson();
    if (!name) return;
    mine.add(name);
    other.delete(name);
    drawTeams();
  };
  box.replaceChildren(...chips, add);
}

function drawTeams() {
  drawTeam($("winners"), winners, losers);
  drawTeam($("losers"), losers, winners);
  $("winnerCount").textContent = winners.size ? `(${winners.size})` : "";
  $("loserCount").textContent = losers.size ? `(${losers.size})` : "";
}

function drawResults() {
  const items = [...state.entries].reverse().map((e) => {
    const item = el("li", {},
      el("strong", { textContent: label(e.game) }), ` · ${e.time} `,
      el("span", { className: "tag", textContent: "unconfirmed" }), el("br"),
      `${e.winners.join(", ")} beat ${e.losers.join(", ")}${e.score ? ` (${e.score})` : ""}`, el("br"),
      el("small", { textContent: `Entered by ${e.by}${e.notes ? ` · ${e.notes}` : ""}` }));
    if (e.by === me) {
      const remove = el("button", { type: "button", className: "link", textContent: "Remove" });
      remove.onclick = () => {
        if (confirm("Remove this result?")) store.removeResult(e.id);
      };
      item.append(" ", remove);
    }
    return item;
  });
  $("results").replaceChildren(...(items.length ? items : [el("li", { textContent: "Nothing yet." })]));
}

function drawRankings() {
  const past = site.results.map(([game, w, l]) => ({ game, winners: w, losers: l }));
  const { ranked, unranked } = rankings([...past, ...state.entries], hidden, uncounted, site.minGames);
  const medals = ["🥇", "🥈", "🥉"];
  const row = (t, place) => el("tr", {},
    el("td", { textContent: place }), el("td", { textContent: t.name }),
    el("td", { textContent: `${t.wins}-${t.losses}` }),
    el("td", { textContent: `${percent(t.wins, t.losses)}%` }));
  $("rankings").replaceChildren(
    ...ranked.map((t, i) => row(t, medals[i] ?? i + 1)),
    ...unranked.map((t) => row(t, "–")));
}

function draw() {
  $("join").hidden = Boolean(me);
  $("enter").hidden = !me;
  $("meName").textContent = me ?? "";
  fillSelect($("who"), allPeople(), (n) => n, "Tap to choose", "+ I'm not listed");
  fillSelect($("game"), allGames(), label, "Tap to choose", "+ Add a new game");
  drawTeams();
  drawResults();
  drawRankings();
}

$("who").onchange = () => {
  if ($("who").value === "+new") $("who").value = newPerson() ?? "";
};

$("game").onchange = () => {
  if ($("game").value === "+new") {
    $("game").value = askForName("What's the game called?", allGames(), store.addGame) ?? "";
  }
};

$("joinForm").onsubmit = (event) => {
  event.preventDefault();
  if ($("code").value.trim().toLowerCase() !== DEMO_CODE) {
    $("joinMessage").textContent = `That code isn't right. For this demo, it's "${DEMO_CODE}".`;
    return;
  }
  if (!$("who").value) {
    $("joinMessage").textContent = "Pick your name.";
    return;
  }
  $("joinMessage").textContent = "";
  me = $("who").value;
  localStorage.setItem(ME_KEY, me);
  draw();
};

$("switch").onclick = () => {
  me = null;
  localStorage.removeItem(ME_KEY);
  draw();
};

$("resultForm").onsubmit = (event) => {
  event.preventDefault();
  const result = {
    game: $("game").value,
    winners: [...winners],
    losers: [...losers],
    score: $("score").value.trim(),
    notes: $("notes").value.trim(),
  };
  const problem = resultProblem(result);
  $("message").textContent = problem;
  if (problem) return;

  const now = new Date();
  const twin = likelyDuplicate(result, state.entries, now);
  if (twin && !confirm(`${twin.by} already entered this same result at ${twin.time}. Was this another game?`)) return;

  const two = (n) => String(n).padStart(2, "0");
  winners = new Set();
  losers = new Set();
  $("score").value = "";
  $("notes").value = "";
  store.addResult({
    ...result,
    id: crypto.randomUUID(),
    at: now.toISOString(),
    year: now.getFullYear(),
    time: `${two(now.getHours())}:${two(now.getMinutes())}`,
    by: me,
    status: "unconfirmed",
  });
  $("message").textContent = "Saved! The rankings below are updated.";
};

$("reset").onclick = () => {
  if (!confirm("Clear everything entered in this demo?")) return;
  winners = new Set();
  losers = new Set();
  me = null;
  localStorage.removeItem(ME_KEY);
  $("message").textContent = "";
  store.reset();
};

store.subscribe((s) => {
  state = s;
  draw();
});
$("loading").hidden = true;
$("app").hidden = false;
