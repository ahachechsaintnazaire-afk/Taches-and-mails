// Archivage : le vrai background.js avec des dossiers simulés.
const vm = require("vm"), fs = require("fs"), assert = require("assert");
const Store = require("../store.js");
const mail = mid => ({ mid, subject: mid, author: "a@x.fr" });
const task = (id, state, mids) => ({ id, title: id, state, priority: 5, folder: "INBOX", mails: mids.map(mail) });
let data = { tasks: [task("t1", "todo", ["a", "b", "commun"]), task("t2", "todo", ["commun"])], settings: { single: false } };
let where = { a: "INBOX", b: "ORDERS", commun: "INBOX" }, off = false, slow = 0, stuck = false, ghost = false, act, shown, expected;
const ids = ["a", "b", "commun"];
const browser = {
  storage: {
    local: { get: async d => ({ ...d, ...structuredClone(data) }), set: async v => { Object.assign(data, structuredClone(v)); } },
    onChanged: { addListener() {} } },
  runtime: { onMessage: { addListener() {} } },
  taskPane: { show: async (_, s) => (shown = s), onAction: { addListener: f => (act = f) },
    expectMoves: async m => (expected = m.length),
    returnFolder: async (current, origin) => origin || "INBOX",
    refreshFolder: async () => {},
    folderInfo: async uri => ({ name: uri, archives: !off, error: stuck ? "erreur 0x1" : "" }),
    locateMails: async (mids, archivesFirst) => (slow && slow--, mids).filter(m => where[m]).map(mid => ({ mid, id: ids.indexOf(mid), uri: (slow || (ghost && !archivesFirst)) && where[mid] === "Archives" ? "INBOX" : where[mid],
      place: where[mid] === "Archives" && !((slow || ghost) && !archivesFirst) ? "archive" : where[mid] === "Trash" ? "aside" : "" })) },
  messages: {
    archive: async list => { assert.ok(expected); if (!off && !stuck) list.forEach(i => (where[ids[i]] = "Archives")); },
    move: async (list, to) => list.forEach(i => (where[ids[i]] = to)) },
};
vm.runInNewContext(fs.readFileSync(__dirname + "/../background.js", "utf8"), { browser, Store, console,
  setTimeout: (f, ms) => (ms < 5000 ? setTimeout(f, 0) : 0), clearTimeout() {}, setInterval() {} });
const set = async (id, state) => { act({ type: "update", id, state }); await new Promise(r => setTimeout(r, 60)); };
const from = () => data.tasks[0].mails.map(m => m.from);
(async () => {
  await set("t1", "done");
  assert.deepEqual(where, { a: "Archives", b: "Archives", commun: "INBOX" }, "le mail d'une autre tâche active reste");
  assert.deepEqual(from(), ["INBOX", "ORDERS", undefined]);
  await set("t2", "done"); assert.equal(where.commun, "Archives");
  assert.equal(data.tasks[0].mails[2].from, "INBOX", "origine notée pour les deux tâches");
  await set("t1", "wait");
  assert.deepEqual(where, { a: "INBOX", b: "ORDERS", commun: "INBOX" }); assert.deepEqual(from(), [undefined, undefined, undefined]);
  await set("t1", "follow"); assert.equal(where.a, "INBOX", "changer d'état sans terminer ne déplace rien");
  // Rangé ailleurs, supprimé ou déjà archivé avant : on n'y touche pas.
  where.b = "Archives"; await set("t1", "done"); where.a = "Perso"; where.commun = "Trash"; await set("t1", "todo");
  assert.deepEqual(where, { a: "Perso", b: "Archives", commun: "Trash" });
  // Archivage désactivé dans le compte : le dire. Option coupée : ne rien déplacer.
  where = { a: "INBOX", b: "INBOX", commun: "INBOX" }; off = true; await set("t1", "done");
  assert.match(shown.notice, /3 mail\(s\) non archivé.*désactivées/); act({ type: "dismiss" }); off = false; await set("t1", "todo");
  assert.equal(shown.notice, "");
  // Compte lent à se mettre à jour : pas d'alerte. Double resté affiché, ou déplacement refusé : le dire.
  where = { a: "INBOX", b: "INBOX", commun: "INBOX" }; data.tasks[0].mails.forEach(m => delete m.from);
  slow = 4; await set("t1", "done"); assert.equal(shown.notice || "", ""); assert.equal(where.a, "Archives"); slow = 0;
  await set("t1", "todo"); assert.equal(where.a, "INBOX");
  ghost = true; await set("t1", "done"); assert.match(shown.notice, /3 mail\(s\) bien archivé\(s\), mais un double reste affiché dans « INBOX »/);
  ghost = false; act({ type: "dismiss" }); await set("t1", "todo");
  stuck = true; await set("t1", "done"); assert.match(shown.notice, /3 mail\(s\) non archivé\(s\) dans « INBOX » : Thunderbird n'a pas pu .* \(erreur 0x1\)/);
  stuck = false; act({ type: "dismiss" }); await set("t1", "todo");
  data.settings.archive = false; await set("t1", "done"); assert.equal(where.a, "INBOX");
  // Un mail = une seule tâche, sauf si l'option est coupée.
  data.settings.single = true; act({ type: "link", id: "t2", mails: [mail("a")] }); await new Promise(r => setTimeout(r, 20));
  assert.equal(data.tasks[1].mails.length, 1); assert.match(shown.notice, /« a » est déjà lié à la tâche « t1 »/);
  act({ type: "add", mails: [mail("a")] }); await new Promise(r => setTimeout(r, 20)); assert.equal(data.tasks.length, 2);
  data.settings.single = false; act({ type: "link", id: "t2", mails: [mail("a")] }); await new Promise(r => setTimeout(r, 20));
  assert.equal(data.tasks[1].mails.length, 2);
  console.log("ARCHIVAGE OK");
})().catch(e => { console.error(e); process.exit(1); });
