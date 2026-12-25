"use strict";
const $ = id => document.getElementById(id);
const status = text => { $("status").textContent = text; };
let settings;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// Reporte la saisie dans « settings » avant de redessiner ou d'enregistrer.
function read() {
  settings.states = [...$("states").children].map(row => ({
    id: row.dataset.id,
    name: row.querySelector("[type=text]").value.trim() || "sans nom",
    closed: row.querySelector("[type=checkbox]").checked,
  }));
  const report = settings.report;
  report.states = [...$("reportStates").querySelectorAll("input:checked")].map(i => i.value);
  for (const key of ["to", "cc", "subject", "header", "line", "footer"]) {
    report[key] = $(key).value;
  }
  settings.defaultState = $("defaultState").value;
  for (const key of ["prioMin", "prioMax", "prioDefault"]) {
    settings[key] = Math.trunc(Number($(key).value)) || 0;
  }
  settings.prioMax = Math.min(Math.max(settings.prioMax, settings.prioMin + 1), settings.prioMin + 100);
  settings.prioDefault = Math.min(Math.max(settings.prioDefault, settings.prioMin), settings.prioMax);
  settings.highFirst = $("highFirst").checked;
}

function draw() {
  $("states").replaceChildren(...settings.states.map(state => {
    const row = el("div", {},
      el("input", { type: "text", value: state.name }), " ",
      el("label", { style: "display:inline" },
        el("input", { type: "checkbox", checked: state.closed }), " terminé "),
      ...[["▲", -1, "Monter"], ["▼", 1, "Descendre"]].map(([textContent, step, title]) =>
        el("button", { textContent, title, onclick: () => {
          read();
          const from = settings.states.findIndex(x => x.id === state.id);
          const to = from + step;
          if (to >= 0 && to < settings.states.length) {
            settings.states.splice(to, 0, ...settings.states.splice(from, 1));
            draw();
          }
        } })),
      el("button", { textContent: "Retirer", onclick: () => {
        if (settings.states.length > 1) {
          read();
          settings.states = settings.states.filter(x => x.id !== state.id);
          draw();
        }
      } }));
    row.dataset.id = state.id;
    return row;
  }));
  $("defaultState").replaceChildren(...settings.states.map(s => el("option", { value: s.id, textContent: s.name })));
  $("defaultState").value = settings.states.some(s => s.id === settings.defaultState)
    ? settings.defaultState : settings.states[0].id;
  $("reportStates").replaceChildren(...settings.states.map(s => el("label", { style: "display:inline" },
    el("input", { type: "checkbox", value: s.id, checked: settings.report.states.includes(s.id) }), ` ${s.name} `)));
  for (const key of ["to", "cc", "subject", "header", "line", "footer"]) {
    $(key).value = settings.report[key];
  }
  for (const key of ["prioMin", "prioMax", "prioDefault"]) {
    $(key).value = settings[key];
  }
  $("highFirst").checked = settings.highFirst;
}

async function init() {
  settings = Store.settings((await browser.storage.local.get({ settings: {} })).settings);
  draw();
}

$("addState").addEventListener("click", () => {
  read();
  settings.states.push({ id: `s${Date.now()}`, name: "nouvel état", closed: false });
  draw();
});

$("save").addEventListener("click", async () => {
  read();
  // Les tâches dont l'état est retiré reprennent l'état par défaut.
  const { tasks } = await browser.storage.local.get({ tasks: [] });
  const known = new Set(settings.states.map(s => s.id));
  for (const t of tasks) {
    if (t.state !== undefined && !known.has(t.state)) {
      t.state = settings.defaultState;
    }
  }
  await browser.storage.local.set({ settings, tasks });
  draw();
  status("Enregistré.");
});

$("export").addEventListener("click", async () => {
  const data = await browser.storage.local.get({ tasks: [], settings: {} });
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  await browser.downloads.download({ url, saveAs: true,
    filename: `taches-mails-${new Date().toLocaleDateString("sv-SE")}.json` });
});

$("import").addEventListener("change", async e => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    const tasks = Array.isArray(data) ? data : data.tasks;
    if (!Array.isArray(tasks) || !tasks.every(t => t.id && Array.isArray(t.mails))) {
      throw new Error("format non reconnu");
    }
    await browser.storage.local.set({ tasks, ...(data.settings && { settings: data.settings }) });
    await init();
    status(`${tasks.length} tâche(s) restaurée(s).`);
  } catch (error) {
    status(`Import impossible : ${error.message}`);
  }
});

init();
