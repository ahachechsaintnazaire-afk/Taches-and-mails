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
if (typeof module !== "undefined") {
  module.exports = Store;
}
