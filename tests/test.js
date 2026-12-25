const { JSDOM } = require("jsdom"), fs = require("fs"), assert = require("assert");
const dir = __dirname + "/../";
const Store = require(dir + "store.js");
const S = Store.settings();

// Logique
const old = Store.migrate([{ id: "a", title: "v1", priority: 1, done: true, mails: [] }], S)[0];
assert.deepEqual([old.priority, old.state], [8, "done"]);
let l = Store.apply([], { type: "add", title: "T", folder: "imap://x/INBOX/A", mails: [{ mid: "m1", subject: "s" }] }, S);
assert.equal(Store.apply(l, { type: "moved", mids: ["m1"], from: l[0].folder, to: "imap://x/INBOX/B" }, S)[0].folder, "imap://x/INBOX/B");
assert.equal(Store.apply(l, { type: "folderMoved", from: "imap://x/INBOX", to: "imap://x/Boite" }, S)[0].folder, "imap://x/Boite/A");
assert.equal(Store.filter(l, S, { view: "sub", folder: "imap://x/INBOX", today: "2026-12-25" }).length, 1);
assert.equal(Store.filter(l, S, { view: "hot", today: "2026-12-25" }).length, 0);
const rep = Store.report(l, S, "2026-12-25");
assert.match(rep.body, /<b>INBOX<\/b><ul><li><b>A<\/b><ul><li>- \[5\] T \(à faire\)<br>mail : s<\/li>/);
const fini = Store.apply(l, { type: "update", id: l[0].id, completed: "2026-12-25" }, S)[0];
assert.equal(fini.state, "done");
assert.equal(Store.apply([fini], { type: "update", id: fini.id, state: "todo" }, S)[0].completed, "");
assert.equal(Store.filter(l, S, { text: "zzz", today: "2026-12-25" }).length, 0);

// Panneau, dans une page simulée
const { window: dom } = new JSDOM(`<div id="folderPane"></div>`);
const d = dom.document;
d.createXULElement = t => d.createElement(t);
let timerFn, term, tasks = [], last, filterApplied = null, column, prefs = {};
const win = {
  document: { readyState: "complete", getElementById: id => d.getElementById(id), createElement: t => d.createElement(t),
    createXULElement: t => d.createElement(t), querySelector: s => d.querySelector(s), head: d.head },
  windowUtils: { loadSheetUsingURIString() {}, removeSheetUsingURIString() {} },
  AbortController, addEventListener() {}, setTimeout, clearTimeout, gFolder: { URI: "imap://x/INBOX" }, gDBView: { getSelectedMsgHdrs: () => [] },
  gViewWrapper: { search: { session: { createTerm: () => ({ value: {} }) }, set userTerms(v) { filterApplied = v; } } },
};
global.Cc = { "@mozilla.org/timer;1": { createInstance: () => ({ initWithCallback: f => (timerFn = f), cancel() {} }) } };
global.Ci = { nsITimer: {}, nsMsgSearchAttrib: {}, nsMsgSearchOp: {} };
global.ChromeUtils = { importESModule: u => u.includes("Columns")
  ? { ThreadPaneColumns: { addCustomColumn: (_, p) => (column = p), refreshCustomColumn() {}, removeCustomColumn() {} } }
  : { MailServices: { filters: { addCustomTerm: t => (term = t) }, mfn: { addListener() {}, removeListener() {} },
      messageServiceFromURI: () => ({ messageURIToMsgHdr: u => u }) } } };
global.Services = {
  prefs: { getIntPref: (_, v) => v, setIntPref() {}, getStringPref: (k, v) => prefs[k] ?? v, setStringPref: (k, v) => (prefs[k] = v) },
  prompt: { confirm: () => true }, obs: { notifyObservers() {} },
  wm: { getEnumerator: () => [{ gTabmail: { tabInfo: [{ mode: { name: "mail3PaneTab" }, chromeBrowser: { contentWindow: win } }] } }] },
};
global.ExtensionCommon = { ExtensionAPI: class {}, EventManager: class { constructor(o) { this.o = o; } api() { return { addListener: f => this.o.register({ async: f }) }; } } };
eval(fs.readFileSync(dir + "api/implementation.js", "utf8") + ";globalThis.taskPane = taskPane;");
const api = new taskPane().getAPI({ extension: { getURL: p => p, rootURI: { resolve: p => p }, messageManager: { convert: u => ({ headerMessageId: u, subject: "Sujet " + u, author: "a@b" }) } } }).taskPane;
api.onAction.addListener(a => { last = a; if (!["open", "report", "settings", "transfer"].includes(a.type)) { tasks = Store.apply(tasks, a, S); api.show(tasks, S); } });
const drop = (el, data) => {
  const e = new dom.Event("drop", { bubbles: true, cancelable: true });
  e.dataTransfer = { types: Object.keys(data), mozItemCount: (data["text/x-moz-message"] || []).length,
    mozGetDataAt: (t, i) => data[t][i], getData: t => data[t] || "" };
  el.dispatchEvent(e);
};
const pick = (list, value) => list.querySelector(`menuitem[value="${value}"]`)
  .dispatchEvent(new dom.Event("command", { bubbles: true }));
(async () => {
  await api.show([], S);
  drop(d.querySelector(".tm-list"), { "text/x-moz-message": ["m1"] });
  drop(d.querySelector(".tm-task"), { "text/x-moz-message": ["m1", "m2"] });
  assert.equal(tasks[0].mails.length, 2); assert.equal(tasks[0].folder, "imap://x/INBOX");
  d.querySelector(".tm-line").click(); assert.ok(tasks[0].open);
  d.querySelector(".tm-filter").click();
  assert.equal(filterApplied.length, 1);
  assert.ok(term.match({ messageId: "m2" }, tasks[0].id)); assert.ok(!term.match({ messageId: "zz" }, tasks[0].id));
  assert.ok(!d.querySelector(".tm-wide").hidden);
  d.querySelector(".tm-banner").click(); assert.equal(filterApplied, null); assert.ok(d.querySelector(".tm-wide").hidden);
  assert.equal(column.textCallback({ messageId: "m1" }), "Sujet m1");
  const [state, prio] = d.querySelectorAll(".tm-field menulist");
  pick(prio, "10"); assert.equal(tasks[0].priority, 10);
  pick(state, "done"); assert.equal(tasks[0].state, "done"); assert.equal(d.querySelectorAll(".tm-task").length, 0);
  pick(d.querySelectorAll(".tm-views menulist")[1], "all"); assert.equal(d.querySelectorAll(".tm-task").length, 1);
  tasks = tasks.map(t => ({ ...t, open: true })); api.show(tasks, S);
  d.querySelector(".tm-collapse").click(); assert.ok(tasks.every(t => !t.open)); assert.equal(d.querySelectorAll(".tm-field").length, 0);
  tasks = tasks.map(t => ({ ...t, open: true })); api.show(tasks, S);
  d.querySelector(".tm-transfer").click(); assert.equal(last.type, "transfer");
  d.querySelector(".tm-report").click(); assert.equal(last.type, "report");
  d.querySelector(".tm-mail button").click(); assert.equal(tasks[0].mails.length, 1);
  d.querySelector(".tm-filter").click(); assert.equal(filterApplied.length, 1);
  d.querySelector(".tm-delete").click(); assert.equal(filterApplied, null); assert.equal(tasks.length, 0);
  timerFn(); assert.equal(d.querySelectorAll("#tm-panel").length, 1);
  assert.ok(d.querySelector("#tm-style").textContent.includes("#tm-panel"));
  console.log("TOUT OK");
})().catch(e => { console.error(e); process.exit(1); });
