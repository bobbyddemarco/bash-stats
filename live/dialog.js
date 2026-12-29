// Asks a question in a pop-up that matches the site.
// Resolves to null if they back out; otherwise to the typed text ("" if none).
export function ask({ title, text, input, required, yes, no }) {
  const el = (tag, props, ...children) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
  };
  return new Promise((resolve) => {
    const box = input && el("input", { autocomplete: "off", maxLength: 120, required: Boolean(required) });
    const back = el("button", { type: "button", className: "secondary outline", textContent: no });
    const form = el("form", { method: "dialog" },
      el("h3", { textContent: title }),
      ...(text ? [el("p", { textContent: text })] : []),
      ...(box ? [el("label", {}, input, box)] : []),
      el("button", { type: "submit", textContent: yes }),
      back);
    back.style.width = "100%";
    const dialog = el("dialog", {}, el("article", {}, form));
    let answer = null;
    form.onsubmit = () => { answer = box ? box.value.trim() : ""; };
    back.onclick = () => dialog.close();
    dialog.onclose = () => {
      dialog.remove();
      resolve(answer);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
