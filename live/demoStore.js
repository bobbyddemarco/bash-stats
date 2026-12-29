// Demo storage: keeps everything in this browser only. The real version will
// offer these same functions on top of a shared database.

const KEY = "bashLiveDemo";
const listeners = [];

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.entries && s.people && s.games) return s;
  } catch { /* unreadable: start fresh */ }
  return { entries: [], people: [], games: [] };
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
  addPerson: (name) => change((s) => s.people.push(name)),
  addGame: (name) => change((s) => s.games.push(name)),
  reset: () => change((s) => { s.entries = []; s.people = []; s.games = []; }),
};

// Keep other tabs of this browser in step.
addEventListener("storage", (e) => {
  if (e.key === KEY || e.key === null) listeners.forEach((f) => f(load()));
});
