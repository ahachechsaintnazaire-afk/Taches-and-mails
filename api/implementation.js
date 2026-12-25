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
    let settings = null;
    let search = "";
    const Store = loadStore();
    const COLUMN = "tachesMails";
    const termId = `tachesmails#link-${Date.now()}`;
    let columns = null;
    let mfnListener = null;
    let fire = null;
    let timer = null;

    const send = action => fire?.async(action);
    const today = () => new Date().toLocaleDateString("sv-SE");
    const pref = (name, fallback) => Services.prefs.getStringPref(`extensions.tachesmails.${name}`, fallback);
    const setPref = (name, value) => Services.prefs.setStringPref(`extensions.tachesmails.${name}`, value);

    // store.js est partagé avec l'arrière-plan.
    function loadStore() {
      const scope = { structuredClone: value => JSON.parse(JSON.stringify(value)) };
      Services.scriptloader.loadSubScript(extension.rootURI.resolve("store.js") + `?${Date.now()}`, scope);
      return scope.Store || scope.module?.exports;
    }

    function addExtras() {
      // Filtre de la liste des mails : critère de recherche « lié à la tâche X ».
      MailServices.filters.addCustomTerm({
        id: termId,
        name: "Tâches et mails",
        needsBody: false,
        getEnabled: () => true,
        getAvailable: () => true,
        getAvailableOperators: () => [Ci.nsMsgSearchOp.Is],
        match: (hdr, taskId) =>
          !!tasks.find(t => t.id === taskId)?.mails.some(m => m.mid === hdr.messageId),
      });
      try {
        columns = ChromeUtils.importESModule("chrome://messenger/content/ThreadPaneColumns.mjs").ThreadPaneColumns;
        const titles = hdr => tasks
          .filter(t => t.mails.some(m => m.mid === hdr.messageId)).map(t => t.title).join(", ");
        columns.addCustomColumn(COLUMN, { name: "Tâches", sortable: true, textCallback: titles });
      } catch (error) {
        console.error("Colonne Tâches indisponible", error);
      }
      // Les tâches suivent les mails et les dossiers déplacés ou renommés.
      const trash = 0x100;
      mfnListener = {
        msgsMoveCopyCompleted(isMove, hdrs, dest) {
          if (!isMove || !hdrs.length || dest.getFlag(trash)) {
            return;
          }
          send({ type: "moved", mids: [...hdrs].map(h => h.messageId),
            from: hdrs[0].folder.URI, to: dest.URI });
        },
        folderRenamed(before, after) {
          send({ type: "folderMoved", from: before.URI, to: after.URI });
        },
        folderMoveCopyCompleted(isMove, source, dest) {
          const child = isMove && !dest.getFlag(trash) && dest.getChildNamed(source.name);
          if (child) {
            send({ type: "folderMoved", from: source.URI, to: child.URI });
          }
        },
      };
      const mfn = MailServices.mfn;
      mfn.addListener(mfnListener,
        mfn.msgsMoveCopyCompleted | mfn.folderRenamed | mfn.folderMoveCopyCompleted);
    }

    function applyFilter(win) {
      const wrapper = win.gViewWrapper;
      const id = win.tmFilter;
      if (!wrapper?.search) {
        return;
      }
      if (!id) {
        wrapper.search.userTerms = null;
        return;
      }
      const term = wrapper.search.session.createTerm();
      term.attrib = Ci.nsMsgSearchAttrib.Custom;
      const value = term.value;
      value.attrib = term.attrib;
      value.str = id;
      term.value = value;
      term.customId = termId;
      term.op = Ci.nsMsgSearchOp.Is;
      term.booleanAnd = true;
      wrapper.search.userTerms = [term];
    }

    function toggleFilter(win, id) {
      win.tmFilter = win.tmFilter === id ? "" : id;
      applyFilter(win);
      render(win);
    }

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

    // Liste déroulante XUL : les <select> HTML ne s'ouvrent pas toujours ici.
    function menu(doc, items, value, onPick, props = {}) {
      const list = doc.createXULElement("menulist");
      const popup = doc.createXULElement("menupopup");
      for (const [itemValue, label] of items) {
        const item = doc.createXULElement("menuitem");
        item.setAttribute("value", itemValue);
        item.setAttribute("label", label);
        popup.append(item);
      }
      list.append(popup);
      list.setAttribute("value", value);
      list.setAttribute("label", items.find(i => String(i[0]) === String(value))?.[1] ?? value);
      list.setAttribute("native", "true");
      for (const [key, v] of Object.entries(props)) {
        list.setAttribute(key, v);
      }
      popup.addEventListener("command", e => onPick(e.target.getAttribute("value")));
      return list;
    }

    function render(win) {
      const doc = win.document;
      const list = doc.querySelector("#tm-pane .tm-list");
      if (!list || !settings) {
        return;
      }
      const view = pref("view", "all");
      const stateFilter = pref("state", "open");
      const folder = win.gFolder?.URI || "";
      const mids = view === "sel" ? (win.gDBView?.getSelectedMsgHdrs() || []).map(h => h.messageId) : [];
      const stateItems = settings.states.map(x => [x.id, x.name]);
      const numbers = [];
      for (let p = settings.prioMin; p <= settings.prioMax; p++) {
        numbers.push([String(p), String(p)]);
      }

      doc.querySelector("#tm-pane .tm-views").replaceChildren(
        menu(doc, [["all", "Tous les dossiers"], ["folder", "Ce dossier"], ["sub", "Dossier et sous-dossiers"],
          ["sel", "Mail sélectionné"], ["hot", "Urgentes"]], view,
          v => { setPref("view", v); panes.forEach(render); }),
        menu(doc, [["open", "En cours"], ["all", "Tous états"], ...stateItems], stateFilter,
          v => { setPref("state", v); panes.forEach(render); }));

      const banner = doc.querySelector("#tm-pane .tm-banner");
      const filtered = tasks.find(t => t.id === win.tmFilter);
      banner.hidden = !filtered;
      banner.textContent = filtered ? `Mails de « ${filtered.title} » — tout afficher ✕` : "";

      const visible = Store.sort(
        Store.filter(tasks, settings, { view, state: stateFilter, folder, mids, text: search, today: today() }), settings);
      list.replaceChildren();
      if (!visible.length) {
        list.append(make(doc, "div", { className: "tm-empty",
          textContent: "Aucune tâche ici. Glissez un mail pour en créer une." }));
      }
      const soon = new Date(Date.parse(today()) + 7 * 864e5).toISOString().slice(0, 10);
      const fr = d => d.split("-").reverse().join("/");
      for (const t of visible) {
        const update = change => send({ type: "update", id: t.id, ...change });
        const closed = Store.isClosed(t, settings);
        const rank = (settings.highFirst ? t.priority - settings.prioMin : settings.prioMax - t.priority) /
          Math.max(1, settings.prioMax - settings.prioMin);
        // Du cyan (peu urgent) au magenta puis au rouge (très urgent).
        const badge = make(doc, "span", { className: "tm-badge", textContent: String(t.priority) });
        badge.style.backgroundColor = `hsl(${Math.round(190 + 170 * Math.min(1, Math.max(0, rank)))}, 90%, 45%)`;
        const sub = view !== "all" && folder && t.folder.startsWith(`${folder}/`);
        const due = t.due && !closed ? (t.due < today() ? " late" : t.due <= soon ? " soon" : "") : "";
        const row = make(doc, "div", { className: "tm-row tm-line", draggable: true,
          title: `${t.title}\n${Store.folderName(t.folder)}`,
          onclick: () => update({ open: !t.open }) },
          make(doc, "button", { className: `tm-btn tm-filter${win.tmFilter === t.id ? " on" : ""}`,
            textContent: t.mails.length ? `✉${t.mails.length}` : "–",
            title: "N'afficher que ses mails dans ce dossier",
            onclick: e => {
              e.stopPropagation();
              toggleFilter(win, t.id);
            } }),
          badge,
          make(doc, "span", { className: "tm-state",
            textContent: settings.states.find(x => x.id === t.state)?.name || "" }),
          make(doc, "span", { className: "tm-title", textContent: `${sub ? "└ " : ""}${t.title}` }),
          make(doc, "span", { className: `tm-date${due}`, textContent: t.due ? fr(t.due) : "" }));
        row.addEventListener("dragstart", e => {
          e.dataTransfer.setData(TASK_TYPE, t.id);
          e.dataTransfer.effectAllowed = "move";
        });
        const box = make(doc, "div", { className: `tm-task${closed ? " done" : ""}${t.open ? " open" : ""}` }, row);
        if (t.open) {
          const field = (label, control) =>
            make(doc, "div", { className: "tm-row tm-field" }, make(doc, "span", { textContent: label }), control);
          box.append(
            field("Titre", make(doc, "input", { type: "text", value: t.title, className: "tm-name",
              onchange: e => e.target.value.trim() && update({ title: e.target.value.trim() }) })),
            make(doc, "textarea", { value: t.desc, rows: 3, placeholder: "Descriptif",
              className: "tm-desc", onchange: e => update({ desc: e.target.value }) }),
            field("État", menu(doc, stateItems, t.state, v => update({ state: v }))),
            field("Priorité", menu(doc, numbers, String(t.priority), v => update({ priority: Number(v) }))),
            field("Création", make(doc, "span", { textContent: t.created ? fr(t.created) : "–" })),
            field("Échéance", make(doc, "input", { type: "date", value: t.due,
              onchange: e => update({ due: e.target.value }) })),
            field("Réalisation", make(doc, "input", { type: "date", value: t.completed || "",
              onchange: e => update({ completed: e.target.value }) })),
            make(doc, "div", { className: "tm-row tm-folder" },
              make(doc, "span", { className: "tm-title", textContent: `📁 ${Store.folderName(t.folder)}` }),
              make(doc, "button", { className: "tm-btn", textContent: "ranger ici",
                title: "Rattacher la tâche au dossier affiché", hidden: !folder || folder === t.folder,
                onclick: () => update({ folder }) })));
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
          box.append(make(doc, "button", { className: "tm-btn tm-delete", textContent: "Supprimer la tâche",
            onclick: () => {
              if (Services.prompt.confirm(win, "Tâches et mails", `Supprimer la tâche « ${t.title} » ?`)) {
                send({ type: "delete", id: t.id });
              }
            } }));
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

      const add = extra => send({ type: "add", folder: win.gFolder?.URI || "", ...extra });
      const input = make(doc, "input", { type: "text", placeholder: "Nouvelle tâche + Entrée" });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && input.value.trim()) {
          add({ title: input.value.trim() });
          input.value = "";
        }
      });
      const head = make(doc, "div", { className: "tm-head" }, input,
        make(doc, "button", { className: "tm-btn tm-report", textContent: "📄", title: "Rapport des tâches",
          onclick: () => send({ type: "report" }) }),
        make(doc, "button", { className: "tm-btn", textContent: "⚙", title: "Réglages",
          onclick: () => send({ type: "settings" }) }));
      const views = make(doc, "div", { className: "tm-head tm-views" });
      const banner = make(doc, "button", { className: "tm-banner", hidden: true,
        onclick: () => toggleFilter(win, win.tmFilter) });
      const list = make(doc, "div", { className: "tm-list" });
      // Déposer dans le vide ou sur la barre du haut crée une nouvelle tâche.
      dropZone(head, mails => add({ mails }));
      dropZone(list, mails => add({ mails }));
      const filterText = make(doc, "input", { type: "search", placeholder: "Filtrer les tâches…",
        className: "tm-search", value: search,
        oninput: e => {
          search = e.target.value;
          panes.forEach(render);
        } });
      pane.append(head, views, filterText, banner, list);
      // Le panneau suit le dossier et la sélection ; le filtre reste actif d'un dossier à l'autre.
      win.addEventListener("folderURIChanged", () => win.setTimeout(() => {
        if (win.tmFilter) {
          applyFilter(win);
        }
        render(win);
      }, 300));
      win.threadTree?.addEventListener("select", () => {
        if (pref("view", "all") === "sel") {
          render(win);
        }
      });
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
            try {
              inject(win);
            } catch (error) {
              console.error("Tâches et mails : panneau", error);
            }
          }
        }
      }
    }

    this.cleanup = () => {
      timer?.cancel();
      if (mfnListener) {
        MailServices.mfn.removeListener(mfnListener);
      }
      columns?.removeCustomColumn(COLUMN);
      for (const win of panes) {
        if (win.tmFilter) {
          win.tmFilter = "";
          applyFilter(win);
        }
        win.document.getElementById("tm-pane")?.remove();
        win.document.getElementById("tm-split")?.remove();
        win.windowUtils.removeSheetUsingURIString(css, win.windowUtils.AUTHOR_SHEET);
      }
      panes.clear();
    };

    return {
      taskPane: {
        async show(newTasks, newSettings) {
          // Copie dans ce contexte pour ne pas dépendre de celui de l'arrière-plan.
          tasks = JSON.parse(JSON.stringify(newTasks));
          settings = JSON.parse(JSON.stringify(newSettings));
          if (!timer) {
            try {
              addExtras();
            } catch (error) {
              console.error("Tâches et mails : filtre ou suivi des déplacements indisponible", error);
            }
            timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
            timer.initWithCallback(scan, 1000, Ci.nsITimer.TYPE_REPEATING_SLACK);
          }
          scan();
          try {
            columns?.refreshCustomColumn(COLUMN);
          } catch (error) {
            console.error("Tâches et mails : colonne", error);
          }
          for (const win of panes) {
            if (win.tmFilter) {
              applyFilter(win);
            }
            render(win);
          }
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
