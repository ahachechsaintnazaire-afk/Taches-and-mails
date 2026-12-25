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
    await browser.taskPane.show(tasks, settings);
  });
  return pushQueue;
}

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
browser.storage.onChanged.addListener(() => push().catch(console.error));
push().catch(console.error);
