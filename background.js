"use strict";
let queue = Promise.resolve();
let pushQueue = Promise.resolve();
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
    await browser.taskPane.show(tasks, { ...settings, backupError: backup.folder ? backup.error || "" : "" });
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
    await browser.storage.local.set({ tasks: Store.apply(tasks, action, settings) });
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
  queue = queue.then(() => handle(action)).catch(console.error);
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
