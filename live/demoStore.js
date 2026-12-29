// Demo storage: keeps everything in this browser only. The real version will
// offer these same functions on top of a shared database.

const KEY = "bashLiveDemo2";
const listeners = [];

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.entries && s.games) return s;
  } catch { /* unreadable: start fresh */ }
  return { entries: [], games: [] };
}

function change(edit) {
  const state = load();
  edit(state);
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((f) => f(state));
}

export const store = {
  subscribe(f) {
    listeners.push(f);
    f(load());
  },
  addResult: (entry) => change((s) => s.entries.push(entry)),
  removeResult: (id) => change((s) => { s.entries = s.entries.filter((e) => e.id !== id); }),
  // answer: {status: "confirmed" or "disputed", answeredBy, answerNote}
  answerResult: (id, answer) => change((s) => {
    const entry = s.entries.find((e) => e.id === id);
    if (entry?.status === "unconfirmed") Object.assign(entry, answer);
  }),
  addGame: (name) => change((s) => s.games.push(name)),
  reset: () => change((s) => { s.entries = []; s.games = []; }),
};

// Keep other tabs of this browser in step.
addEventListener("storage", (e) => {
  if (e.key === KEY || e.key === null) listeners.forEach((f) => f(load()));
});
