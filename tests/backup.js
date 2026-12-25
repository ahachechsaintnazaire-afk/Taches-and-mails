// Sauvegarde automatique : le vrai background.js avec un stockage et un disque simulés.
const vm = require("vm"), fs = require("fs"), assert = require("assert");
const Store = require("../store.js");
let data = { tasks: [], settings: {} }, ask, disk = {}, fail = "", shown, timers = [];
const browser = {
  storage: {
    local: { get: async d => ({ ...d, ...structuredClone(data) }), set: async v => { Object.assign(data, structuredClone(v)); } },
    onChanged: { addListener() {} } },
  taskPane: { show: async (_, s) => (shown = s), onAction: { addListener() {} }, chooseFolder: async () => "/sauvegardes",
    writeBackup: async (folder, file, text) => { if (fail) throw new Error(fail); disk[file] = text; } },
  runtime: { onMessage: { addListener: f => (ask = op => f({ type: "backup", op })) } },
};
vm.runInNewContext(fs.readFileSync(__dirname + "/../background.js", "utf8"), { browser, Store, console: { error() {} },
  crypto, TextEncoder, structuredClone, setTimeout: f => timers.push(f), clearTimeout() {}, setInterval() {} });
const auto = async () => { timers.pop()(); await ask("status"); };
(async () => {
  assert.equal((await ask("now")).folder, "");
  await ask("choose");
  assert.deepEqual(disk, {}, "pas de fichier pour une liste vide");
  data.tasks = [{ id: "a", title: "T", open: true, mails: [] }];
  const saved = await ask("now"), [name] = Object.keys(disk);
  assert.match(name, /^taches-mails-\d{4}-\d\d-\d\d-[a-z0-9]{4}\.json$/);
  assert.equal(saved.file, name);
  assert.equal(JSON.parse(disk[name]).tasks[0].title, "T");
  assert.equal(JSON.parse(disk[name]).tasks[0].open, false);
  // Rien n'a changé, sinon une fiche repliée : pas de nouvelle écriture.
  disk = {}; data.tasks[0].open = false; timers.push(timers[0]); await auto(); assert.deepEqual(disk, {});
  data.tasks[0].title = "U"; fail = "Dossier introuvable";
  assert.equal((await ask("now")).error, "Dossier introuvable");
  fail = ""; timers.push(timers[0]); await auto();
  assert.equal(data.backup.error, ""); assert.equal(JSON.parse(disk[name]).tasks[0].title, "U");
  await ask("before"); assert.ok(Object.keys(disk).some(f => /-avant-restauration-\d{6}\.json$/.test(f)));
  data.tasks = []; disk = {}; await ask("now"); assert.deepEqual(disk, {}, "une liste vide n'écrase rien");
  assert.equal((await ask("off")).folder, "");
  console.log("SAUVEGARDE OK");
})().catch(e => { console.error(e); process.exit(1); });
