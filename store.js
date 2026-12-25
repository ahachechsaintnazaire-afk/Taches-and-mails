"use strict";
// Logique pure, sans API Thunderbird.
var Store = {
  DEFAULTS: {
    states: [
      { id: "info", name: "info", closed: false },
      { id: "todo", name: "à faire", closed: false },
      { id: "follow", name: "à suivre", closed: false },
      { id: "wait", name: "attente", closed: false },
      { id: "done", name: "fait", closed: true },
    ],
    defaultState: "todo",
    prioMin: 0,
    prioMax: 10,
    prioDefault: 5,
    highFirst: true,
    report: {
      to: "",
      subject: "Tâches en cours au {date}",
      header: "Point sur les tâches au {date}",
      line: "- [{priorite}] {titre} ({etat}) {echeance}\n{detail}\n{mails}",
      footer: "Cordialement",
      states: ["todo", "follow", "wait"],
    },
  },

  settings(saved = {}) {
    const s = { ...structuredClone(this.DEFAULTS), ...saved };
    s.report = { ...this.DEFAULTS.report, ...saved.report };
    return s;
  },

  isClosed(task, s) {
    return !!s.states.find(x => x.id === task.state)?.closed;
  },

  // Complète les tâches d'une version précédente (1.0 : done, priorités 1 à 3).
  migrate(tasks, s) {
    const closed = s.states.find(x => x.closed)?.id;
    return tasks.map(t => {
      if (t.state !== undefined) {
        return t;
      }
      const { done, ...rest } = t;
      return { ...rest, desc: "", folder: "", state: done ? closed : s.defaultState,
        priority: { 1: 8, 2: 5, 3: 2 }[t.priority] ?? s.prioDefault };
    });
  },

  sort(tasks, s) {
    const way = s.highFirst ? -1 : 1;
    return [...tasks].sort((a, b) =>
      this.isClosed(a, s) - this.isClosed(b, s) || way * (a.priority - b.priority));
  },

  // view : all | folder | sub | sel | hot ; state : open | all | identifiant d'état
  filter(tasks, s, { view = "all", state = "open", folder = "", mids = [], today }) {
    const week = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
    const span = s.prioMax - s.prioMin;
    return tasks.filter(t => {
      if (state === "open" ? this.isClosed(t, s) : state !== "all" && t.state !== state) {
        return false;
      }
      if (view === "folder") {
        return t.folder === folder;
      }
      if (view === "sub") {
        return t.folder === folder || t.folder.startsWith(`${folder}/`);
      }
      if (view === "sel") {
        return t.mails.some(m => mids.includes(m.mid));
      }
      if (view === "hot") {
        const rank = s.highFirst ? t.priority - s.prioMin : s.prioMax - t.priority;
        return !this.isClosed(t, s) && (rank >= 0.7 * span || (!!t.due && t.due <= week));
      }
      return true;
    });
  },

  apply(tasks, a, s, now = Date.now()) {
    const list = structuredClone(tasks);
    const task = list.find(t => t.id === a.id);
    const link = (t, mails) => {
      for (const m of mails || []) {
        if (!t.mails.some(x => x.mid === m.mid)) {
          t.mails.push(m);
        }
      }
    };
    if (a.type === "add") {
      const title = (a.title || a.mails?.[0]?.subject || "").trim() || "Nouvelle tâche";
      const t = { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, title, desc: "",
        priority: s.prioDefault, state: s.defaultState, due: "", folder: a.folder || "",
        open: true, mails: [] };
      link(t, a.mails);
      list.push(t);
    } else if (a.type === "moved") {
      // La tâche suit ses mails si tous ceux qui sont liés quittent son dossier ensemble.
      for (const t of list) {
        if (t.folder === a.from && t.mails.length && t.mails.every(m => a.mids.includes(m.mid))) {
          t.folder = a.to;
        }
      }
    } else if (a.type === "folderMoved") {
      for (const t of list) {
        if (t.folder === a.from || t.folder.startsWith(`${a.from}/`)) {
          t.folder = a.to + t.folder.slice(a.from.length);
        }
      }
    } else if (!task) {
      return list;
    } else if (a.type === "link") {
      link(task, a.mails);
      task.open = true;
    } else if (a.type === "unlink") {
      task.mails = task.mails.filter(m => m.mid !== a.mid);
    } else if (a.type === "delete") {
      return list.filter(t => t !== task);
    } else if (a.type === "update") {
      for (const key of ["title", "desc", "priority", "state", "due", "open", "folder"]) {
        if (key in a) {
          task[key] = a[key];
        }
      }
    } else if (a.type === "move" && a.before !== a.id) {
      const target = list.find(t => t.id === a.before);
      if (target) {
        list.splice(list.indexOf(task), 1);
        task.priority = target.priority;
        list.splice(list.indexOf(target), 0, task);
      }
    }
    return list;
  },

  folderName(uri) {
    if (!uri) {
      return "Sans dossier";
    }
    const last = uri.split("/").pop();
    try {
      return decodeURIComponent(last);
    } catch {
      return last;
    }
  },

  report(tasks, s, today) {
    const r = s.report;
    const date = today.split("-").reverse().join("/");
    const fill = (text, values) =>
      text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
    const chosen = this.sort(tasks.filter(t => r.states.includes(t.state)), s);
    const groups = [...new Set(chosen.map(t => t.folder))].sort();
    const blocks = groups.map(folder => {
      const lines = chosen.filter(t => t.folder === folder).map(t => fill(r.line, {
        titre: t.title,
        priorite: t.priority,
        etat: s.states.find(x => x.id === t.state)?.name || "",
        echeance: t.due ? `échéance ${t.due.split("-").reverse().join("/")}` : "",
        detail: t.desc,
        dossier: this.folderName(folder),
        mails: t.mails.map(m => `    mail : ${m.subject}`).join("\n"),
      }).replace(/ +$/gm, "").replace(/\n{2,}/g, "\n").trimEnd());
      return `== ${this.folderName(folder)} ==\n${lines.join("\n")}`;
    });
    return {
      subject: fill(r.subject, { date }),
      body: [fill(r.header, { date }), ...blocks, fill(r.footer, { date })].join("\n\n"),
    };
  },
};
if (typeof module !== "undefined") {
  module.exports = Store;
}
