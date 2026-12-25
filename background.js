"use strict";
let queue = Promise.resolve();
const today = () => new Date().toLocaleDateString("sv-SE");

async function load() {
  const data = await browser.storage.local.get({ tasks: [], settings: {} });
  const settings = Store.settings(data.settings);
  return { settings, tasks: Store.migrate(data.tasks, settings) };
}

async function push() {
  const { tasks, settings } = await load();
  await browser.taskPane.show(tasks, settings);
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
  for (const link of task.mails) {
    const mail = { subject: link.subject, author: link.author, date: "", text: "", missing: true };
    try {
      const found = (await browser.messages.query({ headerMessageId: link.mid })).messages[0];
      if (found) {
        mail.date = new Date(found.date).toLocaleString("fr-FR");
        mail.text = await mailText(found.id);
        const raw = await browser.messages.getRaw(found.id, { data_format: "File" });
        const name = `${attachments.length + 1} ${link.subject}`.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").slice(0, 80);
        attachments.push({ file: new File([raw], `${name}.eml`, { type: "message/rfc822" }) });
        mail.missing = false;
      }
    } catch (error) {
      console.error("Mail non joint", link.mid, error);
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
  } else if (action.type === "transfer") {
    await transfer(action.id);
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

browser.taskPane.onAction.addListener(action => {
  queue = queue.then(() => handle(action)).catch(console.error);
});
browser.storage.onChanged.addListener(() => push().catch(console.error));
push().catch(console.error);
