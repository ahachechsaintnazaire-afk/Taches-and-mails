// Transfert d'une tâche : le vrai background.js avec une API Thunderbird simulée.
const vm = require("vm"), fs = require("fs"), assert = require("assert");
const { JSDOM } = require("jsdom");
const Store = require("../store.js");
const tasks = [{ id: "t1", title: "Devis, suite; urgent", desc: "à voir", priority: 7, state: "todo", due: "2026-12-31",
  folder: "", open: false, created: "2026-12-25", completed: "",
  mails: [{ mid: "a", subject: "Re: devis/2", author: "Zoé <z@x.fr>" }, { mid: "chiffre", subject: "Secret", author: "c@x.fr" }, { mid: "perdu", subject: "Ancien", author: "b@x.fr" }] }];
let listener, draft, ready;
const done = new Promise(resolve => (ready = resolve));
const browser = {
  storage: { local: { get: async () => ({ tasks, settings: {} }), set: async () => {} }, onChanged: { addListener() {} } },
  runtime: { onMessage: { addListener() {} } },
  taskPane: { show: async () => {}, onAction: { addListener: f => (listener = f) } },
  messages: {
    query: async q => ({ messages: q.headerMessageId !== "perdu" ? [{ id: q.headerMessageId === "a" ? 1 : 2, date: new Date("2026-12-20T10:00:00Z") }] : [] }),
    listInlineTextParts: async id => { if (id === 2) throw new Error("illisible"); return [{ contentType: "text/html", content: "<style>p{}</style><p>Bonjour <b>à tous</b></p><p>Fin</p>" }]; },
    getRaw: async () => new Blob(["Subject: x\r\n\r\ncorps"]),
  },
  compose: { beginNew: async d => { draft = d; ready(); } },
};
vm.runInNewContext(fs.readFileSync(__dirname + "/../background.js", "utf8"),
  { browser, Store, console, File, setTimeout() {}, clearTimeout() {}, setInterval() {}, DOMParser: new JSDOM().window.DOMParser });
listener({ type: "transfer", id: "t1" });
done.then(async () => {
  assert.equal(draft.subject, "Tâche : Devis, suite; urgent");
  assert.equal(draft.attachments.map(a => a.file.name).join("|"), "tache.ics|1 Re devis 2.eml|2 Secret.eml");
  assert.ok(draft.body.includes("Bonjour à tous") && draft.body.includes("mail introuvable") && draft.body.includes("&#60;z@x.fr&#62;"));
  assert.equal(draft.to, undefined);
  const ics = await draft.attachments[0].file.text();
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20261231") && ics.includes("DTEND;VALUE=DATE:20270101"));
  assert.ok(ics.includes("SUMMARY:Devis\\, suite\\; urgent"));
  assert.ok(ics.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  assert.ok(ics.replace(/\r\n /g, "").includes("Bonjour à tous\\nFin"));
  console.log("TRANSFERT OK");
}).catch(e => { console.error(e); process.exit(1); });
