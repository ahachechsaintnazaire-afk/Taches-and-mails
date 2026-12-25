const { JSDOM } = require("jsdom"), fs = require("fs"), assert = require("assert");
const dir = __dirname + "/../";
const Store = require(dir + "store.js");
const { window: win } = new JSDOM(`<div id="folderPane"></div>`);
const d = win.document;
win.windowUtils = { loadSheetUsingURIString() {}, removeSheetUsingURIString() {}, AUTHOR_SHEET: 2 };
let timerFn, tasks = [], handler;
global.Cc = { "@mozilla.org/timer;1": { createInstance: () => ({ initWithCallback: f => (timerFn = f), cancel() {} }) } };
global.Ci = { nsITimer: {} };
global.ChromeUtils = { importESModule: () => ({ MailServices: { messageServiceFromURI: () => ({ messageURIToMsgHdr: u => u }) } }) };
global.Services = {
  prefs: { getIntPref: (_, v) => v, setIntPref() {} }, prompt: { confirm: () => true }, obs: { notifyObservers() {} },
  wm: { getEnumerator: () => [{ gTabmail: { tabInfo: [{ mode: { name: "mail3PaneTab" }, chromeBrowser: { contentWindow: { document: { readyState: "complete", getElementById: id => d.getElementById(id), createElement: t => d.createElement(t), querySelector: s => d.querySelector(s) }, windowUtils: win.windowUtils, addEventListener() {} } } }] } }] },
};
global.ExtensionCommon = { ExtensionAPI: class {}, EventManager: class { constructor(o) { this.o = o; } api() { return { addListener: f => this.o.register({ async: f }) }; } } };
eval(fs.readFileSync(dir + "api/implementation.js", "utf8") + ";globalThis.taskPane = taskPane;");
const api = new taskPane().getAPI({ extension: { getURL: p => p, messageManager: { convert: u => ({ headerMessageId: u, subject: "Sujet " + u, author: "a@b" }) } } }).taskPane;
api.onAction.addListener(a => { handler = a; tasks = Store.apply(tasks, a); api.show(tasks); });
const drop = (el, data) => {
  const e = new win.Event("drop", { bubbles: true, cancelable: true });
  e.dataTransfer = { types: Object.keys(data), mozItemCount: (data["text/x-moz-message"] || []).length,
    mozGetDataAt: (t, i) => data[t][i], getData: t => data[t] || "" };
  el.dispatchEvent(e);
};
(async () => {
  await api.show([]);
  drop(d.querySelector(".tm-list"), { "text/x-moz-message": ["m1"] });
  assert.equal(tasks.length, 1); assert.equal(tasks[0].title, "Sujet m1");
  drop(d.querySelector(".tm-task"), { "text/x-moz-message": ["m1", "m2", "m3"] });
  assert.equal(tasks.length, 1); assert.equal(tasks[0].mails.length, 3);
  const input = d.querySelector(".tm-head input"); input.value = "Deux";
  input.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter" }));
  assert.equal(tasks.length, 2);
  d.querySelectorAll(".tm-task")[1].querySelector('[title="Changer la priorité"]').click();
  d.querySelectorAll(".tm-task")[1].querySelector('[title="Changer la priorité"]')?.click();
  assert.equal(d.querySelector(".tm-title").textContent, "Deux");
  drop(d.querySelectorAll(".tm-task")[1], { "text/x-tm-task": tasks.find(t => t.title === "Deux").id });
  d.querySelector(".tm-mail button").click(); assert.equal(handler.type, "unlink");
  d.querySelector(".tm-row input").click(); assert.equal(d.querySelectorAll(".tm-task").length, 1);
  d.querySelector('[title="Supprimer la tâche"]').click(); assert.equal(tasks.length, 1);
  assert.equal(d.querySelectorAll("#tm-pane").length, 1); timerFn(); assert.equal(d.querySelectorAll("#tm-pane").length, 1);
  console.log("TOUT OK");
})().catch(e => { console.error(e); process.exit(1); });
