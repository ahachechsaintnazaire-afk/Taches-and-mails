"use strict";
let queue = Promise.resolve();

async function load() {
  return (await browser.storage.local.get({ tasks: [] })).tasks;
}

async function openMail(mid) {
  const page = await browser.messages.query({ headerMessageId: mid });
  if (page.messages.length) {
    await browser.messageDisplay.open({ messageId: page.messages[0].id, location: "tab" });
    return true;
  }
  return false;
}

async function handle(action) {
  if (action.type === "open") {
    if (!(await openMail(action.mid))) {
      console.warn("Mail introuvable (supprimé ?)", action.mid);
    }
    return;
  }
  const tasks = Store.apply(await load(), action);
  await browser.storage.local.set({ tasks });
}

browser.taskPane.onAction.addListener(action => {
  queue = queue.then(() => handle(action)).catch(console.error);
});

browser.storage.onChanged.addListener(changes => {
  if (changes.tasks) {
    browser.taskPane.show(changes.tasks.newValue || []).catch(console.error);
  }
});

load().then(tasks => browser.taskPane.show(tasks)).catch(console.error);
