import { watchBanner } from "./banner.js";
import { ask } from "./dialog.js";
import { cleanName, likelyDuplicate, percent, rankings, resultProblem } from "./liveStats.js";
import * as store from "./store.js";

const ME_KEY = "bashMe";
const JOINED_KEY = "bashJoined";
const $ = (id) => document.getElementById(id);

const site = await (await fetch(new URL("liveData.json", import.meta.url))).json();
const gameLabels = new Map(site.games.map((g) => [g.name, g.label]));
const label = (game) => gameLabels.get(game) ?? game;

let state = { entries: [], games: [] };
let stopWatching = () => {};
let me = localStorage.getItem(ME_KEY);
if (!site.people.includes(me)) me = null;
let winners = new Set();
let losers = new Set();

const refused = () => {
  $("message").textContent = "That last change wasn't accepted. Refresh the page and try again.";
};

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const byText = (a, b) => a.localeCompare(b);
const allPeople = [...site.people].sort(byText);
const allGames = () => [...site.games.map((g) => g.name), ...state.games]
  .sort((a, b) => byText(label(a), label(b)));

// Returns the new game's name, the existing one if it's already listed, or ""
// if cancelled.
async function askForGame() {
  const name = cleanName(await ask({
    title: "Add a new game", input: "What's it called?", yes: "Add game", no: "Cancel", required: true,
  }) ?? "");
  if (!name) return "";
  const match = allGames().find((n) => [n, label(n)].some((x) => x.toLowerCase() === name.toLowerCase()));
  if (match) return match;
  state.games = [...state.games, name];
  store.addGame(name).catch(refused);
  draw();
  return name;
}

function fillSelect(select, names, text, placeholder, addText) {
  const chosen = select.value;
  select.replaceChildren(
    new Option(placeholder, ""),
    ...names.map((n) => new Option(text(n), n)),
    ...(addText ? [new Option(addText, "+new")] : []));
  select.value = names.includes(chosen) ? chosen : "";
}

function drawTeam(box, mine, other) {
  const chips = allPeople.map((name) => {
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
  box.replaceChildren(...chips);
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
      el("span", { className: `tag ${e.status}`, textContent: e.status }),
      e.waiting ? " waiting for signal" : "", el("br"),
      `${e.winners.join(", ")} beat ${e.losers.join(", ")}${e.score ? ` (${e.score})` : ""}`, el("br"),
      el("small", { textContent: [
        `Entered by ${e.by}`,
        e.answeredBy && `${e.status} by ${e.answeredBy}`,
        e.answerNote && `"${e.answerNote}"`,
        e.notes,
      ].filter(Boolean).join(" · ") }));
    if (e.by === me) {
      const remove = el("button", { type: "button", className: "link", textContent: "Remove" });
      remove.onclick = async () => {
        const yes = await ask({
          title: "Remove this result?", text: "It will be taken out of the rankings.",
          yes: "Remove it", no: "Keep it",
        });
        if (yes !== null) store.removeResult(e.id).catch(refused);
      };
      item.append(" ", remove);
    }
    return item;
  });
  $("results").replaceChildren(...(items.length ? items : [el("li", { textContent: "Nothing yet." })]));
}

function drawRankings() {
  const past = site.results.map(([, w, l]) => ({ winners: w, losers: l }));
  const { ranked, unranked } = rankings([...past, ...state.entries], site.minGames);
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
  const joined = localStorage.getItem(JOINED_KEY) !== null;
  $("codeLabel").hidden = joined;
  $("code").required = !joined;
  $("enter").hidden = !me;
  $("latest").hidden = !me;
  $("meName").textContent = me ?? "";
  fillSelect($("who"), allPeople, (n) => n, "Tap to choose");
  fillSelect($("game"), allGames(), label, "Tap to choose", "+ Add a new game");
  drawTeams();
  drawResults();
  drawRankings();
}

$("game").onchange = async () => {
  if ($("game").value !== "+new") return;
  $("game").value = "";
  $("game").value = await askForGame();
};

// Follows the shared results while someone is joined.
function watch() {
  stopWatching();
  watchBanner();
  state = { entries: [], games: [] };
  draw();
  if (!me) return;
  stopWatching = store.watchAll((s) => {
    state = { ...s };
    draw();
  }, () => {
    // This phone isn't (or is no longer) on the list, so ask for the code again.
    localStorage.removeItem(JOINED_KEY);
    leave();
    $("joinMessage").textContent = "Please enter the party code to join.";
  });
}

function leave() {
  me = null;
  localStorage.removeItem(ME_KEY);
  winners = new Set();
  losers = new Set();
  $("message").textContent = "";
  watch();
}

$("joinForm").onsubmit = async (event) => {
  event.preventDefault();
  const name = $("who").value;
  if (!name) {
    $("joinMessage").textContent = "Pick your name.";
    return;
  }
  const needsCode = $("code").required;
  $("joinMessage").textContent = "Joining...";
  $("joinButton").disabled = true;
  try {
    await store.join(name, needsCode ? $("code").value.trim() : undefined);
  } catch (error) {
    if (error.code === "permission-denied" || error.code === "not-found") {
      $("joinMessage").textContent = needsCode ? "That party code isn't right." : "Please enter the party code.";
      localStorage.removeItem(JOINED_KEY);
      draw();
    } else {
      console.error(error);
      $("joinMessage").textContent = "Couldn't connect. Check your signal and try again.";
    }
    return;
  } finally {
    $("joinButton").disabled = false;
  }
  $("joinMessage").textContent = "";
  me = name;
  localStorage.setItem(ME_KEY, me);
  localStorage.setItem(JOINED_KEY, "yes");
  watch();
};

$("switch").onclick = leave;

$("resultForm").onsubmit = async (event) => {
  event.preventDefault();
  const result = {
    game: $("game").value,
    label: label($("game").value),
    winners: [...winners],
    losers: [...losers],
    score: $("score").value.trim(),
    notes: $("notes").value.trim(),
  };
  const problem = resultProblem(result, me);
  $("message").textContent = problem;
  if (problem) return;

  const now = new Date();
  const twin = likelyDuplicate(result, state.entries, now);
  if (twin) {
    const another = await ask({
      title: "Is this a different game?",
      text: `${twin.by === me ? "You" : twin.by} already entered this same result at ${twin.time}.`,
      yes: "Yes, add this one too", no: "No, it's the same game",
    });
    if (another === null) return;
  }

  const two = (n) => String(n).padStart(2, "0");
  winners = new Set();
  losers = new Set();
  $("score").value = "";
  $("notes").value = "";
  store.addResult({
    ...result,
    at: now.toISOString(),
    year: now.getFullYear(),
    time: `${two(now.getHours())}:${two(now.getMinutes())}`,
    by: me,
  }).catch(refused);
  $("message").textContent = "Saved! The rankings below are updated.";
};

watch();
$("loading").hidden = true;
$("app").hidden = false;
