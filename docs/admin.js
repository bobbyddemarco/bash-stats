import * as store from "./adminStore.js?v=8dbbeac4";
import { ask } from "./dialog.js?v=8dbbeac4";
import { drawRankings, el, fillSelect, teamPicker } from "./form.js?v=8dbbeac4";
import { checkedBy, resultProblem } from "./liveStats.js?v=8dbbeac4";

const $ = (id) => document.getElementById(id);
const site = await (await fetch(new URL("liveData.json", import.meta.url), { cache: "no-cache" })).json();
const labels = new Map(site.games.map((g) => [g.name, g.label]));
const label = (game) => labels.get(game) ?? game;
const teams = teamPicker([...site.people].sort((a, b) => a.localeCompare(b)));

let state;
let editing = null; // the result being edited, or {} for a new one

const describe = (r) => `${r.label}: ${r.winners.join(", ")} beat ${r.losers.join(", ")}${r.score ? ` (${r.score})` : ""}`;
const accepted = (r) => ({ ...r, status: "confirmed", answeredBy: "admin" });

async function save(action, changes) {
  $("message").textContent = "Saving...";
  try {
    await store.save(action, changes);
    $("message").textContent = "Saved.";
    return true;
  } catch (error) {
    console.error(error);
    $("message").textContent = "That didn't save. Check your signal and try again.";
    return false;
  }
}

function linkButton(text, onclick) {
  return el("button", { type: "button", className: "link", textContent: text, onclick });
}

function resultItem({ id, data: r }) {
  const change = (action, after) => () => save(action, [{ id, before: r, after }]);
  const buttons = r.status === "removed"
    ? [linkButton("Restore", change("Restored", accepted(r)))]
    : [
      linkButton("Edit", () => openEditor({ id, data: r })),
      ...(r.status === "confirmed" ? [] : [linkButton("Accept", change("Accepted", accepted(r)))]),
      linkButton("Remove", change("Removed", { ...r, status: "removed" })),
    ];
  return el("li", {},
    describe(r), el("br"),
    el("small", {
      textContent: [
        `${r.year} ${r.time}`,
        `Entered by ${r.by}`,
        checkedBy(r),
        r.answerNote && `"${r.answerNote}"`,
        r.notes,
      ].filter(Boolean).join(" · "),
    }), el("br"), ...buttons);
}

function historyItem({ data: h }) {
  // Undo puts back what was there before; a game that was added is removed.
  const undo = () => {
    const now = state.results.find((r) => r.id === h.resultId)?.data ?? null;
    return save("Undid a change", [{
      id: h.resultId, before: now, after: h.before ?? { ...(now ?? h.after), status: "removed" },
    }]);
  };
  return el("li", {},
    `${h.action}: ${describe(h.after)}`, el("br"),
    el("small", { textContent: new Date(h.at).toLocaleString() }), " ", linkButton("Undo", undo));
}

const fill = (id, items, empty) => $(id).replaceChildren(
  ...(items.length ? items : [el("li", { textContent: empty })]));

function draw() {
  $("signedOut").hidden = Boolean(state);
  $("admin").hidden = !state;
  if (!state) return;
  $("email").textContent = state.email;
  for (const status of ["disputed", "unconfirmed", "confirmed", "removed"]) {
    const found = state.results.filter((r) => r.data.status === status);
    $(`${status}Count`).textContent = `(${found.length})`;
    fill(status, found.map(resultItem), "None.");
  }
  $("acceptAll").hidden = !state.results.some((r) => r.data.status === "unconfirmed");
  drawRankings(site, state.results.map((r) => r.data));
  fill("history", state.history.map(historyItem), "None yet.");
}

function openEditor(result) {
  editing = result;
  const r = result.data;
  const now = new Date();
  const games = new Set([...labels.keys(), ...state.games.map((g) => g.data.name), ...(r ? [r.game] : [])]);
  fillSelect($("game"), [...games].sort((a, b) => label(a).localeCompare(label(b))), label, "Tap to choose");
  $("game").value = r?.game ?? "";
  teams.set(r?.winners, r?.losers);
  $("score").value = r?.score ?? "";
  $("notes").value = r?.notes ?? "";
  $("year").value = r?.year ?? now.getFullYear();
  $("time").value = r?.time ?? now.toTimeString().slice(0, 5);
  $("editTitle").textContent = r ? "Fix this game" : "Add a game";
  $("editNote").textContent = r?.answerNote ? `${r.answeredBy} said: "${r.answerNote}"` : "";
  $("editMessage").textContent = "";
  $("message").textContent = "";
  $("editor").hidden = false;
  $("lists").hidden = true;
  $("editor").scrollIntoView();
}

function closeEditor() {
  editing = null;
  $("editor").hidden = true;
  $("lists").hidden = false;
}

$("editForm").onsubmit = async (event) => {
  event.preventDefault();
  const fields = {
    game: $("game").value,
    label: label($("game").value),
    ...teams.get(),
    score: $("score").value.trim(),
    notes: $("notes").value.trim(),
    year: Number($("year").value),
    time: $("time").value,
  };
  const problem = resultProblem(fields);
  $("editMessage").textContent = problem;
  if (problem) return;
  const { id, data: before } = editing;
  const after = accepted(before
    ? { ...before, ...fields }
    : { ...fields, at: new Date().toISOString(), by: "admin", answerNote: "" });
  if (await save(before ? "Edited" : "Added", [{ id, before: before ?? null, after }])) {
    closeEditor();
    $("message").textContent = "Saved and marked as confirmed by admin.";
  }
};
$("cancelEdit").onclick = closeEditor;
$("addGame").onclick = () => openEditor({});

$("acceptAll").onclick = async () => {
  const found = state.results.filter((r) => r.data.status === "unconfirmed");
  const yes = await ask({
    title: `Accept ${found.length} unconfirmed ${found.length === 1 ? "game" : "games"}?`,
    text: "They'll be marked as confirmed by admin.", yes: "Accept them", no: "Not now",
  });
  if (yes !== null) save("Accepted", found.map(({ id, data }) => ({ id, before: data, after: accepted(data) })));
};

$("signIn").onclick = async () => {
  $("message").textContent = "";
  try {
    await store.signIn();
  } catch (error) {
    console.error(error);
    $("message").textContent = "Sign-in didn't finish. Please try again.";
  }
};
$("signOut").onclick = store.leave;

let denied = false;
store.watch((s) => {
  state = s;
  // Lets the live page offer a link back here on this phone.
  if (s) localStorage.setItem("bashAdmin", "yes");
  else localStorage.removeItem("bashAdmin");
  if (s) denied = false;
  else closeEditor();
  draw();
}, () => {
  if (denied) return;
  denied = true;
  $("message").textContent = "That Google account isn't the admin. Check adminEmail in Firebase, or use another account.";
  store.leave();
});
