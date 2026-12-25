"use strict";
// Logique pure : (liste de tâches, action) -> nouvelle liste.
const Store = {
  apply(tasks, a, now = Date.now()) {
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
      const t = { id: `${now}-${Math.random().toString(36).slice(2, 7)}`, title,
        priority: 2, done: false, due: "", open: true, mails: [] };
      link(t, a.mails);
      list.push(t);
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
      for (const key of ["title", "priority", "done", "due", "open"]) {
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
};
if (typeof module !== "undefined") {
  module.exports = Store;
}
