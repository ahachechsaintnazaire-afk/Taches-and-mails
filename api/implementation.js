"use strict";
/* globals ExtensionCommon, ChromeUtils, Services, Cc, Ci */

var taskPane = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
    const extension = context.extension;
    const css = extension.getURL("api/panel.css");
    const TASK_TYPE = "text/x-tm-task";
    const panes = new Set(); // fenêtres about:3pane équipées
    let tasks = [];
    let showDone = false;
    let fire = null;
    let timer = null;

    const send = action => fire?.async(action);

    function droppedMails(dt) {
      const mails = [];
      for (let i = 0; i < dt.mozItemCount; i++) {
        const uri = dt.mozGetDataAt("text/x-moz-message", i);
        if (!uri) {
          continue;
        }
        const hdr = MailServices.messageServiceFromURI(uri).messageURIToMsgHdr(uri);
        const m = extension.messageManager.convert(hdr);
        mails.push({ mid: m.headerMessageId, subject: m.subject || "(sans objet)", author: m.author });
      }
      return mails;
    }

    // Rend un élément capable de recevoir des mails (et, au besoin, des tâches).
    function dropZone(el, onMails, onTask) {
      const accepts = e =>
        e.dataTransfer.types.includes("text/x-moz-message") ||
        (onTask && e.dataTransfer.types.includes(TASK_TYPE));
      el.addEventListener("dragover", e => {
        if (!accepts(e)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = e.dataTransfer.types.includes(TASK_TYPE) ? "move" : "copy";
        el.classList.add("tm-drop");
      });
      el.addEventListener("dragleave", () => el.classList.remove("tm-drop"));
      el.addEventListener("drop", e => {
        if (!accepts(e)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove("tm-drop");
        const id = e.dataTransfer.getData(TASK_TYPE);
        if (id) {
          onTask(id);
        } else {
          onMails(droppedMails(e.dataTransfer));
        }
      });
    }

    function make(doc, tag, props = {}, ...children) {
      const el = doc.createElement(tag);
      for (const [key, value] of Object.entries(props)) {
        if (key.startsWith("on")) {
          el.addEventListener(key.slice(2), value);
        } else {
          el[key] = value;
        }
      }
      el.append(...children);
      return el;
    }

    function render(win) {
      const doc = win.document;
      const list = doc.querySelector("#tm-pane .tm-list");
      if (!list) {
        return;
      }
      const today = new Date().toLocaleDateString("sv-SE");
      const visible = tasks
        .filter(t => showDone || !t.done)
        .sort((a, b) => a.done - b.done || a.priority - b.priority);
      list.replaceChildren();
      if (!visible.length) {
        list.append(make(doc, "div", { className: "tm-empty",
          textContent: "Glissez un mail ici pour créer une tâche." }));
      }
      for (const t of visible) {
        const update = change => send({ type: "update", id: t.id, ...change });
        const title = make(doc, "span", { className: "tm-title", textContent: t.title,
          title: "Double-clic pour renommer",
          ondblclick: () => {
            const input = make(doc, "input", { type: "text", value: t.title, className: "tm-title" });
            let cancelled = false;
            input.addEventListener("keydown", e => {
              if (e.key === "Escape") {
                cancelled = true;
                input.blur();
              } else if (e.key === "Enter") {
                input.blur();
              }
            });
            input.addEventListener("blur", () => {
              if (!cancelled && input.value.trim() && input.value !== t.title) {
                update({ title: input.value.trim() });
              } else {
                render(win);
              }
            });
            title.replaceWith(input);
            input.focus();
          } });
        const row = make(doc, "div", { className: "tm-row", draggable: true },
          make(doc, "input", { type: "checkbox", checked: t.done, title: "Terminée",
            onchange: e => update({ done: e.target.checked }) }),
          make(doc, "button", { className: "tm-btn", textContent: t.open ? "▾" : "▸",
            onclick: () => update({ open: !t.open }) }),
          title,
          make(doc, "span", { textContent: t.mails.length ? `✉${t.mails.length}` : "" }),
          make(doc, "button", { className: "tm-btn", textContent: `P${t.priority}`,
            title: "Changer la priorité", onclick: () => update({ priority: (t.priority % 3) + 1 }) }),
          make(doc, "button", { className: "tm-btn", textContent: "✕", title: "Supprimer la tâche",
            onclick: () => {
              if (Services.prompt.confirm(win, "Tâches et mails", `Supprimer la tâche « ${t.title} » ?`)) {
                send({ type: "delete", id: t.id });
              }
            } }));
        row.addEventListener("dragstart", e => {
          e.dataTransfer.setData(TASK_TYPE, t.id);
          e.dataTransfer.effectAllowed = "move";
        });
        const box = make(doc, "div", { className: `tm-task p${t.priority}${t.done ? " done" : ""}` }, row);
        if (t.open) {
          box.append(make(doc, "input", { type: "date", value: t.due, title: "Échéance",
            className: `tm-due${t.due && t.due < today && !t.done ? " late" : ""}`,
            onchange: e => update({ due: e.target.value }) }));
          for (const m of t.mails) {
            box.append(make(doc, "div", { className: "tm-mail", title: `${m.author}\n${m.subject}`,
              onclick: () => send({ type: "open", mid: m.mid }) },
              make(doc, "span", { textContent: m.subject }),
              make(doc, "button", { className: "tm-btn", textContent: "✕", title: "Délier ce mail",
                onclick: e => {
                  e.stopPropagation();
                  send({ type: "unlink", id: t.id, mid: m.mid });
                } })));
          }
        }
        dropZone(box, mails => send({ type: "link", id: t.id, mails }),
          id => send({ type: "move", id, before: t.id }));
        list.append(box);
      }
    }

    function inject(win) {
      const doc = win.document;
      const folderPane = doc.getElementById("folderPane");
      if (!folderPane || doc.getElementById("tm-pane")) {
        return;
      }
      win.windowUtils.loadSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
      const pane = make(doc, "div", { id: "tm-pane" });
      pane.style.height = `${Services.prefs.getIntPref("extensions.tachesmails.height", 260)}px`;

      const split = make(doc, "div", { id: "tm-split", title: "Glisser pour redimensionner" });
      split.addEventListener("pointerdown", start => {
        const height = pane.getBoundingClientRect().height;
        split.setPointerCapture(start.pointerId);
        const move = e => {
          const max = folderPane.getBoundingClientRect().height - 100;
          pane.style.height = `${Math.max(80, Math.min(max, height + start.clientY - e.clientY))}px`;
        };
        split.addEventListener("pointermove", move);
        split.addEventListener("pointerup", () => {
          split.removeEventListener("pointermove", move);
          Services.prefs.setIntPref("extensions.tachesmails.height",
            Math.round(pane.getBoundingClientRect().height));
        }, { once: true });
      });

      const input = make(doc, "input", { type: "text", placeholder: "Nouvelle tâche + Entrée" });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && input.value.trim()) {
          send({ type: "add", title: input.value.trim() });
          input.value = "";
        }
      });
      const done = make(doc, "input", { type: "checkbox", checked: showDone,
        onchange: e => {
          showDone = e.target.checked;
          panes.forEach(render);
        } });
      const head = make(doc, "div", { className: "tm-head" }, input,
        make(doc, "label", { title: "Afficher les tâches terminées" }, done, "✓"));
      const list = make(doc, "div", { className: "tm-list" });
      // Déposer dans le vide ou sur la barre du haut crée une nouvelle tâche.
      dropZone(head, mails => send({ type: "add", mails }));
      dropZone(list, mails => send({ type: "add", mails }));
      pane.append(head, list);
      // Les raccourcis clavier de Thunderbird ne doivent pas agir pendant la saisie.
      for (const type of ["keydown", "keypress"]) {
        pane.addEventListener(type, e => e.stopPropagation());
      }
      folderPane.append(split, pane);
      panes.add(win);
      win.addEventListener("unload", () => panes.delete(win), { once: true });
      render(win);
    }

    // Équipe les onglets courrier, y compris ceux ouverts plus tard.
    function scan() {
      for (const main of Services.wm.getEnumerator("mail:3pane")) {
        for (const tab of main.gTabmail?.tabInfo || []) {
          const win = tab.mode.name === "mail3PaneTab" ? tab.chromeBrowser?.contentWindow : null;
          if (win?.document.readyState === "complete") {
            inject(win);
          }
        }
      }
    }

    this.cleanup = () => {
      timer?.cancel();
      for (const win of panes) {
        win.document.getElementById("tm-pane")?.remove();
        win.document.getElementById("tm-split")?.remove();
        win.windowUtils.removeSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
      }
      panes.clear();
    };

    return {
      taskPane: {
        async show(newTasks) {
          // Copie dans ce contexte pour ne pas dépendre de celui de l'arrière-plan.
          tasks = JSON.parse(JSON.stringify(newTasks));
          if (!timer) {
            timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
            timer.initWithCallback(scan, 1000, Ci.nsITimer.TYPE_REPEATING_SLACK);
          }
          scan();
          panes.forEach(render);
        },
        onAction: new ExtensionCommon.EventManager({
          context,
          name: "taskPane.onAction",
          register: handler => {
            fire = handler;
            return () => {
              fire = null;
            };
          },
        }).api(),
      },
    };
  }

  onShutdown(isAppShutdown) {
    if (isAppShutdown) {
      return;
    }
    this.cleanup?.();
    Services.obs.notifyObservers(null, "startupcache-invalidate");
  }
};
