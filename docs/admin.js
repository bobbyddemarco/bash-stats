import * as store from "./adminStore.js?v=13757041";
import { ask } from "./dialog.js?v=13757041";
import { drawRankings, el, fillSelect, teamPicker } from "./form.js?v=13757041";
import { checkedBy, notOfficial, resultProblem, toCsv } from "./liveStats.js?v=13757041";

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

$("download").onclick = async () => {
  const entries = state.results.map(({ id, data }) => ({ ...data, id }));
  const count = (status) => entries.filter((e) => e.status === status).length;
  const games = (n) => `${n} ${n === 1 ? "game" : "games"}`;
  const ready = count("confirmed") + count("unconfirmed");
  if (!ready) {
    $("downloadMessage").textContent = "There are no results to download.";
    return;
  }
  const left = [
    count("disputed") && `${games(count("disputed"))} marked wrong will be left out until you fix or accept them.`,
    count("unconfirmed") && `${games(count("unconfirmed"))} nobody has confirmed will be included.`,
  ].filter(Boolean).join(" ");
  if (left && await ask({ title: `Download ${games(ready)}?`, text: left, yes: "Download", no: "Go back" }) === null) return;
  const link = el("a", {
    href: URL.createObjectURL(new Blob([toCsv(entries)], { type: "text/csv" })),
    download: `bash-live-results-${new Date().toISOString().slice(0, 10)}.csv`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  $("downloadMessage").textContent = `Downloaded ${games(ready)}.`;
};

// Every step of signing in says what it's doing, so it can't fail silently.
let slowTimer;
function progress(text, ifSlow) {
  clearTimeout(slowTimer);
  $("message").textContent = text;
  if (ifSlow) slowTimer = setTimeout(() => { $("message").textContent = ifSlow; }, 12000);
}

const SIGN_IN_PROBLEMS = {
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site, then try again.",
  "auth/popup-closed-by-user": "The Google window closed before sign-in finished. Please try again.",
  "auth/cancelled-popup-request": "Another Google window was already open. Please use that one.",
  "auth/network-request-failed": "Couldn't reach Google. Check your signal and try again.",
};

$("signIn").onclick = async () => {
  progress("Opening Google sign-in...",
    "Still waiting for Google. If you don't see its window, check for a blocked pop-up or another tab, then try again.");
  try {
    await store.signIn();
  } catch (error) {
    console.error(error);
    progress(SIGN_IN_PROBLEMS[error.code] ?? `Sign-in didn't finish. Please try again. (${error.code ?? error.message})`);
  }
};
$("signOut").onclick = store.leave;

let loading = false;
store.watch({
  onSignedIn(email) {
    loading = true;
    progress(`Signed in as ${email}. Loading games...`,
      `Signed in as ${email}, but the games aren't loading. Check your signal and refresh the page.`);
  },
  onChange(s) {
    state = s && { ...s, results: notOfficial(s.results, site.official) };
    if (s) {
      if (loading) progress("");
      loading = false;
      // Lets the live page offer a link back here on this phone.
      localStorage.setItem("bashAdmin", "yes");
    } else {
      localStorage.removeItem("bashAdmin");
      closeEditor();
    }
    draw();
  },
  onError(error, email) {
    console.error(error);
    loading = false;
    if (error.code === "permission-denied") {
      progress(`${email} isn't the admin account. It has to match adminEmail in Firebase exactly.`);
      store.leave();
    } else {
      progress(`Lost touch with the database. Refresh the page to try again. (${error.code})`);
    }
  },
});
