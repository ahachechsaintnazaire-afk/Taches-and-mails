"use strict";
/* globals ExtensionCommon, ExtensionUtils, ChromeUtils, Services, Cc, Ci, IOUtils, PathUtils */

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
    archive: true, // archiver les mails d'une tâche terminée
    single: true, // un mail ne peut être lié qu'à une tâche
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

  scope(value) {
    // « thread » (conversations, versions 1.5.7 et 1.6.0) n'existe plus : retour aux mails liés.
    return value === "person" ? value : "linked";
  },

  color(value) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : "#64748b";
  },

  // Correspondants : seulement les expéditeurs/destinataires directs, hors identités propres.
  contacts(from, to, own) {
    const external = addresses => addresses.map(a => a.trim().toLowerCase()).filter(a => a && !own.has(a));
    const senders = external(from);
    return [...new Set(senders.length ? senders : external(to))];
  },

  BACKUP: { folder: "", keep: 30, id: "", last: "", file: "", hash: "", error: "" },

  // Contenu d'une sauvegarde : le même format que l'export, sans l'état plié ou déplié des fiches.
  backupText(tasks, settings) {
    return JSON.stringify({ tasks: tasks.map(t => ({ ...t, open: false })), settings }, null, 2);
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

  // Tâches actives d'abord, puis par priorité, puis groupées par état (« à faire » en tête, les autres
  // dans l'ordre des réglages), puis par titre (sans tenir compte des accents ni des majuscules).
  sort(tasks, s) {
    const way = s.highFirst ? -1 : 1;
    const { compare } = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
    const ranks = new Map(s.states.map((x, i) => [x.id, x.id === "todo" ? -1 : i]));
    const rank = t => ranks.get(t.state) ?? s.states.length;
    return [...tasks].sort((a, b) =>
      this.isClosed(a, s) - this.isClosed(b, s) || way * (a.priority - b.priority) ||
      rank(a) - rank(b) ||
      compare(a.title.trim(), b.title.trim()));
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

  // Mails qu'une action voudrait lier alors qu'une autre tâche les a déjà : [{ mail, task }].
  refused(tasks, a, s) {
    if (!s.single || !["add", "link"].includes(a.type)) {
      return [];
    }
    return (a.mails || []).flatMap(mail => {
      const task = tasks.find(t => t.id !== a.id && t.mails.some(m => m.mid === mail.mid));
      return task ? [{ mail, task }] : [];
    });
  },

  // Mails à déplacer quand la tâche se termine : pas ceux dont une autre tâche encore active a besoin.
  archivable(tasks, task, s) {
    const active = tasks.filter(t => t !== task && !this.isClosed(t, s));
    return task.mails.filter(m => !active.some(t => t.mails.some(x => x.mid === m.mid)));
  },

  apply(tasks, a, s, now = Date.now()) {
    const refused = this.refused(tasks, a, s).map(r => r.mail);
    if (refused.length) {
      a = { ...a, mails: a.mails.filter(m => !refused.includes(m)) };
      if (a.type === "add" && !a.title && !a.mails.length) {
        return tasks;
      }
    }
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
        scope: "linked", color: "#64748b", colorMails: false, open: false, mails: [], created: new Date(now).toLocaleDateString("sv-SE"), completed: "" };
      link(t, a.mails);
      list.push(t);
    } else if (a.type === "moved") {
      // La tâche suit ses mails quand le dernier d'entre eux quitte son dossier (« stay » : ceux qui y restent).
      for (const t of list) {
        if (t.folder === a.from && t.mails.some(m => a.mids.includes(m.mid)) &&
            !t.mails.some(m => a.stay?.includes(m.mid))) {
          t.folder = a.to;
        }
      }
    } else if (a.type === "folderMoved") {
      for (const t of list) {
        if (t.folder === a.from || t.folder.startsWith(`${a.from}/`)) {
          t.folder = a.to + t.folder.slice(a.from.length);
        }
        for (const m of t.mails) {
          if (m.from === a.from || m.from?.startsWith(`${a.from}/`)) {
            m.from = a.to + m.from.slice(a.from.length);
          }
        }
      }
    } else if (a.type === "origin") {
      // Dossier d'origine des mails archivés, pour pouvoir les y remettre ; vide une fois remis.
      for (const m of list.flatMap(t => t.mails)) {
        const item = a.items.find(x => x.mid === m.mid);
        if (item?.from) {
          m.from = item.from;
        } else if (item) {
          delete m.from;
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
      if ("scope" in a) task.scope = this.scope(a.scope);
      if ("color" in a) task.color = this.color(a.color);
      if ("colorMails" in a) task.colorMails = a.colorMails === true;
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

  esc: v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`),

  // Couleur d'une priorité, comme dans le panneau : du cyan (peu urgent) au magenta puis au rouge (très urgent).
  // En hexadécimal, car certaines messageries ignorent hsl().
  prioColor(priority, s) {
    const span = Math.max(1, s.prioMax - s.prioMin);
    const rank = Math.min(1, Math.max(0, (s.highFirst ? priority - s.prioMin : s.prioMax - priority) / span));
    const hue = Math.round(190 + 170 * rank);
    const part = n => {
      const k = (n + hue / 30) % 12;
      return Math.round(255 * (0.45 - 0.405 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
    };
    return `#${part(0)}${part(8)}${part(4)}`;
  },

  // Morceaux des mails produits (rapport et transfert). Tableaux et styles en ligne : c'est ce que
  // toutes les messageries, Outlook compris, savent afficher.
  html: {
    font: "font-family:Segoe UI,Calibri,Arial,sans-serif;color:#1f2937;",
    text: v => Store.esc(v).replace(/\n/g, "<br>"),
    line: (style, html) => (html ? `<div style="${style}">${html}</div>` : ""),
    // Encadré avec un trait de couleur à gauche. « border=1 » puis bordure retirée par le style : sinon,
    // l'éditeur de Thunderbird entoure les tableaux de pointillés rouges.
    card: (color, background, html) => `<table width="100%" cellpadding="0" cellspacing="0" border="1" `
      + `style="border-collapse:collapse;border:none;margin:0;"><tr><td width="6" bgcolor="${color}" style="border:none;width:6px;background-color:${color};font-size:1px;">&nbsp;</td>`
      + `<td bgcolor="${background}" style="border:none;background-color:${background};padding:12px 16px;${Store.html.font}">${html}</td></tr></table>`,
    gap: px => `<div style="height:${px}px;line-height:${px}px;font-size:1px;">&nbsp;</div>`,
    badge: (color, label) => `<span style="background-color:${color};color:#ffffff;font-size:13px;font-weight:bold;">&nbsp;${Store.esc(label)}&nbsp;</span>`,
  },

  // État et échéance d'une tâche, sur une ligne. Échéance dépassée en rouge, proche en orange.
  statusLine(task, s, today) {
    const parts = [`<b>${this.esc(s.states.find(x => x.id === task.state)?.name || "")}</b>`];
    if (task.due) {
      const week = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
      const color = this.isClosed(task, s) || task.due > week ? "#4b5563" : task.due < today ? "#dc2626" : "#c2410c";
      parts.push(`<span style="color:${color};font-weight:bold;">échéance ${task.due.split("-").reverse().join("/")}`
        + `${color === "#dc2626" ? " (dépassée)" : ""}</span>`);
    }
    return parts.join(" &nbsp;·&nbsp; ");
  },

  // Transfert d'une tâche à un collègue : objet, texte du mail et événement joint.
  transfer(task, s, mails, today, now = new Date()) {
    const fr = d => d.split("-").reverse().join("/");
    const h = this.html;
    const head = [
      `Tâche : ${task.title}`,
      `État : ${s.states.find(x => x.id === task.state)?.name || ""}`,
      `Priorité : ${task.priority}`,
      task.due ? `Échéance : ${fr(task.due)}` : `Sans échéance (événement placé le ${fr(today)})`,
    ];
    if (task.desc) {
      head.push("", task.desc);
    }
    const parts = mails.map(m => ({
      title: m.subject,
      from: [m.author ? `De : ${m.author}` : "", m.date ? `Date : ${m.date}` : ""].filter(Boolean),
      text: m.missing ? "" : (m.text.length > 4000 ? m.text.slice(0, 4000) : m.text).replace(/\n\s*\n\s*\n/g, "\n\n").trim(),
      note: m.missing ? "(mail introuvable : ni son texte ni sa pièce jointe ne sont inclus)"
        : [m.text.length > 4000 ? `[… ${m.attached ? "suite dans le mail joint" : "texte coupé"}]` : "",
          m.attached ? "" : "(le mail d'origine n'a pas pu être joint)"].filter(Boolean).join("\n"),
    }));
    // Texte simple pour l'agenda, mise en forme pour le mail.
    const full = [...head, "", ...parts.flatMap(p =>
      [[`--- Mail : ${p.title}`, ...p.from, "", p.text, p.note].filter((v, i, all) => v || all[i - 1]).join("\n"), ""])].join("\n").trim();
    const small = "font-size:12px;color:#6b7280;margin-top:3px;";
    const body = [
      h.card(this.color(task.color), "#eef2f7", [
        h.line("font-size:12px;color:#6b7280;", "TÂCHE TRANSMISE"),
        h.line("font-size:22px;font-weight:bold;margin:4px 0 8px 0;", this.esc(task.title)),
        h.line("font-size:14px;", `${h.badge(this.prioColor(task.priority, s), `Priorité ${task.priority}`)} &nbsp; `
          + `${this.statusLine(task, s, today)}${task.due ? "" : ` &nbsp;·&nbsp; sans échéance (événement placé le ${fr(today)})`}`),
      ].join("")),
      task.desc ? h.gap(14) + h.card("#eab308", "#fefce8",
        h.line("font-size:12px;font-weight:bold;color:#854d0e;margin-bottom:4px;", "COMMENTAIRE")
        + h.line("font-size:15px;", h.text(task.desc))) : "",
      parts.length ? h.gap(20) + h.line(`${h.font}font-size:17px;font-weight:bold;color:#1d4ed8;`,
        parts.length > 1 ? `Les ${parts.length} mails liés` : "Le mail lié") : "",
      ...parts.map(p => h.gap(10) + h.card("#93c5fd", "#f9fafb", [
        h.line("font-size:15px;font-weight:bold;", this.esc(p.title)),
        h.line(small, p.from.map(this.esc).join(" &nbsp;·&nbsp; ")),
        h.line("font-size:13px;margin-top:10px;", h.text(p.text)),
        h.line(`${small}font-style:italic;`, h.text(p.note)),
      ].join(""))),
      h.gap(10),
    ].join("");
    return {
      subject: `Tâche : ${task.title}`,
      body,
      ics: this.ics({ uid: task.id, title: task.title, description: full, date: task.due || today, now }),
    };
  },

  // Rapport HTML : un titre par dossier, un encadré par tâche.
  report(tasks, s, today) {
    const r = s.report;
    const fr = d => (d ? d.split("-").reverse().join("/") : "");
    const h = this.html;
    const fill = (text, values) =>
      text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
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
    // Objets des mails, sans répéter « Re: » et « Tr: » d'une même conversation.
    const subjects = t => {
      const count = new Map();
      for (const m of t.mails) {
        const name = m.subject.replace(/^(\s*(re|tr|fw|fwd|réf)\s*:\s*)+/i, "").trim() || "(sans objet)";
        count.set(name, (count.get(name) || 0) + 1);
      }
      return [...count].map(([name, n]) => `✉ ${this.esc(name)}${n > 1 ? ` <b>(${n} mails)</b>` : ""}`).join("<br>");
    };
    // Une présentation personnalisée dans les réglages reste utilisée telle quelle.
    const custom = r.line.replace(/\r/g, "").trim() !== this.DEFAULTS.report.line;
    const card = t => h.card(this.color(t.color), "#f8fafc", custom ? h.line("font-size:14px;", h.text(line(t))) : [
      h.line("font-size:16px;font-weight:bold;", `${h.badge(this.prioColor(t.priority, s), t.priority)} &nbsp;${this.esc(t.title)}`),
      h.line("font-size:13px;color:#4b5563;margin-top:4px;", this.statusLine(t, s, today)),
      h.line("font-size:14px;margin-top:8px;", h.text(t.desc.trim())),
      h.line("font-size:12px;color:#6b7280;margin-top:8px;", subjects(t)),
    ].join(""));
    const sections = (node, path) => [
      node.tasks.length ? h.gap(22) + h.line(`${h.font}font-size:17px;font-weight:bold;color:#1d4ed8;border-bottom:2px solid #bfdbfe;padding-bottom:4px;`,
        `${this.esc(path.join(" › "))} <span style="font-size:13px;font-weight:normal;color:#6b7280;">(${node.tasks.length})</span>`) : "",
      ...node.tasks.map(t => h.gap(10) + card(t)),
      ...[...node.children].sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, child]) => sections(child, [...path, /^inbox$/i.test(name) ? "Boîte de réception" : name])),
    ].join("");
    const date = fr(today);
    const [title, ...intro] = fill(r.header, { date }).trim().split("\n");
    return {
      subject: fill(r.subject, { date }),
      body: h.line(`${h.font}font-size:24px;font-weight:bold;`, this.esc(title))
        + h.line(`${h.font}font-size:14px;margin-top:6px;`, h.text(intro.join("\n").trim()))
        + sections(root, []) + h.gap(22)
        + h.line(`${h.font}font-size:14px;`, h.text(fill(r.footer, { date }))),
    };
  },
};
return Store;
    })();
    // </store>
    // <css>
    const CSS = "/* Le panneau conserve le thème et le redimensionnement de Thunderbird. */\n#folderPane > #folderTree { flex: 1 1 0; min-height: 0; }\n#tm-split { flex: 0 0 7px; touch-action: none; cursor: ns-resize; border-top: 1px solid color-mix(in srgb, currentColor 20%, transparent); }\n#tm-panel { --tm-border: color-mix(in srgb, currentColor 15%, transparent); --tm-soft: color-mix(in srgb, currentColor 5%, transparent); flex: 0 1 auto; display: flex; flex-direction: column; min-height: 80px; overflow: hidden; font-size: .95em; gap: 5px; padding: 0 5px 5px; }\n#tm-panel .tm-head { display: flex; gap: 5px; align-items: center; padding: 0 2px; flex: none; }\n#tm-panel .tm-head input[type=text] { flex: 1; min-width: 0; }\n#tm-panel input:not([type=checkbox]), #tm-panel textarea { min-width: 0; border: 1px solid var(--tm-border); border-radius: 6px; background: var(--tm-soft); color: inherit; padding: 5px; font: inherit; box-sizing: border-box; }\n/* Créer (vert, bouton +) et chercher (arrondi, neutre) ne doivent pas se confondre. */\n#tm-panel .tm-create { flex: 1; min-width: 0; display: flex; border: 2px solid #16a34a; border-radius: 6px; overflow: hidden; background: color-mix(in srgb, #16a34a 12%, transparent); }\n#tm-panel .tm-create:focus-within { outline: 2px solid color-mix(in srgb, #16a34a 45%, transparent); }\n#tm-panel .tm-create .tm-new { border: 0; border-radius: 0; background: transparent; outline: none; margin: 0; font-weight: 600; }\n#tm-panel .tm-plus { flex: none; width: 2em; min-width: 0; margin: 0; padding: 0; border: 0; border-radius: 0; background: #16a34a; color: white; font: inherit; font-size: 1.15em; font-weight: bold; cursor: pointer; }\n#tm-panel .tm-plus:hover { background: #15803d; }\n#tm-panel .tm-search { flex: none; margin: 0 2px; appearance: none; border-radius: 999px !important; padding: 4px 12px !important; background-image: none !important; }\n#tm-panel .tm-list { flex: 1 1 0; min-height: 0; overflow: auto; padding: 0 1px 5px; }\n#tm-panel .tm-task { border: 1px solid transparent; border-inline-start: 4px solid var(--tm-task-color, #64748b); border-radius: 4px; padding: 0 3px; margin: 0 0 2px; }\n#tm-panel .tm-task.open { border-color: var(--tm-border); border-inline-start-color: var(--tm-task-color, #64748b); padding-bottom: 7px; margin: 4px 0; background: var(--tm-soft); }\n#tm-panel .tm-task.tm-active { background: color-mix(in srgb, var(--tm-task-color) 18%, transparent); box-shadow: 0 0 0 2px #2563a6; }\n#tm-panel .tm-row { display: flex; align-items: center; gap: 5px; min-width: 0; }\n/* Une seule ligne par tâche repliée : mails, priorité, état, titre, échéance. */\n#tm-panel .tm-line { cursor: pointer; min-height: 25px; }\n#tm-panel .tm-line:hover { background: color-mix(in srgb, currentColor 10%, transparent); border-radius: 4px; }\n#tm-panel .tm-title { flex: 1; min-width: 3em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\n#tm-panel .done .tm-title { text-decoration: line-through; opacity: .6; }\n#tm-panel .tm-btn { background: transparent; border: 1px solid transparent; border-radius: 5px; color: inherit; cursor: pointer; padding: 4px 5px; min-width: 0; margin: 0; font: inherit; }\n#tm-panel .tm-btn:hover { background: var(--tm-soft); border-color: var(--tm-border); }\n#tm-panel .tm-btn:focus-visible, #tm-panel .tm-swatch:focus-visible { outline: 2px solid #3b82f6; outline-offset: 1px; }\n#tm-panel .tm-open { flex: none; min-width: 2.7em; padding: 1px 3px; text-align: center; }\n#tm-panel .tm-open.on { background: color-mix(in srgb, currentColor 18%, transparent); }\n#tm-panel .tm-banner { background: #2563a6; color: white; border-radius: 6px; }\n#tm-panel .tm-banner { flex: none; text-align: start; padding: 6px 8px; border: 0; margin: 0 2px; cursor: pointer; font: inherit; white-space: normal; }\n#tm-panel .tm-banner[hidden], #tm-panel .tm-warning[hidden], #tm-panel .tm-notice[hidden], #tm-panel .tm-wide[hidden] { display: none; }\n#tm-panel .tm-notice { flex: none; margin: 0 2px; text-align: start; white-space: pre-line; overflow-wrap: anywhere; border-color: #d97706; background: color-mix(in srgb, #d97706 15%, transparent); }\n#tm-panel .tm-warning { flex: none; margin: 0 2px; text-align: start; color: #e0393e; font-weight: bold; }\n#tm-panel .tm-wide { flex: none; display: flex; flex-wrap: wrap; gap: 1px 14px; padding: 3px 7px; border: 1px solid var(--tm-border); border-radius: 6px; margin: 0 2px; background: var(--tm-soft); }\n#tm-panel .tm-card-options { display: flex; flex-wrap: wrap; gap: 1px 14px; }\n#tm-panel .tm-card-options input { accent-color: var(--tm-task-color); }\n#tm-panel .tm-check { display: flex; align-items: center; gap: 6px; font-size: .92em; cursor: pointer; padding: 2px 0; }\n#tm-panel .tm-check input { flex: none; margin: 0; accent-color: #2563a6; }\n#tm-panel .tm-palette { display: flex; flex-wrap: wrap; gap: 5px; padding: 3px 0; }\n#tm-panel .tm-swatch { appearance: none !important; box-sizing: border-box !important; flex: 0 0 22px !important; width: 22px !important; min-width: 22px !important; max-width: 22px !important; height: 22px !important; min-height: 22px !important; max-height: 22px !important; display: inline-flex; align-items: center; justify-content: center; line-height: 1; border: 1px solid var(--tm-border); border-radius: 50%; color: white; font-weight: bold; cursor: pointer; margin: 0; padding: 0; }\n#tm-panel .tm-swatch[aria-pressed=true] { outline: 2px solid CanvasText; outline-offset: 2px; }\n#tm-panel .tm-badge { flex: none; min-width: 1.7em; text-align: center; color: white; font-weight: bold; border-radius: 3px; }\n#tm-panel .tm-state { flex: none; width: 4em; font-size: .88em; opacity: .85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n#tm-panel .tm-date { flex: none; font-size: .88em; opacity: .85; }\n#tm-panel .soon, #tm-panel .late { opacity: 1; }\n#tm-panel .soon { color: #d97706; font-weight: bold; }\n#tm-panel .late { color: #e0393e; font-weight: bold; }\n#tm-panel .tm-field { margin: 5px 0; }\n#tm-panel .tm-field > span:first-child { width: 5.7em; flex: none; opacity: .8; font-size: .9em; }\n#tm-panel .tm-field > :last-child { flex: 1; min-width: 0; }\n#tm-panel .tm-views menulist { flex: 1; min-width: 0; margin: 0; }\n#tm-panel .tm-field menulist { min-width: 0; margin: 0; font-size: .9em; }\n#tm-panel .tm-desc { width: 100%; resize: vertical; font-size: .9em; }\n#tm-panel .tm-folder { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#tm-panel .tm-place { font-size: .9em; font-weight: 600; opacity: .85; margin: 7px 0 2px; }\n#tm-panel .tm-mail { display: flex; align-items: center; gap: 4px; padding: 3px 5px; margin: 3px 0; border-radius: 4px; background: var(--tm-soft); cursor: pointer; }\n#tm-panel .tm-mail span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n#tm-panel .tm-mail:hover span { text-decoration: underline; }\n#tm-panel .tm-transfer { font-size: .9em; }\n#tm-panel .tm-delete { font-size: .85em; color: #d54848; }\n#tm-panel .tm-drop { outline: 2px dashed #3b82f6; outline-offset: -2px; }\n#tm-panel .tm-empty { padding: 8px; opacity: .7; }\n/* Les lignes recyclées par Thunderbird sont recolorées selon leur index courant. */\n#threadTree [data-tm-colored] { box-shadow: inset 4px 0 var(--tm-mail-color); }\n#threadTree [data-tm-colored]:not(.selected):not([aria-selected=true]):not(:hover) { background-color: color-mix(in srgb, var(--tm-mail-color) 13%, transparent) !important; }\n#tm-panel .tm-heading { font-weight: 700; font-size: 1em; padding: 2px 3px; }\n#threadTree [data-tm-colored] > td:first-child { box-shadow: inset 3px 0 var(--tm-mail-color); }\n#tm-panel .tm-check[hidden] { display: none !important; }\n#tm-panel .tm-mail.tm-mail-painted { border-inline-start: 3px solid var(--tm-task-color); background: color-mix(in srgb, var(--tm-task-color) 13%, transparent); }\n#tm-panel .tm-scope-error { flex-basis: 100%; color: #e87979; font-size: .85em; white-space: normal; overflow-wrap: anywhere; }\n#tm-panel .tm-scope-error[hidden] { display: none; }\n";
    // </css>
    const COLUMN = "tachesMails";
    const termId = `tachesmails#link-${Date.now()}`;
    let columns = null;
    let mfnListener = null;
    let fire = null;
    let timer = null;
    const colorCache = new Map();
    let colorJob = null;
    const pendingOptions = new Map();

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
          if (!isMove || !hdrs.length) {
            return;
          }
          const mids = [...hdrs].map(h => h.messageId);
          followMoved(mids, dest);
          if (dest.getFlag(trash)) {
            return; // la tâche ne va pas à la corbeille avec ses mails
          }
          const from = hdrs[0].folder;
          // Mails liés restés dans le dossier de départ : tant qu'il y en a, leur tâche n'en bouge pas.
          const db = openDatabase(from);
          const stay = tasks.filter(t => t.folder === from.URI).flatMap(t => t.mails.map(m => m.mid))
            .filter(mid => {
              const hdr = !mids.includes(mid) && db?.getMsgHdrForMessageID(mid);
              return hdr && !deleted(hdr);
            });
          // Archivage ou retour demandé par le module : la tâche reste rangée où elle est.
          if (mids.every(mid => expected.get(mid) > Date.now())) {
            return;
          }
          send({ type: "moved", mids, from: from.URI, to: dest.URI, stay });
        },
        folderRenamed(before, after) {
          places.clear();
          send({ type: "folderMoved", from: before.URI, to: after.URI });
        },
        folderMoveCopyCompleted(isMove, source, dest) {
          const child = isMove && !dest.getFlag(trash) && dest.getChildNamed(source.name);
          if (child) {
            places.clear();
            send({ type: "folderMoved", from: source.URI, to: child.URI });
          }
        },
      };
      const mfn = MailServices.mfn;
      mfn.addListener(mfnListener,
        mfn.msgsMoveCopyCompleted | mfn.folderRenamed | mfn.folderMoveCopyCompleted);
    }

    // Dossier d'archives réglé dans Thunderbird, ou l'un de ses sous-dossiers.
    function isArchive(folder) {
      return folder.isSpecialFolder(Ci.nsMsgFolderFlags.Archive, true) ||
        [...MailServices.accounts.allIdentities].some(({ archivesFolderURI: uri }) =>
          uri && (folder.URI === uri || folder.URI.startsWith(`${uri}/`)));
    }

    // Dossiers où chercher : le dossier affiché d'abord, puis les archives (doublons possibles),
    // et enfin, pour les seuls mails liés, la corbeille, les indésirables et les brouillons.
    function searchedFolders(current, everywhere = false, archivesFirst = false) {
      const { Trash, Junk, Drafts, Templates, Queue, Virtual } = Ci.nsMsgFolderFlags;
      const aside = f => f.isSpecialFolder(Trash | Junk, true) || f.getFlag(Drafts) || f.getFlag(Templates) || f.getFlag(Queue);
      const rank = f => (aside(f) ? 3 : f === current ? 0 : isArchive(f) ? (archivesFirst ? 0 : 2) : 1);
      return MailServices.accounts.allServers
        .filter(server => !["nntp", "rss", "im"].includes(server.type))
        .flatMap(server => [...server.rootFolder.descendants])
        .filter(f => !f.getFlag(Virtual) && (everywhere || !aside(f)))
        .sort((a, b) => rank(a) - rank(b));
    }

    function addresses(value) {
      try {
        return MailServices.headerParser.parseEncodedHeader(value || "", "UTF-8")
          .map(a => a.email?.trim().toLowerCase()).filter(Boolean);
      } catch {
        return [];
      }
    }

    function ownAddresses() {
      return new Set([...MailServices.accounts.allIdentities].map(i => i.email?.trim().toLowerCase()).filter(Boolean));
    }

    function openDatabase(folder) {
      try {
        return folder.msgDatabase;
      } catch {
        return null; // dossier jamais ouvert, sans index
      }
    }

    const pause = win => new Promise(resolve => win.setTimeout(resolve, 0));
    const deleted = hdr => !!(hdr.flags & Ci.nsMsgMessageFlags.IMAPDeleted);

    // Retrouve des mails par leur identifiant, quel que soit leur dossier actuel.
    async function locate(win, mids, current, job, archivesFirst = false) {
      const missing = new Set(mids);
      const found = new Map();
      for (const folder of searchedFolders(current, true, archivesFirst)) {
        if (!missing.size || job.stopped) {
          break;
        }
        const wasOpen = folder.databaseOpen;
        const db = openDatabase(folder);
        let used = false;
        for (const mid of db ? [...missing] : []) {
          const hdr = db.getMsgHdrForMessageID(mid);
          if (hdr && !deleted(hdr)) {
            missing.delete(mid);
            found.set(mid, hdr);
            used = true;
          }
        }
        if (db && !used && !wasOpen) {
          folder.msgDatabase = null; // libère la mémoire
        }
        await pause(win);
      }
      if (!job.stopped) {
        rememberPlaces(mids, found);
      }
      return found;
    }

    // Dossier actuel de chaque mail lié, affiché dans la fiche. « uri » vide : mail introuvable.
    const places = new Map();
    let placesJob = null;

    function rememberPlaces(mids, found) {
      const now = Date.now();
      for (const mid of mids) {
        const uri = found.get(mid)?.folder.URI || "";
        // Juste après un déplacement, le dossier d'arrivée n'est pas toujours à jour.
        if (places.get(mid)?.moved > now) {
          continue;
        }
        places.set(mid, { uri, until: now + 60000 });
      }
    }

    function refreshPlaces(win) {
      if (placesJob) {
        return;
      }
      const now = Date.now();
      const mids = tasks.filter(t => t.open).flatMap(t => t.mails.map(m => m.mid))
        .filter(mid => !(places.get(mid)?.until > now));
      if (!mids.length) {
        return;
      }
      const job = { stopped: false };
      placesJob = job;
      const before = mids.map(mid => places.get(mid)?.uri).join();
      locate(win, mids, currentFolder(win), job).catch(error => {
        console.error("Tâches et mails : dossiers des mails", error);
        rememberPlaces(mids, new Map());
      }).finally(() => {
        placesJob = placesJob === job ? null : placesJob;
        // Ne redessiner que si quelque chose a changé, pour ne pas gêner une saisie en cours.
        if (!job.stopped && before !== mids.map(mid => places.get(mid)?.uri).join()) {
          [...panes.keys()].forEach(render);
        }
      });
    }

    const folderLabel = uri => {
      const folder = folderByURI(uri);
      const name = folder?.localizedName || folder?.prettyName || Store.folderName(uri);
      // Archives rangées par année ou par mois : « 2026 » seul ne dirait pas où c'est.
      return /^\d{4}(-\d\d)?$/.test(name) && folder?.parent && !folder.parent.isServer
        ? `${folderLabel(folder.parent.URI)} / ${name}` : name;
    };

    // Mails que le module est en train de déplacer lui-même, avec une échéance.
    const expected = new Map();

    // Après un déplacement : note le nouveau dossier et met à jour la liste des mails liés.
    function followMoved(mids, dest) {
      const linked = mids.filter(mid => tasks.some(t => t.mails.some(m => m.mid === mid)));
      if (!linked.length) {
        return;
      }
      const now = Date.now();
      for (const mid of linked) {
        places.set(mid, { uri: dest.URI, until: now + 60000, moved: now + 60000 });
      }
      try {
        // En IMAP, le dossier d'arrivée ne connaît le mail qu'après une synchronisation.
        if (dest.server?.type === "imap") {
          dest.updateFolder(Services.wm.getMostRecentWindow("mail:3pane")?.msgWindow || null);
        }
      } catch (error) {
        console.error("Tâches et mails : synchronisation", error);
      }
      for (const [win, state] of panes) {
        render(win);
        if (state.conversation?.mode !== "linked" ||
            !tasks.find(t => t.id === state.filter)?.mails.some(m => linked.includes(m.mid))) {
          continue;
        }
        for (const delay of [500, 3000, 10000]) {
          win.setTimeout(() => refreshLinked(win).catch(console.error), delay);
        }
      }
    }

    // Recharge la vue des mails liés, seulement si son contenu a changé.
    async function refreshLinked(win) {
      const shown = panes.get(win)?.conversation;
      const task = tasks.find(t => t.id === shown?.taskId);
      if (!task || shown.mode !== "linked" || !shown.view.found) {
        return;
      }
      const print = hdrs => hdrs.map(h => `${h.folder.URI} ${h.messageKey}`).sort().join();
      const found = await locate(win, task.mails.map(m => m.mid), shown.folder, shown.view);
      const now = panes.get(win);
      if (now?.conversation === shown && !now.transitioning &&
          print(shown.view.found) !== print([...found.values()])) {
        showConversations(win, "linked");
      }
    }

    // Les mails liés à une tâche et, au choix, tous les échanges avec ses correspondants.
    async function findConversations(win, task, current, view) {
      const mids = task.mails.map(m => m.mid);
      const found = await locate(win, mids, current, view);
      if (Store.scope(task.scope) !== "person") {
        return [...found.values()];
      }
      const own = ownAddresses();
      const contacts = new Set([...found.values()].flatMap(hdr =>
        Store.contacts(addresses(hdr.author), addresses(hdr.recipients), own)));
      // Les anciens liens conservent au moins l'expéditeur si le message a disparu.
      for (const mail of task.mails.filter(m => !found.has(m.mid))) {
        Store.contacts(addresses(mail.author), [], own).forEach(a => contacts.add(a));
      }
      // Parcourir les dossiers par petits lots, pour ne pas figer Thunderbird.
      for (const folder of searchedFolders(current)) {
        const wasOpen = folder.databaseOpen;
        const db = view.stopped ? null : openDatabase(folder);
        if (!db) {
          continue;
        }
        let used = false;
        let start = Date.now();
        for (const hdr of db.enumerateMessages()) {
          if (!found.has(hdr.messageId) && !deleted(hdr) &&
              [...addresses(hdr.author), ...addresses(hdr.recipients)].some(a => contacts.has(a))) {
            found.set(hdr.messageId, hdr);
            used = true;
          }
          if (Date.now() - start > 30) {
            await pause(win);
            if (view.stopped) {
              break;
            }
            start = Date.now();
          }
        }
        if (!used && !wasOpen) {
          folder.msgDatabase = null; // libère la mémoire
        }
      }
      return [...found.values()];
    }

    // Vue « synthétique » de Thunderbird : une liste de mails venant de plusieurs dossiers.
    const scopeKey = task => JSON.stringify([Store.scope(task.scope), task.mails.map(m => [m.mid, m.author])]);

    // Couleurs locales : aucun tag IMAP, aucune modification du message.
    function colorRows(win) {
      const tree = win.threadTree || win.document.getElementById("threadTree");
      if (!tree?.querySelectorAll) return;
      const colored = Store.sort(tasks.filter(t => t.colorMails === true), settings);
      for (const row of tree.querySelectorAll('tr, [is="thread-card"], [is="thread-row"]')) {
        const index = row.index ?? (row.hasAttribute("data-index") ? Number(row.getAttribute("data-index")) : -1);
        let hdr;
        if (Number.isInteger(index) && index >= 0) {
          try { hdr = win.gDBView?.getMsgHdrAt(index); } catch {}
        }
        const direct = hdr && colored.find(t => t.mails.some(m => m.mid === hdr.messageId));
        const expanded = hdr && colored.find(t => {
          const cached = colorCache.get(t.id);
          return Store.scope(t.scope) !== "linked" && cached?.key === scopeKey(t) && cached.ids.has(hdr.messageId);
        });
        const task = direct || expanded;
        if (task) {
          const color = Store.color(task.color);
          if (row.style.getPropertyValue("--tm-mail-color") !== color) row.style.setProperty("--tm-mail-color", color);
          if (!row.hasAttribute("data-tm-colored")) row.setAttribute("data-tm-colored", "");
        } else if (row.hasAttribute("data-tm-colored")) {
          row.removeAttribute("data-tm-colored");
          row.style.removeProperty("--tm-mail-color");
        }
      }
    }

    function cacheColors(id, key, found) {
      // Une recherche plus ancienne peut se terminer après un changement de mode.
      if (!tasks.some(t => t.id === id && t.colorMails && scopeKey(t) === key)) return;
      colorCache.set(id, { key, ids: new Set(found.map(h => h.messageId)), until: Date.now() + 120000 });
    }

    function refreshColors(win) {
      if (!settings) return;
      colorRows(win);
      if (colorJob) return;
      const now = Date.now();
      const task = tasks.find(t => {
        if (!t.colorMails || Store.scope(t.scope) === "linked" || !t.mails.length) return false;
        const key = scopeKey(t);
        const cached = colorCache.get(t.id);
        if (cached?.key === key && cached.until >= now) return false;
        // La recherche de la vue active fournira aussi les couleurs.
        for (const { conversation } of panes.values()) {
          if (conversation?.taskId === t.id && conversation.key === key &&
              conversation.view.listener && !conversation.view.found) return false;
        }
        return true;
      });
      if (!task) return;
      const job = { stopped: false };
      colorJob = job;
      const key = scopeKey(task);
      findConversations(win, task, currentFolder(win), job).then(found => {
        if (!job.stopped) cacheColors(task.id, key, found);
      }).catch(error => {
        console.error("Tâches et mails : couleurs", error);
        if (!job.stopped) cacheColors(task.id, key, []);
      }).finally(() => {
        if (colorJob === job) colorJob = null;
        if (!job.stopped) for (const pane of panes.keys()) colorRows(pane);
      });
    }

    function conversationView(win, task, current) {
      // about:3pane prépare les colonnes AVANT de créer son nouveau DBViewWrapper.
      // Sans état fourni, restoreDefaultColumns() tente de les enregistrer via
      // gViewWrapper.isSynthetic. Conserver une copie locale, jamais dans le dossier.
      const currentColumns = win.threadPane?.columns;
      const source = currentColumns?.length ? currentColumns : columns?.getDefaultColumns?.(null, true);
      let columnState = source?.length ? Object.fromEntries(Array.from(source, (c, index) => [
        c.id, { visible: !c.hidden || c.id === "locationCol", ordinal: c.ordinal ?? index },
      ])) : null;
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
              console.error("Tâches et mails : correspondants", error);
              const state = panes.get(win);
              if (state?.conversation?.taskId === task.id && state.conversation.mode === Store.scope(task.scope)) {
                state.error = `Recherche interrompue : ${error.message || error}`;
                render(win);
              }
              return [];
            })
            .then(found => {
              if (this.listener !== listener) {
                return;
              }
              this.found = found;
              cacheColors(task.id, scopeKey(task), found);
              found.forEach(hdr => listener.onSearchHit(hdr, hdr.folder));
              this.finish();
              if (panes.get(win)?.conversation?.taskId === task.id &&
                  panes.get(win)?.conversation?.mode === Store.scope(task.scope)) {
                win.threadPaneHeader?.updateMessageCount?.(win.gDBView?.numMsgsInView ?? found.length);
                colorRows(win);
              }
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
        getPersistedSetting(name) {
          return name === "columns" ? columnState : undefined;
        },
        setPersistedSetting(name, value) {
          if (name === "columns" && value) columnState = value;
        },
      };
    }

    // Les versions de Thunderbird n'exposent pas toutes les mêmes méthodes du panneau.
    // Ne pas dépendre de folderPane._onSelect pour activer la vue synthétique.
    function folderByURI(uri) {
      if (!uri) return null;
      try { return MailServices.folderLookup.getFolderForURL(uri); } catch { return null; }
    }

    const currentFolder = win => panes.get(win)?.conversation?.folder || win.gFolder ||
      win.gViewWrapper?.displayedFolder || win.folderTree?.selectedRow?.folder ||
      folderByURI(win.folderTree?.selectedRow?.uri);

    // TB 162 : gDBView est un getter et close() reçoit un objet d'options.
    // Les versions antérieures utilisent une variable et un argument booléen.
    function modernView(win) {
      const descriptor = Object.getOwnPropertyDescriptor(win, "gDBView");
      return (!!descriptor?.get && !descriptor.set) ||
        Number.parseInt(Services.appinfo?.version || "0", 10) >= 162;
    }

    function closeWithoutLeaving(win, wrapper = win.gViewWrapper) {
      if (!wrapper?.close) return;
      if (modernView(win)) wrapper.close({ leavingFolder: false });
      else wrapper.close(true);
    }

    function setLegacyDBView(win, view) {
      if (!modernView(win)) win.gDBView = view;
    }

    function showConversations(win, mode) {
      const state = panes.get(win);
      const original = tasks.find(t => t.id === state.filter);
      const task = original && { ...original, scope: mode };
      const folder = currentFolder(win) || folderByURI(task?.folder);
      const wrapper = win.gViewWrapper;
      const direct = typeof wrapper?.openSynthetic === "function";
      const nativeRestore = typeof win.restoreState === "function";
      const canReturn = typeof wrapper?.open === "function" ||
        typeof win.folderPane?._onSelect === "function" ||
        typeof win.folderTree?.dispatchEvent === "function" || nativeRestore;
      if (!task || !folder || (!direct && !nativeRestore) || !canReturn) {
        const version = Services.appinfo?.version || "?";
        state.error = `Vue élargie indisponible (TB ${version} : dossier ${folder ? "OK" : "absent"}, vue ${direct ? "OK" : "absente"}, restauration ${canReturn ? "OK" : "absente"}).`;
        render(win);
        return false;
      }
      const previous = state.conversation;
      const view = conversationView(win, task, folder);
      const restoreWithColumns = nativeRestore && !!view.getPersistedSetting("columns");
      if (!restoreWithColumns && !direct) {
        state.error = "Les colonnes ne sont pas encore disponibles. Sélectionnez un dossier de courrier.";
        render(win);
        return false;
      }
      const { byDate } = Ci.nsMsgViewSortType;
      view.defaultSort = [[byDate, wrapper?.primarySortType === byDate
        ? wrapper.primarySortOrder : Ci.nsMsgViewSortOrder.descending]];
      const title = `${mode === "person" ? "Correspondants" : "Mails"} : ${task.title}`;
      const layout = win.paneLayout;
      const saved = previous?.saved || {
        title: win.document.title,
        folderPaneVisible: !layout?.folderPaneSplitter?.isCollapsed,
        messagePaneVisible: !layout?.messagePaneSplitter?.isCollapsed,
      };
      state.conversation = { taskId: task.id, folder, mode, saved, view, key: scopeKey(task) };
      state.transitioning = true;
      state.error = "";
      try {
        if (!previous) win.threadPane?.saveSelection?.();
        win.messagePane?.clearAll?.();
        state.appliedFilter = null;
        closeWithoutLeaving(win, wrapper);
        win.gFolder = null;
        // Garder le wrapper fermé en place jusqu'à son remplacement par
        // restoreState(). Le mettre à null ici casse la préparation des colonnes.
        if (restoreWithColumns) {
          setLegacyDBView(win, null);
          win.restoreState({ ...saved, syntheticView: view, title });
          if (layout?.folderPaneSplitter) layout.folderPaneSplitter.isDisabled = false;
        } else {
          wrapper.openSynthetic(view);
          setLegacyDBView(win, wrapper.dbView);
        }
        if (!win.gDBView || !win.gViewWrapper?.isSynthetic) {
          throw new Error("Thunderbird n'a pas créé la vue de messages.");
        }
        if (win.threadTree) win.threadTree.currentIndex = 0;
        win.document.title = title;
        win.threadPane?.restoreSortIndicator?.();
        const active = win.gViewWrapper;
        win.threadPane?.updateListRole?.(!active?.showThreaded && !active?.showGroupedBySort);
        win.threadPaneHeader?.onFolderSelected?.();
        return true;
      } catch (error) {
        console.error("Tâches et mails : vue élargie", error);
        state.error = `Impossible d'élargir : ${error.message || error}`;
        state.transitioning = false;
        leaveConversations(win);
        return false;
      } finally {
        state.transitioning = false;
        render(win);
      }
    }

    function leaveConversations(win, then, uri) {
      const state = panes.get(win);
      if (!state?.conversation || state.transitioning) return;
      const { folder, saved } = state.conversation;
      const target = uri || folder?.URI;
      const selected = win.folderTree?.selectedRow;
      const targetFolder = target === folder?.URI ? folder :
        (selected?.uri === target ? selected.folder : null) || folderByURI(target);
      const wrapper = win.gViewWrapper;
      state.transitioning = true;
      state.conversation = null;
      state.appliedFilter = null;
      try {
        if (win.paneLayout?.folderPaneSplitter) win.paneLayout.folderPaneSplitter.isDisabled = false;
        closeWithoutLeaving(win, wrapper);
        setLegacyDBView(win, null);
        win.gFolder = null;
        if (target && selected?.uri !== target && typeof win.displayFolder === "function") {
          win.gViewWrapper = null;
          win.displayFolder(target);
        } else if (typeof win.folderPane?._onSelect === "function") {
          win.gViewWrapper = null;
          win.folderPane._onSelect();
        } else if (typeof win.folderTree?.dispatchEvent === "function" && win.Event) {
          // displayFolder() ignore un dossier déjà sélectionné. Réémettre
          // son événement natif provoque la reconstruction de la vue du dossier.
          win.gViewWrapper = null;
          win.folderTree.dispatchEvent(new win.Event("select"));
        } else if (targetFolder && typeof wrapper?.open === "function") {
          // Alternative sans méthode privée : le wrapper conserve ses écouteurs natifs.
          win.gFolder = targetFolder;
          win.gViewWrapper = wrapper;
          win.threadPane?.restoreColumns?.();
          wrapper.open(targetFolder);
          setLegacyDBView(win, wrapper.dbView);
          win.document.title = targetFolder.prettyName || saved?.title || "";
          win.threadPane?.restoreSortIndicator?.();
          win.threadPaneHeader?.onFolderSelected?.();
        } else if (typeof win.restoreState === "function") {
          win.gViewWrapper = null;
          win.restoreState({ ...saved, folderURI: target });
        } else {
          throw new Error("Retour au dossier non pris en charge.");
        }
        if (!win.gViewWrapper && !win.gFolder?.isServer) throw new Error("Thunderbird n'a pas restauré le dossier.");
      } catch (error) {
        console.error("Tâches et mails : retour au dossier", error);
        state.error = `Retour au dossier impossible : ${error.message || error}`;
      } finally {
        state.transitioning = false;
      }
      if (then) then(win);
      else {
        applyFilter(win);
        render(win);
      }
    }

    function applyFilter(win) {
      const wrapper = win.gViewWrapper;
      const state = panes.get(win);
      const id = state.filter;
      if (!wrapper?.search || state.conversation || state.transitioning) return;
      const task = tasks.find(t => t.id === id);
      const key = id ? JSON.stringify([id, task?.mails.map(m => m.mid)]) : "";
      // Ne pas recréer la recherche native pour une couleur, un état, un titre,
      // ou un rafraîchissement qui ne change pas les mails liés.
      if (state.appliedFilter?.wrapper === wrapper && state.appliedFilter.key === key) return;
      if (!id) {
        if (state.appliedFilter?.wrapper === wrapper) wrapper.search.userTerms = null;
        state.appliedFilter = { wrapper, key };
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
      // Avant l'affectation : la vue peut déclencher un événement de sélection synchrone.
      state.appliedFilter = { wrapper, key };
      try {
        wrapper.search.userTerms = [term];
      } catch (error) {
        state.appliedFilter = null;
        throw error;
      }
    }

    function saveOption(win, task, field, value) {
      // Ne pas laisser un ancien retour du stockage annuler un clic récent.
      // Les deux réglages peuvent être sauvegardés indépendamment.
      const id = task.id;
      const key = id + "/" + field;
      const old = pendingOptions.get(key);
      if (old) old.win.clearTimeout(old.timer);
      const pending = { id, field, value, until: Date.now() + 10000, win };
      pending.timer = win.setTimeout(() => {
        if (pendingOptions.get(key) !== pending) return;
        pendingOptions.delete(key);
        const state = panes.get(win);
        if (state?.filter === id) {
          state.error = "Enregistrement du réglage non confirmé. Réessayez.";
          render(win);
        }
      }, 10000);
      pendingOptions.set(key, pending);
      task[field] = value;
      const active = panes.get(win)?.conversation;
      if (field === "colorMails" && value && active?.taskId === id && active.view.found) {
        cacheColors(id, active.key, active.view.found);
      }
      send({ type: "update", id, [field]: value });
      for (const pane of panes.keys()) {
        render(pane);
        refreshColors(pane);
      }
    }

    function updatePaint(win, id, checked) {
      const task = tasks.find(t => t.id === id);
      if (!task) return;
      const state = panes.get(win);
      if (state?.filter === id) state.error = "";
      saveOption(win, task, "colorMails", checked);
    }

    function setScope(win, id, mode) {
      const state = panes.get(win);
      const task = tasks.find(t => t.id === id);
      if (!state || state.transitioning || !task) return;
      // Sur les autres fiches, mémoriser le choix pour le prochain clic sur ✉.
      // Seul le filtre déjà actif doit remplacer la liste des messages.
      if (state.filter === id && task.mails.length) {
        state.error = "";
        if (!showConversations(win, mode)) {
          render(win);
          return;
        }
      }
      saveOption(win, task, "scope", mode);
    }

    function toggleFilter(win, id) {
      const state = panes.get(win);
      if (!state || state.transitioning || !id) return;
      state.error = "";
      const active = state.filter === id;
      state.filter = active ? "" : id;
      if (active) {
        if (state.conversation) leaveConversations(win);
        else applyFilter(win);
      } else {
        const task = tasks.find(t => t.id === id);
        if (task?.mails.length) {
          // En secours, si la vue ne peut pas s'ouvrir : filtrer le dossier en cours.
          if (!showConversations(win, Store.scope(task.scope))) applyFilter(win);
        } else if (state.conversation) {
          leaveConversations(win);
        } else {
          applyFilter(win);
        }
      }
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

    // Mêmes actions et mêmes libellés accessibles dans le bandeau et les fiches.
    function mailOptions(win, task = null) {
      const doc = win.document;
      const taskId = () => task ? task.id : panes.get(win)?.filter;
      const check = (name, label, full, onChange) => {
        const input = make(doc, "input", { type: "checkbox", className: name,
          onchange: e => { e.stopPropagation(); onChange(e.target.checked); } });
        input.setAttribute("aria-label", full);
        return make(doc, "label", { className: "tm-check", title: full }, input, label);
      };
      const options = make(doc, "div", {
        className: task ? "tm-card-options" : "tm-wide",
        onclick: e => e.stopPropagation(),
      },
        check("tm-person", "Tous les correspondants", "Afficher tous les mails échangés avec les correspondants de la tâche",
          checked => setScope(win, taskId(), checked ? "person" : "linked")),
        check("tm-paint", "Colorer", "Colorer les mails de la tâche dans la liste",
          checked => updatePaint(win, taskId(), checked)));
      options.setAttribute("role", "group");
      options.setAttribute("aria-label", task ? "Mails de " + task.title : "Options du filtre actif");
      return options;
    }

    function syncOptions(group, task, state) {
      const active = task && state.filter === task.id && (task.mails.length || state.conversation);
      const scope = active ? state.conversation?.mode || "linked" : Store.scope(task?.scope);
      group.querySelector(".tm-person").checked = scope === "person";
      group.querySelector(".tm-paint").checked = task?.colorMails === true;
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
        ? `${state.conversation?.mode === "person" ? "Correspondants" : "Mails"} de « ${filtered.title} » — tout afficher ✕` : "";
      const wide = doc.querySelector("#tm-panel .tm-wide");
      wide.hidden = !filtered?.mails.length && !state.conversation;
      syncOptions(wide, filtered, state);
      const error = wide.querySelector(".tm-scope-error");
      error.textContent = state.error || "";
      error.hidden = !state.error;
      if (filtered) wide.style.setProperty("--tm-task-color", Store.color(filtered.color));

      const warning = doc.querySelector("#tm-panel .tm-warning");
      warning.hidden = !settings.backupError;
      warning.title = settings.backupError || "";
      const notice = doc.querySelector("#tm-panel .tm-notice");
      notice.hidden = !settings.notice;
      notice.textContent = settings.notice ? `${settings.notice} ✕` : "";

      const visible = Store.sort(
        Store.filter(tasks, settings, { view, state: stateFilter, folder, mids, text: search, today: today() }), settings);
      const focused = doc.activeElement;
      const focusedTask = focused?.closest?.(".tm-card-options")?.closest(".tm-task")?.dataset.taskId;
      const scroll = list.scrollTop;
      let refocus;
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
        const badge = make(doc, "span", { className: "tm-badge", textContent: String(t.priority) });
        badge.style.backgroundColor = Store.prioColor(t.priority, settings);
        const sub = view !== "all" && folder && t.folder.startsWith(`${folder}/`);
        const due = t.due && !closed ? (t.due < today() ? " late" : t.due <= soon ? " soon" : "") : "";
        const options = mailOptions(win, t);
        syncOptions(options, t, state);
        if (focusedTask === t.id) {
          refocus = [...options.querySelectorAll("input")].find(input => input.className === focused.className);
        }
        const row = make(doc, "div", { className: "tm-row tm-line", draggable: true,
          title: [t.title, `Priorité ${t.priority}`, t.due && `Échéance ${fr(t.due)}`, Store.folderName(t.folder)]
            .concat(!t.mails.length ? "Cliquer : ouvrir la fiche" : state.filter === t.id ? "Cliquer : tout réafficher"
              : Store.scope(t.scope) === "person" ? "Cliquer : afficher les mails de ses correspondants"
                : "Cliquer : n'afficher que ses mails")
            .filter(Boolean).join("\n"),
          // Sans mail lié, il n'y a rien à filtrer : le clic ouvre la fiche.
          onclick: () => (t.mails.length || state.filter === t.id ? toggleFilter(win, t.id) : update({ open: !t.open })) },
          make(doc, "button", { className: `tm-btn tm-open${t.open ? " on" : ""}`,
            textContent: t.mails.length ? `✉${t.mails.length}` : "–",
            title: t.open ? "Refermer la fiche de la tâche" : "Ouvrir la fiche de la tâche",
            onclick: e => {
              e.stopPropagation();
              update({ open: !t.open });
            } }),
          badge,
          make(doc, "span", { className: "tm-state",
            textContent: settings.states.find(x => x.id === t.state)?.name || "" }),
          make(doc, "span", { className: "tm-title", textContent: `${sub ? "└ " : ""}${t.title}` }),
          // Date courte pour laisser la place au titre ; l'année complète est dans l'info-bulle.
          make(doc, "span", { className: `tm-date${due}`, textContent: t.due ? fr(t.due).slice(0, 5) : "" }));
        row.addEventListener("dragstart", e => {
          e.dataTransfer.setData(TASK_TYPE, t.id);
          e.dataTransfer.effectAllowed = "move";
        });
        const box = make(doc, "div", { className: `tm-task${closed ? " done" : ""}${t.open ? " open" : ""}` }, row);
        box.dataset.taskId = t.id;
        box.style.setProperty("--tm-task-color", Store.color(t.color));
        box.classList.toggle("tm-active", state.filter === t.id);
        if (t.open) {
          const field = (label, control) =>
            make(doc, "div", { className: "tm-row tm-field" }, make(doc, "span", { textContent: label }), control);
          box.append(
            field("Mails", options),
            field("Couleur", make(doc, "div", { className: "tm-palette" },
              ...[
                ["#64748b", "Gris ardoise"], ["#94a3b8", "Gris clair"], ["#475569", "Gris foncé"],
                ["#3b82f6", "Bleu"], ["#1d4ed8", "Bleu royal"], ["#0ea5e9", "Bleu ciel"],
                ["#93c5fd", "Bleu pastel"], ["#14b8a6", "Turquoise"], ["#0f766e", "Sarcelle"],
                ["#22c55e", "Vert"], ["#15803d", "Vert forêt"], ["#84cc16", "Vert citron"],
                ["#86efac", "Vert pastel"], ["#eab308", "Jaune"], ["#fde68a", "Jaune pastel"],
                ["#d97706", "Ambre"], ["#f97316", "Orange"], ["#ef4444", "Rouge"],
                ["#b91c1c", "Rouge foncé"], ["#fb7185", "Corail"], ["#ec4899", "Rose"],
                ["#f9a8d4", "Rose pastel"], ["#a855f7", "Violet"], ["#7c3aed", "Indigo"],
              ].map(([color, name]) => {
                const b = make(doc, "button", { className: "tm-swatch", title: name,
                  textContent: Store.color(t.color) === color ? "✓" : "", onclick: () => update({ color }) });
                b.style.backgroundColor = color;
                const rgb = color.slice(1).match(/../g).map(x => parseInt(x, 16));
                const light = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] > 170;
                b.style.color = light ? "#17202a" : "#ffffff";
                b.setAttribute("aria-label", `Couleur ${name}`);
                b.setAttribute("aria-pressed", String(Store.color(t.color) === color));
                return b;
              }))),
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
            field("Dossier", make(doc, "div", { className: "tm-row" },
              make(doc, "span", { className: "tm-folder", textContent: folderLabel(t.folder), title: t.folder }),
              make(doc, "button", { className: "tm-btn", textContent: "ranger ici",
                title: "Rattacher la tâche au dossier affiché", hidden: !folder || folder === t.folder,
                onclick: () => update({ folder }) }))));
          // Mails liés, regroupés par dossier actuel.
          const groups = Map.groupBy(t.mails, m => places.get(m.mid)?.uri);
          for (const [uri, mails] of groups) {
            box.append(make(doc, "div", { className: "tm-place", title: uri || "",
              textContent: uri === undefined ? "Mails liés"
                : uri ? `📁 ${folderLabel(uri)} (${mails.length})` : `Introuvables (${mails.length})` }));
            for (const m of mails) {
              box.append(make(doc, "div", { className: `tm-mail${t.colorMails === true ? " tm-mail-painted" : ""}`, title: `${m.author}\n${m.subject}`,
                onclick: () => send({ type: "open", mid: m.mid }) },
                make(doc, "span", { textContent: m.subject }),
                make(doc, "button", { className: "tm-btn", textContent: "✕", title: "Délier ce mail",
                  onclick: e => {
                    e.stopPropagation();
                    send({ type: "unlink", id: t.id, mid: m.mid });
                  } })));
            }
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
      if (focusedTask) {
        list.scrollTop = scroll;
        refocus?.focus({ preventScroll: true });
      }
    }

    function removePanel(doc) {
      for (const id of ["tm-pane", "tm-panel", "tm-split", "tm-style"]) {
        doc.getElementById(id)?.remove();
      }
    }

    function inject(win) {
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
      const state = { filter: "", conversation: null, transitioning: false, appliedFilter: null, error: "", pressed: 0, pending: false, listeners };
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
      const input = make(doc, "input", { type: "text", placeholder: "Nouvelle tâche…", className: "tm-new",
        title: "Tapez un titre, puis Entrée ou +" });
      const create = () => {
        if (input.value.trim()) {
          add({ title: input.value.trim() });
          input.value = "";
        }
        input.focus();
      };
      input.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          create();
        }
      });
      const head = make(doc, "div", { className: "tm-head" },
        make(doc, "div", { className: "tm-create" }, input,
          make(doc, "button", { className: "tm-plus", textContent: "+", title: "Créer la tâche", onclick: create })),
        make(doc, "button", { className: "tm-btn tm-collapse", textContent: "⊟", title: "Tout replier",
          onclick: () => send({ type: "collapse" }) }),
        make(doc, "button", { className: "tm-btn tm-report", textContent: "📄", title: "Rapport des tâches",
          onclick: () => send({ type: "report" }) }),
        make(doc, "button", { className: "tm-btn", textContent: "⚙", title: "Réglages",
          onclick: () => send({ type: "settings" }) }));
      const views = make(doc, "div", { className: "tm-head tm-views" });
      const banner = make(doc, "button", { className: "tm-banner", hidden: true,
        onclick: () => {
          toggleFilter(win, state.filter);
        } });
      const wide = mailOptions(win);
      wide.hidden = true;
      wide.append(make(doc, "div", { className: "tm-scope-error", hidden: true }));
      const title = make(doc, "div", { className: "tm-heading", textContent: "Tâches et mails" });
      const list = make(doc, "div", { className: "tm-list" });
      // Déposer dans le vide ou sur la barre du haut crée une nouvelle tâche.
      dropZone(head, mails => add({ mails }));
      dropZone(list, mails => add({ mails }));
      const filterText = make(doc, "input", { type: "search", placeholder: "🔍 Rechercher une tâche…",
        className: "tm-search", value: search,
        oninput: e => {
          search = e.target.value;
          [...panes.keys()].forEach(render);
        } });
      const warning = make(doc, "button", { className: "tm-btn tm-warning", hidden: true,
        textContent: "⚠ Sauvegarde automatique en échec", onclick: () => send({ type: "settings" }) });
      const notice = make(doc, "button", { className: "tm-btn tm-notice", hidden: true, title: "Fermer ce message",
        onclick: () => send({ type: "dismiss" }) });
      pane.append(title, head, warning, notice, views, filterText, banner, wide, list);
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
      // Une sélection de dossier quitte la vue élargie sans changer d'onglet.
      // Le clic sur le dossier déjà sélectionné est aussi pris en charge.
      const returnToSelected = uri => {
        if (uri && state.conversation && !state.transitioning) {
          // Choisir un dossier, c'est vouloir le voir en entier : le filtre s'arrête.
          state.filter = "";
          leaveConversations(win, null, uri);
        }
      };
      win.folderTree?.addEventListener("select", () => {
        const uri = win.folderTree.selectedRow?.uri;
        if (uri !== state.conversation?.folder?.URI) returnToSelected(uri);
      }, { signal });
      win.folderTree?.addEventListener("click", e => {
        if (e.button === 0 && !e.target.closest(".twisty")) returnToSelected(e.target.closest("li")?.uri);
      }, { signal });
      const tree = win.threadTree || doc.getElementById("threadTree");
      const recolor = () => {
        if (state.colorScheduled || !win.requestAnimationFrame) return;
        state.colorScheduled = true;
        win.requestAnimationFrame(() => {
          state.colorScheduled = false;
          if (panes.has(win)) colorRows(win);
        });
      };
      tree?.addEventListener("scroll", recolor, { signal, capture: true });
      if (tree && win.MutationObserver) {
        const observer = new win.MutationObserver(recolor);
        observer.observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-index", "index", "aria-rowindex"] });
        signal.addEventListener("abort", () => observer.disconnect(), { once: true });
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
              inject(win);
              refreshColors(win);
              if (settings) refreshPlaces(win);
            } catch (error) {
              console.error("Tâches et mails : panneau", error);
            }
          }
        }
      }
    }

    this.cleanup = () => {
      timer?.cancel();
      if (colorJob) colorJob.stopped = true;
      colorCache.clear();
      if (placesJob) placesJob.stopped = true;
      places.clear();
      for (const pending of pendingOptions.values()) pending.win.clearTimeout(pending.timer);
      pendingOptions.clear();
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
          const tree = win.threadTree || win.document.getElementById("threadTree");
          for (const row of tree?.querySelectorAll?.("[data-tm-colored]") || []) {
            row.removeAttribute("data-tm-colored");
            row.style.removeProperty("--tm-mail-color");
          }
          state.filter = "";
          if (state.conversation) leaveConversations(win);
          else applyFilter(win);
          removePanel(win.document);
        } catch (error) {
          console.error("Tâches et mails : nettoyage", error);
        }
      }
      panes.clear();
    };

    return {
      taskPane: {
        async show(newTasks, newSettings) {
          // Copie dans ce contexte pour ne pas dépendre de celui de l'arrière-plan.
          tasks = JSON.parse(JSON.stringify(newTasks));
          for (const [key, pending] of pendingOptions) {
            const task = tasks.find(t => t.id === pending.id);
            if (!task || task[pending.field] === pending.value || Date.now() > pending.until) {
              pending.win.clearTimeout(pending.timer);
              pendingOptions.delete(key);
            } else task[pending.field] = pending.value;
          }
          for (const id of colorCache.keys()) if (!tasks.some(t => t.id === id && t.colorMails)) colorCache.delete(id);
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
          for (const [win, state] of [...panes]) {
            if (state.conversation && !tasks.some(t => t.id === state.filter)) {
              state.filter = "";
              leaveConversations(win);
              continue;
            }
            if (state.filter) {
              // Tâche supprimée : sans cela, la liste des mails resterait vide.
              if (!tasks.some(t => t.id === state.filter)) {
                state.filter = "";
                state.error = "";
              }
              applyFilter(win);
              // Mail lié ou délié pendant que la tâche est affichée.
              const task = tasks.find(t => t.id === state.filter);
              if (state.conversation?.mode === "linked" && state.conversation.key !== scopeKey(task)) {
                state.conversation.key = scopeKey(task);
                refreshLinked(win).catch(console.error);
              }
            }
            render(win);
            refreshColors(win);
            refreshPlaces(win);
          }
        },
        async locateMails(mids, archivesFirst) {
          const win = [...panes.keys()][0];
          if (!win) {
            throw new ExtensionUtils.ExtensionError("Aucune fenêtre de courrier ouverte");
          }
          const { Trash, Junk, Drafts, Templates, Queue } = Ci.nsMsgFolderFlags;
          const found = await locate(win, mids, null, { stopped: false }, archivesFirst);
          return [...found].map(([mid, hdr]) => ({
            mid,
            id: extension.messageManager.convert(hdr).id,
            uri: hdr.folder.URI,
            place: isArchive(hdr.folder) ? "archive"
              : hdr.folder.isSpecialFolder(Trash | Junk | Drafts | Templates | Queue, true) ? "aside" : "",
          }));
        },
        // Demande au serveur l'état réel d'un dossier.
        async refreshFolder(uri) {
          try {
            folderByURI(uri)?.updateFolder(null);
          } catch (error) {
            console.error("Tâches et mails : actualisation du dossier", error);
          }
        },
        // Nom du dossier, archivage activé ou non pour son compte, et dernière erreur d'archivage.
        async folderInfo(uri) {
          const folder = folderByURI(uri);
          const identities = folder ? [...MailServices.accounts.getIdentitiesForServer(folder.server)] : [];
          let error = "";
          try {
            // Thunderbird n'écrit l'échec d'un archivage que dans sa console.
            const event = Cc["@mozilla.org/consoleAPI-storage;1"].getService(Ci.nsIConsoleAPIStorage).getEvents()
              .findLast(e => /^Archive (filter )?failed/.test(e.arguments[0]) && Date.now() - e.timeStamp < 120000);
            const code = Number(/\d+$/.exec(event?.arguments[0] || "")?.[0]);
            error = code ? `erreur 0x${code.toString(16)}` : "";
          } catch (exception) {
            console.error("Tâches et mails : console", exception);
          }
          return { name: folderLabel(uri), error, archives: !identities.length || identities.some(i => i.archiveEnabled) };
        },
        // Où remettre un mail archivé : son dossier d'origine s'il existe encore, sinon la boîte de réception.
        async returnFolder(current, origin) {
          const { Inbox, Trash, Virtual } = Ci.nsMsgFolderFlags;
          let folder = folderByURI(origin);
          if (!folder?.parent || folder.getFlag(Virtual) || folder.isSpecialFolder(Trash, true)) {
            const servers = [folderByURI(current)?.server, MailServices.accounts.defaultAccount?.incomingServer];
            folder = servers.map(server => server?.rootFolder.getFolderWithFlags(Inbox)).find(Boolean);
          }
          return folder ? extension.folderManager.convert(folder).id : "";
        },
        async expectMoves(mids) {
          for (const mid of expected.keys()) {
            expected.set(mid, Date.now() + 10000); // la notification peut suivre de peu la fin du déplacement
          }
          for (const mid of mids) {
            expected.set(mid, Date.now() + 600000);
          }
        },
        async chooseFolder(title) {
          const win = Services.wm.getMostRecentWindow("mail:3pane");
          const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
          picker.init(win.browsingContext, title, Ci.nsIFilePicker.modeGetFolder);
          const result = await new Promise(resolve => picker.open(resolve));
          return result === Ci.nsIFilePicker.returnOK ? picker.file.path : null;
        },
        async writeBackup(folder, file, text, keep) {
          const match = /^taches-mails-\d{4}-\d\d-\d\d-([a-z0-9]{4})(-avant-restauration-\d{6})?\.json$/.exec(file);
          const { ExtensionError } = ExtensionUtils;
          if (!match) {
            throw new ExtensionError("Nom de sauvegarde invalide");
          }
          // Le dossier n'est jamais créé : un disque débranché doit se voir, pas être remplacé.
          if (!(await IOUtils.exists(folder))) {
            throw new ExtensionError(`Dossier introuvable : ${folder}`);
          }
          const path = PathUtils.join(folder, file);
          try {
            // Écrit à côté puis renomme : une coupure ne laisse pas de fichier à moitié écrit.
            await IOUtils.writeUTF8(path, text, { tmpPath: `${path}.tmp`, flush: true });
          } catch (error) {
            console.error("Tâches et mails : sauvegarde", error);
            throw new ExtensionError(`Écriture impossible dans ${folder}`);
          }
          // Ne supprime que les plus anciens fichiers de cette installation.
          try {
            const own = new RegExp(`^taches-mails-\\d{4}-\\d\\d-\\d\\d-${match[1]}(-avant-restauration-\\d{6})?\\.json$`);
            const files = (await IOUtils.getChildren(folder)).filter(p => own.test(PathUtils.filename(p))).sort();
            for (const old of files.slice(0, Math.max(0, files.length - Math.max(3, keep)))) {
              await IOUtils.remove(old);
            }
          } catch (error) {
            console.error("Tâches et mails : anciennes sauvegardes", error);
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
