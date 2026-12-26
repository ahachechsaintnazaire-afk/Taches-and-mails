"use strict";
let queue = Promise.resolve();
let pushQueue = Promise.resolve();
let notice = ""; // message affiché dans le panneau, jusqu'au clic
const today = () => new Date().toLocaleDateString("sv-SE");

async function load() {
  const data = await browser.storage.local.get({ tasks: [], settings: {} });
  const settings = Store.settings(data.settings);
  return { settings, tasks: Store.migrate(data.tasks, settings) };
}

function push() {
  // Les notifications de stockage ne doivent pas arriver dans le désordre.
  pushQueue = pushQueue.catch(console.error).then(async () => {
    const { tasks, settings } = await load();
    const { backup } = await browser.storage.local.get({ backup: {} });
    await browser.taskPane.show(tasks, { ...settings, backupError: backup.folder ? backup.error || "" : "", notice });
  });
  return pushQueue;
}

// Sauvegarde automatique : un fichier par jour, réécrit après chaque modification.
let backups = Promise.resolve();
let backupTimer = 0;

const backupConfig = async () =>
  ({ ...Store.BACKUP, ...(await browser.storage.local.get({ backup: {} })).backup });

// « before » : copie séparée, faite avant une restauration qui remplace tout.
async function backup({ force = false, before = false } = {}) {
  const config = await backupConfig();
  if (!config.folder) {
    return config;
  }
  const { tasks, settings } = await browser.storage.local.get({ tasks: [], settings: {} });
  // Une liste vide ne doit jamais écraser une bonne sauvegarde.
  if (!tasks.length) {
    return config;
  }
  const text = Store.backupText(tasks, settings);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
  if (hash === config.hash && !config.error && !force) {
    return config;
  }
  // L'heure évite qu'une seconde restauration le même jour écrase la première copie.
  const time = new Date().toLocaleTimeString("sv-SE").replaceAll(":", "");
  const file = `taches-mails-${today()}-${config.id}${before ? `-avant-restauration-${time}` : ""}.json`;
  try {
    await browser.taskPane.writeBackup(config.folder, file, text, config.keep);
    Object.assign(config, { last: new Date().toISOString(), file, hash, error: "" });
  } catch (error) {
    console.error("Sauvegarde automatique", error);
    config.error = error.message || String(error);
  }
  await browser.storage.local.set({ backup: config });
  return config;
}

// Une seule opération à la fois sur la configuration et les fichiers.
function backupTask(run) {
  const result = backups.then(run);
  backups = result.catch(console.error);
  return result;
}

function scheduleBackup(delay = 30000) {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => backupTask(backup), delay);
}

// Demandes de la page de réglages. Elle passe par ici : le code privilégié ne doit servir qu'un contexte.
browser.runtime.onMessage.addListener(message => {
  if (message?.type !== "backup") {
    return undefined;
  }
  return backupTask(async () => {
    const config = await backupConfig();
    if (message.op === "choose") {
      const folder = await browser.taskPane.chooseFolder("Dossier des sauvegardes de « Tâches et mails »");
      if (!folder) {
        return config;
      }
      // L'identifiant évite que deux ordinateurs écrasent leurs fichiers dans un même dossier.
      const id = config.id || Math.random().toString(36).slice(2, 6).padEnd(4, "0");
      await browser.storage.local.set({ backup: { ...config, id, folder, last: "", file: "", hash: "", error: "" } });
      return backup({ force: true });
    }
    if (message.op === "keep") {
      config.keep = Math.min(Math.max(Math.trunc(Number(message.keep)) || 30, 3), 365);
      await browser.storage.local.set({ backup: config });
      return config;
    }
    if (message.op === "off") {
      const off = { ...config, folder: "", last: "", file: "", hash: "", error: "" };
      await browser.storage.local.set({ backup: off });
      return off;
    }
    return message.op === "status" ? config : backup({ force: true, before: message.op === "before" });
  });
});

// Texte lisible d'un mail : la version texte si elle existe, sinon le HTML nettoyé.
async function mailText(id) {
  const parts = await browser.messages.listInlineTextParts(id);
  const plain = parts.filter(p => p.contentType === "text/plain");
  if (plain.length) {
    return plain.map(p => p.content).join("\n").trim();
  }
  return parts.map(p => {
    const doc = new DOMParser().parseFromString(
      p.content.replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, "$&\n"), "text/html");
    doc.querySelectorAll("style, script").forEach(e => e.remove());
    return doc.body.textContent;
  }).join("\n").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

// Ouvre un brouillon avec l'événement et les mails liés ; rien n'est envoyé automatiquement.
async function transfer(id) {
  const { tasks, settings } = await load();
  const task = tasks.find(t => t.id === id);
  if (!task) {
    return;
  }
  const mails = [];
  const attachments = [];
  // Un mail dont le texte ou l'original est illisible n'empêche pas de transférer le reste.
  const attempt = async (what, mid, run) => {
    try {
      return await run();
    } catch (error) {
      console.error(what, mid, error);
      return null;
    }
  };
  for (const link of task.mails) {
    const mail = { subject: link.subject, author: link.author, date: "", text: "", missing: true, attached: false };
    const found = await attempt("Mail introuvable", link.mid, async () =>
      (await browser.messages.query({ headerMessageId: link.mid })).messages[0]);
    if (found) {
      mail.missing = false;
      mail.date = new Date(found.date).toLocaleString("fr-FR");
      mail.text = await attempt("Texte illisible", link.mid, () => mailText(found.id)) || "";
      const raw = await attempt("Mail non joint", link.mid, () =>
        browser.messages.getRaw(found.id, { data_format: "File" }));
      if (raw) {
        const name = `${attachments.length + 1} ${link.subject}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").slice(0, 80);
        attachments.push({ file: new File([raw], `${name}.eml`, { type: "message/rfc822" }) });
        mail.attached = true;
      }
    }
    mails.push(mail);
  }
  const { subject, body, ics } = Store.transfer(task, settings, mails, today());
  attachments.unshift({ file: new File([ics], "tache.ics", { type: "text/calendar" }) });
  await browser.compose.beginNew({ subject, body, attachments, isPlainText: false });
}

async function handle(action) {
  if (action.type === "open") {
    const page = await browser.messages.query({ headerMessageId: action.mid });
    if (page.messages.length) {
      await browser.messageDisplay.open({ messageId: page.messages[0].id, location: "tab" });
    } else {
      console.warn("Mail introuvable (supprimé ?)", action.mid);
    }
  } else if (action.type === "settings") {
    await browser.runtime.openOptionsPage();
  } else if (action.type === "report") {
    const { tasks, settings } = await load();
    const { subject, body } = Store.report(tasks, settings, today());
    // Ouvre un brouillon : rien n'est envoyé automatiquement.
    const addresses = text => text.split(/[,;]/).map(a => a.trim()).filter(Boolean);
    await browser.compose.beginNew({ to: addresses(settings.report.to), cc: addresses(settings.report.cc),
      subject, body, isPlainText: false });
  } else {
    const { tasks, settings } = await load();
    const after = Store.apply(tasks, action, settings);
    const refused = Store.refused(tasks, action, settings);
    if (refused.length) {
      say(refused.map(({ mail, task }) => `« ${mail.subject} » est déjà lié à la tâche « ${task.title} ».`).join("\n"));
    }
    await browser.storage.local.set({ tasks: after });
    // La tâche vient d'être terminée ou réactivée : ses mails suivent.
    const closed = list => list.some(t => t.id === action.id && Store.isClosed(t, settings));
    if (action.type === "update" && closed(tasks) !== closed(after)) {
      moves = moves.then(() => moveMails(action.id)).catch(console.error);
    }
  }
}

function say(text) {
  notice = text;
  push().catch(console.error);
}

const enqueue = action => (queue = queue.then(() => handle(action)).catch(console.error));

// Déplacements de mails : un à la fois, sans bloquer le panneau.
let moves = Promise.resolve();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const limit = (promise, ms) => Promise.race([promise,
  wait(ms).then(() => { throw new Error("Thunderbird n'a pas répondu à temps"); })]);

// En IMAP, un mail tout juste déplacé met quelques secondes à réapparaître.
// « archivesFirst » : si un mail existe en double, prendre d'abord l'exemplaire archivé.
async function findMails(mids, archivesFirst = false) {
  let found = [];
  for (let i = 0; i < 5; i++) {
    found = await browser.taskPane.locateMails(mids, archivesFirst);
    if (found.length === mids.length) {
      break;
    }
    await wait(3000);
  }
  return found;
}

// Met les mails d'une tâche en accord avec son état actuel : archivés si elle est terminée,
// remis dans leur dossier d'origine sinon.
async function moveMails(id) {
  await queue;
  const { tasks, settings } = await load();
  const task = tasks.find(t => t.id === id);
  if (!task) {
    return;
  }
  const closed = Store.isClosed(task, settings);
  const mails = !closed ? task.mails.filter(m => m.from || settings.archive)
    : settings.archive ? Store.archivable(tasks, task, settings) : [];
  if (!mails.length) {
    return;
  }
  const origins = new Map(mails.map(m => [m.mid, m.from || ""]));
  const mids = [...origins.keys()];
  const problems = [];
  const found = await findMails(mids, !closed);
  await browser.taskPane.expectMoves(mids);
  try {
    if (closed) {
      const todo = found.filter(f => !f.place);
      // Noté avant le déplacement : si Thunderbird est coupé au milieu, l'origine n'est pas perdue.
      await enqueue({ type: "origin", items: found.filter(f => !f.place || (f.place === "archive" && !origins.get(f.mid)))
        .map(f => ({ mid: f.mid, from: f.uri })) });
      if (todo.length) {
        await limit(browser.messages.archive(todo.map(f => f.id)), 180000);
        const before = new Map(todo.map(f => [f.mid, f.uri]));
        const left = (await findMails([...before.keys()])).filter(f => f.uri === before.get(f.mid)).length;
        if (left) {
          problems.push(`${left} mail(s) non archivé(s). Vérifiez les archives dans les paramètres du compte, `
            + "« Copies et dossiers ».");
        }
      }
    } else {
      const done = [];
      const groups = new Map();
      for (const f of found) {
        const origin = origins.get(f.mid);
        // Seuls les mails encore dans les archives reviennent : ceux rangés ailleurs depuis y restent.
        if (f.place !== "archive" || f.uri === origin) {
          done.push(f.mid);
          continue;
        }
        const target = await browser.taskPane.returnFolder(f.uri, origin);
        groups.set(target, [...(groups.get(target) || []), f]);
      }
      for (const [target, list] of groups) {
        try {
          if (!target) {
            throw new Error("aucune boîte de réception");
          }
          await limit(browser.messages.move(list.map(f => f.id), target), 180000);
          done.push(...list.map(f => f.mid));
        } catch (error) {
          problems.push(`${list.length} mail(s) resté(s) dans les archives (${error.message}).`);
        }
      }
      await enqueue({ type: "origin", items: done.map(mid => ({ mid, from: "" })) });
    }
    const missing = mids.length - found.length;
    if (missing) {
      problems.push(`${missing} mail(s) introuvable(s).`);
    }
  } catch (error) {
    problems.push(`${closed ? "Archivage" : "Retour des mails"} interrompu : ${error.message}.`);
  } finally {
    await browser.taskPane.expectMoves([]);
  }
  if (problems.length) {
    say(`Tâche « ${task.title} » : ${problems.join(" ")}`);
  }
}

const transfers = new Set();
browser.taskPane.onAction.addListener(action => {
  if (action.type === "transfer") {
    // Après les modifications en cours, mais sans bloquer le panneau si un gros mail est long à lire.
    if (!transfers.has(action.id)) {
      transfers.add(action.id);
      queue.then(() => transfer(action.id)).catch(console.error).finally(() => transfers.delete(action.id));
    }
    return;
  }
  if (action.type === "dismiss") {
    say("");
    return;
  }
  enqueue(action);
});
browser.storage.onChanged.addListener(changes => {
  push().catch(console.error);
  if (changes.tasks || changes.settings) {
    scheduleBackup();
  }
});
push().catch(console.error);
// Au démarrage : rattrape une modification faite juste avant la fermeture.
scheduleBackup(10000);
// Après un échec (disque débranché, réseau absent), nouvel essai régulier.
setInterval(async () => {
  if ((await backupConfig()).error) {
    scheduleBackup(0);
  }
}, 600000);
