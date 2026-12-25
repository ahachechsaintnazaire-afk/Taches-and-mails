"use strict";
const status = text => { document.getElementById("status").textContent = text; };

document.getElementById("export").addEventListener("click", async () => {
  const { tasks } = await browser.storage.local.get({ tasks: [] });
  const url = URL.createObjectURL(new Blob([JSON.stringify(tasks, null, 2)], { type: "application/json" }));
  await browser.downloads.download({ url, saveAs: true,
    filename: `taches-mails-${new Date().toLocaleDateString("sv-SE")}.json` });
  status(`${tasks.length} tâche(s) exportée(s).`);
});

document.getElementById("import").addEventListener("change", async e => {
  try {
    const tasks = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(tasks) || !tasks.every(t => t.id && Array.isArray(t.mails))) {
      throw new Error("format non reconnu");
    }
    await browser.storage.local.set({ tasks });
    status(`${tasks.length} tâche(s) restaurée(s).`);
  } catch (error) {
    status(`Import impossible : ${error.message}`);
  }
});
