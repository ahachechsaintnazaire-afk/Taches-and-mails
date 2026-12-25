"use strict";
/* globals ExtensionCommon, ChromeUtils, Services, Cc, Ci */

var taskPane = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
    const extension = context.extension;
    const TASK_TYPE = "text/x-tm-task";
    // Fenêtres about:3pane équipées, avec leur état : { filter, conversation, pressed, pending, listeners }.
    const panes = new Map();
    let tasks = [];
    let settings = null;
    let search = "";
    // <store>
    const Store = (() => {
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
      cc: "",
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
  filter(tasks, s, { view = "all", state = "open", folder = "", mids = [], text = "", today }) {
    const week = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
    const span = s.prioMax - s.prioMin;
    return tasks.filter(t => {
      if (state === "open" ? this.isClosed(t, s) : state !== "all" && t.state !== state) {
        return false;
      }
      if (text && !`${t.title} ${t.desc} ${t.mails.map(m => m.subject).join(" ")}`
        .toLowerCase().includes(text.toLowerCase())) {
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
        open: false, mails: [], created: new Date(now).toLocaleDateString("sv-SE"), completed: "" };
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
    } else if (a.type === "collapse") {
      for (const t of list) {
        t.open = false;
      }
    } else if (!task) {
      return list;
    } else if (a.type === "link") {
      link(task, a.mails);
    } else if (a.type === "unlink") {
      task.mails = task.mails.filter(m => m.mid !== a.mid);
    } else if (a.type === "delete") {
      return list.filter(t => t !== task);
    } else if (a.type === "update") {
      const wasClosed = this.isClosed(task, s);
      for (const key of ["title", "desc", "priority", "state", "due", "open", "folder"]) {
        if (key in a) {
          task[key] = a[key];
        }
      }
      // La date de réalisation et l'état « terminé » vont ensemble.
      if ("completed" in a) {
        task.completed = a.completed;
        if (a.completed && !this.isClosed(task, s)) {
          task.state = s.states.find(x => x.closed)?.id ?? task.state;
        } else if (!a.completed && this.isClosed(task, s)) {
          task.state = s.defaultState;
        }
      } else if (this.isClosed(task, s) !== wasClosed) {
        task.completed = wasClosed ? "" : new Date(now).toLocaleDateString("sv-SE");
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

  // Événement d'agenda sur une journée (format iCalendar).
  ics({ uid, title, description, date, now = new Date() }) {
    const text = v => String(v).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
    const day = d => d.toISOString().slice(0, 10).replace(/-/g, "");
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(start.getTime() + 86400000);
    // La norme limite les lignes à 75 octets : la suite commence par une espace.
    const fold = line => {
      let out = "", size = 0;
      for (const c of line) {
        const code = c.codePointAt(0);
        const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        if (size + bytes > 75) {
          out += "\r\n ";
          size = 1;
        }
        out += c;
        size += bytes;
      }
      return out;
    };
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Taches et mails//FR", "BEGIN:VEVENT",
      `UID:${text(uid)}@taches-mails`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, "")}`,
      `DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(end)}`,
      `SUMMARY:${text(title)}`, `DESCRIPTION:${text(description)}`, "END:VEVENT", "END:VCALENDAR", ""]
      .map(fold).join("\r\n");
  },

  // Transfert d'une tâche à un collègue : objet, texte du mail et événement joint.
  transfer(task, s, mails, today, now = new Date()) {
    const fr = d => d.split("-").reverse().join("/");
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const head = [
      `Tâche : ${task.title}`,
      `État : ${s.states.find(x => x.id === task.state)?.name || ""}`,
      `Priorité : ${task.priority}`,
      task.due ? `Échéance : ${fr(task.due)}` : `Sans échéance (événement placé le ${fr(today)})`,
    ];
    if (task.desc) {
      head.push("", task.desc);
    }
    const blocks = mails.map(m => [
      `--- Mail : ${m.subject}`,
      m.author ? `De : ${m.author}` : "",
      m.date ? `Date : ${m.date}` : "",
      "",
      m.missing ? "(mail introuvable : ni son texte ni sa pièce jointe ne sont inclus)"
        : m.text.length > 4000
          ? `${m.text.slice(0, 4000)}\n[… ${m.attached ? "suite dans le mail joint" : "texte coupé"}]` : m.text,
      m.missing || m.attached ? "" : "(le mail d'origine n'a pas pu être joint)",
    ].filter((line, i) => i === 3 || line).join("\n"));
    const full = [...head, "", ...blocks.flatMap(b => [b, ""])].join("\n").trim();
    return {
      subject: `Tâche : ${task.title}`,
      body: `<div style="white-space: pre-wrap">${esc(full)}</div>`,
      ics: this.ics({ uid: task.id, title: task.title, description: full, date: task.due || today, now }),
    };
  },

  // Rapport HTML : liste imbriquée suivant l'arborescence des dossiers.
  report(tasks, s, today) {
    const r = s.report;
    const fr = d => (d ? d.split("-").reverse().join("/") : "");
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const fill = (text, values) =>
      text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
    const html = text => esc(text).replace(/\n/g, "<br>");
    const root = { tasks: [], children: new Map() };
    for (const t of this.sort(tasks.filter(x => r.states.includes(x.state)), s)) {
      let node = root;
      // On ignore « imap://compte@serveur » pour ne garder que le chemin des dossiers.
      const parts = t.folder ? t.folder.split("/").slice(3) : [];
      for (const part of parts.length ? parts : [""]) {
        const name = this.folderName(part);
        if (!node.children.has(name)) {
          node.children.set(name, { tasks: [], children: new Map() });
        }
        node = node.children.get(name);
      }
      node.tasks.push(t);
    }
    const line = t => fill(r.line, {
      titre: t.title,
      priorite: t.priority,
      etat: s.states.find(x => x.id === t.state)?.name || "",
      echeance: t.due ? `échéance ${fr(t.due)}` : "",
      creation: fr(t.created),
      realisation: fr(t.completed),
      detail: t.desc,
      dossier: this.folderName(t.folder),
      mails: t.mails.map(m => `mail : ${m.subject}`).join("\n"),
    }).replace(/ +$/gm, "").replace(/\n{2,}/g, "\n").trim();
    const list = node => {
      const items = node.tasks.map(t => `<li>${html(line(t))}</li>`);
      for (const [name, child] of [...node.children].sort((a, b) => a[0].localeCompare(b[0]))) {
        items.push(`<li><b>${esc(name)}</b>${list(child)}</li>`);
      }
      return `<ul>${items.join("")}</ul>`;
    };
    const date = fr(today);
    return {
      subject: fill(r.subject, { date }),
      body: `<p>${html(fill(r.header, { date }))}</p>${list(root)}<p>${html(fill(r.footer, { date }))}</p>`,
    };
  },
};
return Store;
    })();
    // </store>
    // <css>
    const CSS = "/* L'arbre prend la place libre : le panneau reste en bas et la barre suit la souris. */\n#folderPane > #folderTree { flex: 1 1 0; min-height: 0; }\n#tm-split { flex: 0 0 7px; touch-action: none; cursor: ns-resize; border-top: 1px solid color-mix(in srgb, currentColor 25%, transparent); }\n#tm-panel { flex: 0 1 auto; display: flex; flex-direction: column; min-height: 80px; overflow: hidden; font-size: 0.95em; }\n#tm-panel .tm-head { display: flex; gap: 4px; align-items: center; padding: 2px 6px; }\n#tm-panel .tm-head input[type=\"text\"] { flex: 1; min-width: 0; }\n#tm-panel .tm-head, #tm-panel .tm-banner { flex: none; }\n#tm-panel .tm-list { flex: 1 1 0; min-height: 0; overflow: auto; padding: 0 4px 8px; }\n#tm-panel .tm-task { border-inline-start: 4px solid; border-radius: 4px; margin: 3px 0; padding: 2px 4px; }\n#tm-panel .p1 { border-color: #e0393e; }\n#tm-panel .p2 { border-color: #e8930c; }\n#tm-panel .p3 { border-color: #2f9e57; }\n#tm-panel .tm-row { display: flex; align-items: center; gap: 4px; }\n#tm-panel .tm-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#tm-panel .done .tm-title { text-decoration: line-through; opacity: 0.6; }\n#tm-panel .tm-btn { background: none; border: 0; color: inherit; cursor: pointer; padding: 0 3px; min-width: 0; margin: 0; }\n#tm-panel .tm-mail { display: flex; gap: 4px; padding-inline-start: 18px; cursor: pointer; }\n#tm-panel .tm-mail span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#tm-panel .tm-mail:hover span { text-decoration: underline; }\n#tm-panel .tm-due { width: 8.5em; font-size: 0.85em; }\n#tm-panel .late { color: #e0393e; }\n#tm-panel .tm-drop { outline: 2px dashed #2f6fd6; outline-offset: -2px; }\n#tm-panel .tm-empty { padding: 8px; opacity: 0.7; }\n#tm-panel .tm-meta menulist { min-width: 0; margin: 1px 0; font-size: 0.85em; }\n#tm-panel .tm-views menulist { flex: 1; min-width: 0; margin: 0; }\n#tm-panel .tm-desc { width: 100%; box-sizing: border-box; resize: vertical; font: inherit; font-size: 0.9em; }\n#tm-panel .tm-folder { font-size: 0.85em; opacity: 0.8; }\n#tm-panel .tm-filter.on, #tm-panel .tm-banner { background: #2f6fd6; color: white; border-radius: 4px; }\n#tm-panel .tm-banner { margin: 2px 6px; border: 0; cursor: pointer; }\n#tm-panel .tm-banner[hidden], #tm-panel .tm-wide[hidden] { display: none; }\n#tm-panel .tm-wide { flex: none; margin: 0 6px 2px; text-align: start; }\n#tm-panel .tm-line { cursor: pointer; }\n#tm-panel .tm-task { border: 0; padding: 1px 2px; margin: 0; }\n#tm-panel .tm-task.open { background: color-mix(in srgb, currentColor 8%, transparent); margin: 3px 0; padding: 3px 4px; }\n#tm-panel .tm-line:hover { background: color-mix(in srgb, #2f6fd6 25%, transparent); }\n#tm-panel .tm-line .tm-filter { min-width: 2.4em; }\n#tm-panel .tm-badge { min-width: 1.6em; text-align: center; color: white; font-weight: bold; border-radius: 2px; }\n#tm-panel .tm-state { width: 4.5em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; opacity: 0.8; font-size: 0.9em; }\n#tm-panel .tm-date { font-size: 0.85em; }\n#tm-panel .soon { color: #e8930c; font-weight: bold; }\n#tm-panel .late { font-weight: bold; }\n#tm-panel .tm-field > span:first-child { width: 6.5em; flex: none; opacity: 0.8; }\n#tm-panel .tm-field > :last-child { flex: 1; min-width: 0; }\n#tm-panel .tm-search { flex: none; height: auto; margin: 2px 6px; }\n";
    // </css>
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

    // Identifiants des mails auxquels celui-ci répond (en-tête « References »).
    const references = hdr => Array.from({ length: hdr.numReferences }, (_, i) => hdr.getStringReference(i));

    // Dossiers où chercher : le dossier affiché d'abord, les archives (doublons possibles) en dernier.
    function searchedFolders(current) {
      const { Trash, Junk, Drafts, Templates, Queue, Virtual, Archive } = Ci.nsMsgFolderFlags;
      const rank = f => (f === current ? 0 : f.isSpecialFolder(Archive, true) ? 2 : 1);
      return MailServices.accounts.allServers
        .filter(server => !["nntp", "rss", "im"].includes(server.type))
        .flatMap(server => [...server.rootFolder.descendants])
        .filter(f => !f.isSpecialFolder(Trash | Junk, true) && !f.getFlag(Virtual) &&
          !f.getFlag(Drafts) && !f.getFlag(Templates) && !f.getFlag(Queue))
        .sort((a, b) => rank(a) - rank(b));
    }

    // Tous les mails des conversations d'une tâche, y compris dans les autres dossiers.
    async function findConversations(win, task, current, view) {
      const ids = new Set(task.mails.map(m => m.mid));
      const folders = searchedFolders(current);
      const open = folder => {
        try {
          return folder.msgDatabase;
        } catch {
          return null; // dossier jamais ouvert, sans index
        }
      };
      const wasOpen = new Set(folders.filter(f => f.databaseOpen));
      const pause = () => new Promise(resolve => win.setTimeout(resolve, 0));
      // 1. Compléter les identifiants à partir des mails liés, où qu'ils soient rangés.
      const missing = new Set(ids);
      for (const folder of folders) {
        if (!missing.size || view.stopped) {
          break;
        }
        const db = open(folder);
        for (const mid of db ? [...missing] : []) {
          const hdr = db.getMsgHdrForMessageID(mid);
          if (hdr) {
            missing.delete(mid);
            references(hdr).forEach(r => ids.add(r));
            // Thunderbird regroupe aussi des mails sans en-tête « References ».
            const thread = db.getThreadContainingMsgHdr(hdr);
            for (let i = 0; i < (thread?.numChildren || 0); i++) {
              ids.add(thread.getChildHdrAt(i).messageId);
            }
          }
        }
        await pause();
      }
      // 2. Parcourir les dossiers par petits lots, pour ne pas figer Thunderbird.
      const found = new Map();
      for (const folder of folders) {
        const db = view.stopped ? null : open(folder);
        if (!db) {
          continue;
        }
        let used = false;
        let start = Date.now();
        for (const hdr of db.enumerateMessages()) {
          if (!found.has(hdr.messageId) && !(hdr.flags & Ci.nsMsgMessageFlags.IMAPDeleted) &&
              (ids.has(hdr.messageId) || references(hdr).some(r => ids.has(r)))) {
            found.set(hdr.messageId, hdr);
            used = true;
          }
          if (Date.now() - start > 30) {
            await pause();
            if (view.stopped) {
              break;
            }
            start = Date.now();
          }
        }
        if (!used && !wasOpen.has(folder)) {
          folder.msgDatabase = null; // libère la mémoire
        }
      }
      return [...found.values()];
    }

    // Vue « synthétique » de Thunderbird : une liste de mails venant de plusieurs dossiers.
    function conversationView(win, task, current) {
      return {
        customColumns: [],
        found: null,
        stopped: false,
        search(listener, whenDone) {
          this.stopped = false;
          this.listener = listener;
          this.whenDone = whenDone;
          listener.onNewSearch();
          (this.found ? Promise.resolve(this.found) : findConversations(win, task, current, this))
            .catch(error => {
              console.error("Tâches et mails : conversations", error);
              return [];
            })
            .then(found => {
              if (this.listener !== listener) {
                return;
              }
              this.found = found;
              found.forEach(hdr => listener.onSearchHit(hdr, hdr.folder));
              this.finish();
            });
        },
        finish() {
          const { listener, whenDone } = this;
          this.listener = this.whenDone = null;
          listener?.onSearchDone(0);
          whenDone?.();
        },
        abortSearch() {
          this.stopped = true;
          this.finish();
        },
        getMsgHdrForMessageID(mid) {
          return this.found?.find(hdr => hdr.messageId === mid) || null;
        },
        setPersistedSetting() {},
      };
    }

    const tabmailOf = win => win.browsingContext.topChromeWindow.gTabmail;

    // Affiche les conversations dans un onglet à part, avec les dossiers et les tâches à gauche.
    // La liste d'origine n'est jamais modifiée : fermer l'onglet suffit pour la retrouver.
    function showConversations(win) {
      const task = tasks.find(t => t.id === panes.get(win).filter);
      if (!task) {
        return;
      }
      const tabmail = tabmailOf(win);
      closeConversations(tabmail);
      const view = conversationView(win, task, win.gFolder);
      const { byDate } = Ci.nsMsgViewSortType;
      const wrapper = win.gViewWrapper;
      view.defaultSort = [[byDate, wrapper?.primarySortType === byDate
        ? wrapper.primarySortOrder : Ci.nsMsgViewSortOrder.descending]];
      // Mêmes colonnes que le dossier, plus l'emplacement de chaque mail.
      const columns = Object.fromEntries(win.threadPane.columns.map(c =>
        [c.id, { visible: !c.hidden || c.id === "locationCol", ordinal: c.ordinal }]));
      view.getPersistedSetting = () => columns;
      const tab = tabmail.openTab("mail3PaneTab", { folderPaneVisible: true,
        syntheticView: view, title: `Conversations : ${task.title}` });
      tab.tmConversation = { taskId: task.id, origin: win };
      // Le panneau apparaît dès que l'onglet est chargé, sans attendre le prochain passage.
      for (const delay of [100, 300, 600]) {
        win.setTimeout(scan, delay);
      }
    }

    function closeConversations(tabmail) {
      for (const tab of [...(tabmail?.tabInfo || [])]) {
        if (tab.tmConversation) {
          tabmail.closeTab(tab);
        }
      }
    }

    // Thunderbird laisse la liste des dossiers vide dans une vue « conversation » : on la remplit.
    async function showFolders(win) {
      await win.hasDOMContentLoaded.promise;
      win.paneLayout.folderPaneSplitter.isDisabled = false;
      // folderPane.init() ajoute lui-même cet écouteur : éviter le doublon.
      MailServices.mailSession.RemoveFolderListener(win.folderListener);
      await win.folderPane.init();
    }

    // Quitte l'onglet des conversations et rend la main à l'onglet d'origine.
    function leaveConversations(win, then) {
      const { origin } = panes.get(win).conversation;
      const tabmail = tabmailOf(win);
      const target = tabmail.tabInfo.find(t => t.chromeBrowser?.contentWindow === origin) || tabmail.tabInfo[0];
      tabmail.switchToTab(target);
      if (panes.has(origin)) {
        then?.(origin);
      }
      closeConversations(tabmail);
    }

    // Dossier de travail : dans l'onglet des conversations, celui de l'onglet d'origine.
    const currentFolder = win => {
      const origin = panes.get(win)?.conversation?.origin;
      return origin ? (panes.has(origin) ? origin.gFolder : null) : win.gFolder;
    };

    function applyFilter(win) {
      const wrapper = win.gViewWrapper;
      const id = panes.get(win).filter;
      if (!wrapper?.search || panes.get(win).conversation) {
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
      const state = panes.get(win);
      if (state.conversation) {
        leaveConversations(win, origin => {
          panes.get(origin).filter = "";
          toggleFilter(origin, id);
        });
        return;
      }
      state.filter = state.filter === id ? "" : id;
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
      const list = doc.querySelector("#tm-panel .tm-list");
      if (!list || !settings) {
        return;
      }
      // Redessiner pendant un clic ferait disparaître le bouton visé, et le clic serait perdu.
      const state = panes.get(win);
      if (state.pressed) {
        state.pending = true;
        return;
      }
      const view = pref("view", "all");
      const stateFilter = pref("state", "open");
      const folder = currentFolder(win)?.URI || "";
      const mids = view === "sel" ? (win.gDBView?.getSelectedMsgHdrs() || []).map(h => h.messageId) : [];
      const stateItems = settings.states.map(x => [x.id, x.name]);
      const numbers = [];
      for (let p = settings.prioMin; p <= settings.prioMax; p++) {
        numbers.push([String(p), String(p)]);
      }

      doc.querySelector("#tm-panel .tm-views").replaceChildren(
        menu(doc, [["all", "Tous les dossiers"], ["folder", "Ce dossier"], ["sub", "Dossier et sous-dossiers"],
          ["sel", "Mail sélectionné"], ["hot", "Urgentes"]], view,
          v => { setPref("view", v); [...panes.keys()].forEach(render); }),
        menu(doc, [["open", "En cours"], ["all", "Tous états"], ...stateItems], stateFilter,
          v => { setPref("state", v); [...panes.keys()].forEach(render); }));

      const banner = doc.querySelector("#tm-panel .tm-banner");
      const filtered = tasks.find(t => t.id === state.filter);
      banner.hidden = !filtered;
      banner.textContent = filtered
        ? `${state.conversation ? "Conversations" : "Mails"} de « ${filtered.title} » — tout afficher ✕` : "";
      const wide = doc.querySelector("#tm-panel .tm-wide");
      wide.hidden = !filtered?.mails.length && !state.conversation;
      wide.textContent = state.conversation ? "💬 Revenir aux seuls mails liés" : "💬 Élargir aux conversations";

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
          make(doc, "button", { className: `tm-btn tm-filter${state.filter === t.id ? " on" : ""}`,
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
          box.append(make(doc, "button", { className: "tm-btn tm-transfer", textContent: "✉ Transférer à un collègue",
            title: "Brouillon avec l'événement d'agenda et les mails liés",
            onclick: () => send({ type: "transfer", id: t.id }) }));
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

    function removePanel(doc) {
      for (const id of ["tm-pane", "tm-panel", "tm-split", "tm-style"]) {
        doc.getElementById(id)?.remove();
      }
    }

    function inject(win, conversation = null) {
      const doc = win.document;
      const folderPane = doc.getElementById("folderPane");
      if (!folderPane || panes.has(win)) {
        return;
      }
      removePanel(doc); // reste éventuel d'une version précédente
      // Les écouteurs posés sur la fenêtre doivent disparaître avec le module : sinon, après une
      // mise à jour sans redémarrage, l'ancienne version redessine le panneau de la nouvelle.
      const listeners = new win.AbortController();
      const { signal } = listeners;
      const state = { filter: conversation?.taskId || "", conversation, pressed: 0, pending: false, listeners };
      // La politique de sécurité de cette page autorise les styles en ligne.
      (doc.head || doc.documentElement).append(make(doc, "style", { id: "tm-style", textContent: CSS }));
      const pane = make(doc, "div", { id: "tm-panel" });
      pane.style.height = `${Services.prefs.getIntPref("extensions.tachesmails.panelHeight", 340)}px`;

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
          Services.prefs.setIntPref("extensions.tachesmails.panelHeight",
            Math.round(pane.getBoundingClientRect().height));
        }, { once: true });
      });

      const add = extra => send({ type: "add", folder: currentFolder(win)?.URI || "", ...extra });
      const input = make(doc, "input", { type: "text", placeholder: "Nouvelle tâche + Entrée" });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && input.value.trim()) {
          add({ title: input.value.trim() });
          input.value = "";
        }
      });
      const head = make(doc, "div", { className: "tm-head" }, input,
        make(doc, "button", { className: "tm-btn tm-collapse", textContent: "⊟", title: "Tout replier",
          onclick: () => send({ type: "collapse" }) }),
        make(doc, "button", { className: "tm-btn tm-report", textContent: "📄", title: "Rapport des tâches",
          onclick: () => send({ type: "report" }) }),
        make(doc, "button", { className: "tm-btn", textContent: "⚙", title: "Réglages",
          onclick: () => send({ type: "settings" }) }));
      const views = make(doc, "div", { className: "tm-head tm-views" });
      const banner = make(doc, "button", { className: "tm-banner", hidden: true,
        onclick: () => {
          if (state.conversation) {
            leaveConversations(win, origin => panes.get(origin).filter && toggleFilter(origin, panes.get(origin).filter));
          } else {
            toggleFilter(win, state.filter);
          }
        } });
      const wide = make(doc, "button", { className: "tm-btn tm-wide", hidden: true,
        title: "Tous les mails des mêmes conversations, réponses envoyées et autres dossiers compris",
        onclick: () => (state.conversation ? leaveConversations(win) : showConversations(win)) });
      const list = make(doc, "div", { className: "tm-list" });
      // Déposer dans le vide ou sur la barre du haut crée une nouvelle tâche.
      dropZone(head, mails => add({ mails }));
      dropZone(list, mails => add({ mails }));
      const filterText = make(doc, "input", { type: "search", placeholder: "Filtrer les tâches…",
        className: "tm-search", value: search,
        oninput: e => {
          search = e.target.value;
          [...panes.keys()].forEach(render);
        } });
      pane.append(head, views, filterText, banner, wide, list);
      // Le panneau suit le dossier et la sélection ; le filtre reste actif d'un dossier à l'autre.
      win.addEventListener("folderURIChanged", () => win.setTimeout(() => {
        if (!panes.has(win)) {
          return;
        }
        if (state.filter) {
          applyFilter(win);
        }
        render(win);
      }, 300), { signal });
      // Thunderbird ignore les clics sur les dossiers dans une vue « conversation » :
      // on ouvre le dossier choisi dans l'onglet d'origine.
      if (conversation) {
        showFolders(win).catch(error => console.error("Tâches et mails : dossiers", error));
        win.folderTree.addEventListener("click", e => {
          const uri = e.target.closest("li")?.uri;
          if (uri && !e.target.closest(".twisty")) {
            leaveConversations(win, origin => origin.displayFolder(uri));
          }
        }, { signal });
      }
      win.threadTree?.addEventListener("select", () => {
        if (pref("view", "all") === "sel") {
          render(win);
        }
      }, { signal });
      // Les raccourcis clavier de Thunderbird ne doivent pas agir pendant la saisie.
      for (const type of ["keydown", "keypress"]) {
        pane.addEventListener(type, e => e.stopPropagation());
      }
      const release = () => {
        win.clearTimeout(state.pressed);
        state.pressed = 0;
        if (state.pending && panes.has(win)) {
          state.pending = false;
          render(win);
        }
      };
      // Le délai sert de secours si le relâchement n'arrive pas (menu ouvert, glisser-déposer).
      pane.addEventListener("pointerdown", () => {
        win.clearTimeout(state.pressed);
        state.pressed = win.setTimeout(release, 700);
      }, true);
      win.addEventListener("pointerup", () => state.pressed && win.setTimeout(release, 0), { capture: true, signal });
      folderPane.append(split, pane);
      panes.set(win, state);
      win.addEventListener("unload", () => panes.delete(win), { once: true, signal });
      render(win);
    }

    // Équipe les onglets courrier, y compris ceux ouverts plus tard.
    function scan() {
      for (const main of Services.wm.getEnumerator("mail:3pane")) {
        for (const tab of main.gTabmail?.tabInfo || []) {
          const win = tab.mode.name === "mail3PaneTab" ? tab.chromeBrowser?.contentWindow : null;
          if (win?.document.readyState === "complete") {
            try {
              inject(win, tab.tmConversation);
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
      try {
        columns?.removeCustomColumn(COLUMN);
      } catch (error) {
        console.error("Tâches et mails : colonne", error);
      }
      for (const [win, state] of panes) {
        // Une fenêtre en échec ne doit pas empêcher de nettoyer les autres.
        try {
          state.listeners.abort();
          removePanel(win.document);
          if (state.filter) {
            state.filter = "";
            applyFilter(win);
          }
        } catch (error) {
          console.error("Tâches et mails : nettoyage", error);
        }
      }
      panes.clear();
      for (const main of Services.wm.getEnumerator("mail:3pane")) {
        try {
          closeConversations(main.gTabmail);
        } catch (error) {
          console.error("Tâches et mails : onglet des conversations", error);
        }
      }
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
          for (const [win, state] of panes) {
            if (state.filter) {
              // Tâche supprimée : sans cela, la liste des mails resterait vide.
              if (!tasks.some(t => t.id === state.filter)) {
                state.filter = "";
              }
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
