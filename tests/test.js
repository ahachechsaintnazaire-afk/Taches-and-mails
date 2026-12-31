const { JSDOM } = require("jsdom"), fs = require("fs"), assert = require("assert");
const dir = __dirname + "/../";
const Store = require(dir + "store.js");
const S = Store.settings();

// Logique
const old = Store.migrate([{ id: "a", title: "v1", priority: 1, done: true, mails: [] }], S)[0];
assert.deepEqual([old.priority, old.state], [8, "done"]);
let l = Store.apply([], { type: "add", title: "T", folder: "imap://x/INBOX/A", mails: [{ mid: "m1", subject: "s" }] }, S);
assert.equal(Store.apply(l, { type: "moved", mids: ["m1"], from: l[0].folder, to: "imap://x/INBOX/B" }, S)[0].folder, "imap://x/INBOX/B");
// Un autre mail lié reste dans le dossier : la tâche n'en bouge pas.
assert.equal(Store.apply(l, { type: "moved", mids: ["m1"], stay: [], from: l[0].folder, to: "imap://x/INBOX/B" }, S)[0].folder, "imap://x/INBOX/B");
const deux = Store.apply(l, { type: "link", id: l[0].id, mails: [{ mid: "m2", subject: "s2" }] }, S);
assert.equal(Store.apply(deux, { type: "moved", mids: ["m1"], stay: ["m2"], from: l[0].folder, to: "imap://x/INBOX/B" }, S)[0].folder, l[0].folder);
assert.equal(Store.apply(l, { type: "folderMoved", from: "imap://x/INBOX", to: "imap://x/Boite" }, S)[0].folder, "imap://x/Boite/A");
assert.equal(Store.filter(l, S, { view: "sub", folder: "imap://x/INBOX", today: "2026-12-25" }).length, 1);
assert.equal(Store.filter(l, S, { view: "hot", today: "2026-12-25" }).length, 0);
const rep = Store.report(l, S, "2026-12-25");
assert.match(rep.body, /Boîte de réception › A .*&nbsp;5&nbsp;<\/span> &nbsp;T<\/div>.*<b>à faire<\/b>.*✉ s</);
const perso = Store.report([{ ...l[0], title: "<T>" }], { ...S, report: { ...S.report, line: "* {titre} {etat}" } }, "2026-12-25");
assert.match(perso.body, />\* &#60;T&#62; à faire</);
assert.deepEqual([0, 5, 10].map(p => Store.prioColor(p, S)), ["#0bb8da", "#840bda", "#da0b0b"]);
const fini = Store.apply(l, { type: "update", id: l[0].id, completed: "2026-12-25" }, S)[0];
assert.equal(fini.state, "done");
assert.equal(Store.apply([fini], { type: "update", id: fini.id, state: "todo" }, S)[0].completed, "");
assert.equal(Store.filter(l, S, { text: "zzz", today: "2026-12-25" }).length, 0);

const titres = [["zoo", 5], ["Écran", 5], ["fin", 5], ["CLME 10", 5], ["clme 2", 5], ["Zut", 9]].map(([title, priority]) => ({ title, priority, state: "todo" }));
assert.deepEqual(Store.sort([{ title: "A", priority: 10, state: "done" }, ...titres], S).map(t => t.title),
  ["Zut", "clme 2", "CLME 10", "Écran", "fin", "zoo", "A"]);

const etats = [["a", "wait"], ["b", "follow"], ["c", "info"], ["d", "todo"], ["e", "wait"], ["f", "todo"], ["g", "perdu"]]
  .map(([title, state]) => ({ title, state, priority: 5 }));
const ordre = s => Store.sort([...etats, { title: "z", state: "wait", priority: 6 }], s).map(t => t.title).join("");
assert.equal(ordre(S), "zdfcbaeg");
assert.equal(ordre({ ...S, states: [...S.states].reverse() }), "zdfaebcg");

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
// Simule les points d'entrée about:3pane 140 utilisés pour remplacer la vue.
const folderEvents = {};
let openedViews = [], closedViews = 0, restoredFolders = 0, filterWrites = 0;
const makeNativeWrapper = () => ({
  close() { closedViews++; this.isSynthetic = false; filterApplied = null; },
  open(folder) {
    restoredFolders++;
    this.dbView = { getSelectedMsgHdrs: () => [] };
    assert.equal(win.gFolder, folder);
  },
  openSynthetic(view) {
    assert.equal(win.gViewWrapper, this);
    assert.equal(win.gFolder, null);
    this.isSynthetic = true;
    openedViews.push(view);
    this.dbView = { getSelectedMsgHdrs: () => [] };
  },
  search: { session: { createTerm: () => ({ value: {} }) }, set userTerms(v) { filterWrites++; filterApplied = v; } },
});
win.gViewWrapper = makeNativeWrapper();
win.folderTree = { selectedRow: { uri: "imap://x/INBOX" }, addEventListener(type, cb) { folderEvents[type] = cb; } };
win.folderPane = { _onSelect() {
  restoredFolders++;
  win.gFolder = { URI: win.folderTree.selectedRow.uri };
  win.gViewWrapper = makeNativeWrapper();
  win.gDBView = { getSelectedMsgHdrs: () => [] };
} };
win.displayFolder = uri => { win.folderTree.selectedRow = { uri }; win.folderPane._onSelect(); };
win.paneLayout = { folderPaneSplitter: { isCollapsed: false, isDisabled: false }, messagePaneSplitter: { isCollapsed: false } };
win.threadPane = { columns: [{ id: "subjectCol", ordinal: 1 }], saveSelection() {}, updateListRole() {} };
win.messagePane = { clearAll() {} };
global.Cc = { "@mozilla.org/timer;1": { createInstance: () => ({ initWithCallback: f => (timerFn = f), cancel() {} }) } };
global.Ci = { nsMsgFolderFlags: {}, nsMsgMessageFlags: {}, nsITimer: {}, nsMsgSearchAttrib: {}, nsMsgSearchOp: {}, nsMsgViewSortType: {byDate:1}, nsMsgViewSortOrder: {descending:2} };
global.ChromeUtils = { importESModule: u => u.includes("Columns")
  ? { ThreadPaneColumns: { addCustomColumn: (_, p) => (column = p), refreshCustomColumn() {}, removeCustomColumn() {} } }
  : { MailServices: { accounts: { allServers: [], allIdentities: [] }, filters: { addCustomTerm: t => (term = t) }, mfn: { addListener() {}, removeListener() {} },
      messageServiceFromURI: () => ({ messageURIToMsgHdr: u => u }) } } };
global.Services = {
  prefs: { getIntPref: (_, v) => v, setIntPref() {}, getStringPref: (k, v) => prefs[k] ?? v, setStringPref: (k, v) => (prefs[k] = v) },
  prompt: { confirm: () => true }, obs: { notifyObservers() {} },
  wm: { getEnumerator: () => [{ gTabmail: { tabInfo: [{ mode: { name: "mail3PaneTab" }, chromeBrowser: { contentWindow: win } }] } }] },
};
global.ExtensionCommon = { ExtensionAPI: class {}, EventManager: class { constructor(o) { this.o = o; } api() { return { addListener: f => this.o.register({ async: f }) }; } } };
eval(fs.readFileSync(dir + "api/implementation.js", "utf8") + ";globalThis.taskPane = taskPane;");
const api = new taskPane().getAPI({ extension: { getURL: p => p, rootURI: { resolve: p => p }, messageManager: { convert: u => ({ headerMessageId: u, subject: "Sujet " + u, author: "a@b" }) } } }).taskPane;
let delayPaint = false, delayedPaint, delayScope = false, delayedScope;
api.onAction.addListener(a => { last = a; if (delayScope && "scope" in a) { delayedScope = a; return; } if (delayPaint && "colorMails" in a) { delayedPaint = a; return; } if (!["open", "report", "settings", "transfer"].includes(a.type)) { tasks = Store.apply(tasks, a, S); api.show(tasks, S); } });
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
  d.querySelector(".tm-open").click(); assert.ok(tasks[0].open);
  assert.equal(d.querySelectorAll(".tm-swatch").length, 24);
  assert.equal(d.querySelector(".tm-badge").textContent, "5");
  assert.notEqual(d.querySelector(".tm-badge").style.backgroundColor, "");
  d.querySelector('[aria-label="Couleur Bleu pastel"]').click();
  assert.equal(tasks[0].color, "#93c5fd");
  assert.equal(d.querySelector('[aria-label="Couleur Bleu pastel"]').getAttribute("aria-pressed"), "true");
  d.querySelector(".tm-task .tm-paint").click();
  assert.ok(d.querySelector(".tm-mail-painted"));
  d.querySelector(".tm-task .tm-paint").click();
  assert.ok(!d.querySelector(".tm-mail-painted"));

  d.querySelector(".tm-line").click();
  assert.equal(openedViews.length, 1);
  assert.ok(term.match({ messageId: "m2" }, tasks[0].id)); assert.ok(!term.match({ messageId: "zz" }, tasks[0].id));
  assert.ok(!d.querySelector(".tm-wide").hidden);
  // Un ancien snapshot ne doit pas annuler le clic, ni relancer la recherche.
  const beforeWrites = filterWrites;
  delayPaint = true;
  d.querySelector(".tm-paint").click();
  assert.ok(d.querySelector(".tm-paint").checked);
  assert.ok(!tasks[0].colorMails);
  await api.show(tasks, S);
  assert.ok(d.querySelector(".tm-paint").checked);
  assert.equal(filterWrites, beforeWrites);
  tasks = Store.apply(tasks, delayedPaint, S);
  delayPaint = false;
  await api.show(tasks, S);
  assert.ok(d.querySelector(".tm-paint").checked);
  assert.equal(filterWrites, beforeWrites);
  d.querySelector(".tm-paint").click();
  assert.ok(!d.querySelector(".tm-paint").checked);
  assert.equal(filterWrites, beforeWrites);
  // L'onglet ne change pas : aucun tabmail.openTab n'existe dans ce mock.
  const panel = d.querySelector("#tm-panel");
  d.querySelector(".tm-person").click();
  assert.equal(openedViews.length, 2);
  assert.equal(tasks[0].scope, "person");
  assert.ok(d.querySelector(".tm-person").checked);
  // Un événement de sélection du dossier d'origine pendant le rafraîchissement ne quitte pas la vue.
  folderEvents.select();
  await api.show(tasks, S);
  assert.ok(d.querySelector(".tm-person").checked);
  assert.equal(d.querySelector("#tm-panel"), panel);
  assert.equal(win.paneLayout.folderPaneSplitter.isDisabled, false);
  d.querySelector(".tm-person").click();
  assert.equal(tasks[0].scope, "linked");
  assert.equal(openedViews.length, 3);
  assert.match(d.querySelector(".tm-banner").textContent, /^Mails de/);
  d.querySelector(".tm-person").click();
  win.folderTree.selectedRow = {uri: "imap://x/Archive"};
  folderEvents.select();
  assert.equal(win.gFolder.URI, "imap://x/Archive");
  assert.ok(!d.querySelector(".tm-person").checked);
  assert.ok(d.querySelector(".tm-banner").hidden);
  d.querySelector(".tm-line").click();
  assert.equal(openedViews.length, 5);
  d.querySelector(".tm-banner").click();
  assert.equal(filterApplied, null);
  assert.equal(win.gFolder.URI, "imap://x/Archive");
  assert.ok(d.querySelector(".tm-wide").hidden);
  assert.equal(d.querySelector("#tm-panel"), panel);
  // Variante Thunderbird qui ne rend pas visible la méthode privée du panneau.
  const nativeFolderPane = win.folderPane;
  delete win.folderPane;
  d.querySelector(".tm-line").click();
  assert.ok(d.querySelector(".tm-person").checked);
  d.querySelector(".tm-person").click();
  assert.ok(!d.querySelector(".tm-person").checked);
  assert.match(d.querySelector(".tm-banner").textContent, /^Mails de/);
  assert.ok(d.querySelector(".tm-scope-error").hidden);
  assert.equal(d.querySelector("#tm-panel"), panel);
  d.querySelector(".tm-banner").click();
  assert.equal(win.gFolder.URI, "imap://x/Archive");
  win.folderPane = nativeFolderPane;
  // Contrat de Thunderbird 162 : gDBView est un getter sans setter.
  // restoreState(), et non la méthode du wrapper de départ, crée la vue.
  Services.appinfo = { version: "162.0" };
  const make162 = () => {
    const w = makeNativeWrapper();
    w.dbView = { getSelectedMsgHdrs: () => [] };
    const close = w.close;
    w.close = function(options) {
      assert.deepEqual(options, { leavingFolder: false });
      close.call(this);
      this.dbView = null;
      this.search = null;
    };
    return w;
  };
  Object.defineProperty(win, "gDBView", {
    configurable: true, get() { return win.gViewWrapper?.dbView; }
  });
  const originalFolderSelect = win.folderPane._onSelect;
  const originalColumns = [
    { id: "subjectCol", ordinal: 1, hidden: false },
    { id: "locationCol", ordinal: 2, hidden: true },
    { id: "customCol", ordinal: 3, hidden: true },
  ];
  win.threadPane.columns = structuredClone(originalColumns);
  win.folderPane._onSelect = () => {
    win.gFolder = { URI: win.folderTree.selectedRow.uri };
    win.threadPane.columns = structuredClone(originalColumns);
    win.gViewWrapper = make162();
  };
  win.gViewWrapper = make162();
  delete win.gViewWrapper.openSynthetic;
  let nativeRestores = 0;
  let defaultRestores = 0;
  win.restoreState = state => {
    nativeRestores++;
    assert.ok(state.syntheticView);
    assert.ok(state.folderPaneVisible);
    win.paneLayout.folderPaneSplitter.isDisabled = true;
    // Dans TB 162, restoreDefaultColumns -> persistColumnStates lit isSynthetic
    // avant la création du nouveau wrapper. La V1.5.5 échouait ici.
    const saved = state.syntheticView.getPersistedSetting?.("columns");
    if (!saved) {
      defaultRestores++;
      if (win.gViewWrapper.isSynthetic) throw new Error("Ancienne vue encore active");
      if ("getPersistedSetting" in state.syntheticView) return;
    } else {
      assert.ok(win.gViewWrapper, "Le wrapper est conservé pendant la transition");
      assert.equal(win.gDBView, null, "La vue précédente est fermée");
      for (const c of win.threadPane.columns) {
        c.hidden = !saved[c.id]?.visible;
        c.ordinal = saved[c.id]?.ordinal;
      }
    }
    win.gViewWrapper = make162();
    win.gViewWrapper.openSynthetic(state.syntheticView);
  };
  d.querySelector(".tm-line").click();
  d.querySelector(".tm-person").click();
  assert.equal(nativeRestores, 2);
  assert.equal(defaultRestores, 0);
  assert.deepEqual(win.threadPane.columns.map(c => c.hidden), [false, false, true]);
  assert.deepEqual(win.threadPane.columns.map(c => c.ordinal), [1, 2, 3]);
  assert.ok(d.querySelector(".tm-person").checked);
  assert.ok(d.querySelector(".tm-scope-error").hidden);
  assert.equal(win.paneLayout.folderPaneSplitter.isDisabled, false);
  assert.equal(nativeRestores, 2);
  assert.equal(defaultRestores, 0);
  assert.ok(d.querySelector(".tm-person").checked);
  // Recocher la couleur doit aussi repeindre les résultats non liés, sans
  // attendre un deuxième parcours des dossiers ni reconstruire la vue.
  const activeView = openedViews.at(-1);
  activeView.found = [{ messageId: "m1" }, { messageId: "autre-mail" }];
  const tree = d.createElement("table");
  tree.id = "threadTree";
  d.body.append(tree);
  tree.insertRow().index = 0;
  tree.insertRow().index = 1;
  win.gDBView.getMsgHdrAt = index => activeView.found[index];
  for (const count of [2, 0, 2, 0]) {
    d.querySelector(".tm-paint").click();
    assert.equal(tree.querySelectorAll("[data-tm-colored]").length, count);
    assert.equal(nativeRestores, 2);
    assert.ok(d.querySelector(".tm-person").checked);
  }
  tree.remove();
  // Décocher garde une vue tous dossiers, limitée aux mails liés ; le bandeau rend le dossier.
  d.querySelector(".tm-person").click();
  assert.equal(nativeRestores, 3);
  assert.match(d.querySelector(".tm-banner").textContent, /^Mails de/);
  d.querySelector(".tm-banner").click();
  assert.equal(win.gFolder.URI, "imap://x/Archive");
  assert.deepEqual(win.threadPane.columns, originalColumns);
  assert.ok(d.querySelector(".tm-wide").hidden);
  assert.ok(d.querySelector(".tm-scope-error").hidden);
  assert.equal(d.querySelector("#tm-panel"), panel);
  delete win.restoreState;
  delete Services.appinfo;
  Object.defineProperty(win, "gDBView", {value: win.gViewWrapper.dbView, writable: true, configurable: true});
  win.folderPane._onSelect = originalFolderSelect;
  win.gViewWrapper = makeNativeWrapper();
  // Rétablir le périmètre initial pour les tests existants.
  tasks = tasks.map(t => ({...t, scope:"linked"})); await api.show(tasks, S);
  d.querySelector(".tm-line").click();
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
  const nb = tasks.length, neuf = d.querySelector(".tm-new"); d.querySelector(".tm-plus").click(); assert.equal(tasks.length, nb);
  neuf.value = " Avec le plus "; d.querySelector(".tm-plus").click(); assert.equal(tasks.at(-1).title, "Avec le plus"); assert.equal(neuf.value, "");
  api.show(tasks = tasks.slice(0, nb), S);
  d.querySelector(".tm-report").click(); assert.equal(last.type, "report");
  d.querySelector(".tm-mail button").click(); assert.equal(tasks[0].mails.length, 1);
  d.querySelector(".tm-line").click(); assert.ok(win.gViewWrapper.isSynthetic);
  d.querySelector(".tm-delete").click(); assert.ok(!win.gViewWrapper.isSynthetic); assert.equal(tasks.length, 0);
  timerFn(); assert.equal(d.querySelectorAll("#tm-panel").length, 1);
  assert.ok(d.querySelector("#tm-style").textContent.includes("#tm-panel"));
  // Deux tâches repliées, dont l'une a déjà son filtre actif.
  const cards = () => [...d.querySelectorAll(".tm-task")];
  const option = (n, kind) => cards()[n].querySelector(".tm-" + kind);
  const flip = (n, kind) => option(n, kind).parentElement.click();
  const top = kind => d.querySelector(".tm-wide .tm-" + kind);
  drop(d.querySelector(".tm-list"), { "text/x-moz-message": ["m3"] });
  drop(d.querySelector(".tm-list"), { "text/x-moz-message": ["m4"] });
  assert.equal(cards().length, 2);
  // Repliée : une ligne sans case. Dépliée : les deux réglages.
  assert.equal(d.querySelectorAll(".tm-card-options").length, 0);
  tasks = tasks.map(t => ({ ...t, open: true })); await api.show(tasks, S);
  assert.ok(cards().every(card => card.querySelectorAll(".tm-card-options input").length === 2));
  // Préparer le mode de la première tâche sans filtrer.
  const startViews = openedViews.length;
  flip(0, "person");
  assert.ok(d.querySelector(".tm-banner").hidden);
  assert.equal(openedViews.length, startViews);
  assert.equal(tasks[0].scope, "person");
  assert.ok(option(0, "person").checked);
  option(0, "line").click();
  assert.ok(top("person").checked);
  assert.equal(openedViews.length, startViews + 1);
  const activeWrapper = win.gViewWrapper;
  const bannerText = d.querySelector(".tm-banner").textContent;
  // Une réponse du stockage antérieure au clic ne doit pas annuler le choix.
  delayScope = true;
  flip(1, "person");
  await api.show(tasks, S);
  assert.ok(option(1, "person").checked);
  delayScope = false;
  tasks = Store.apply(tasks, delayedScope, S);
  await api.show(tasks, S);
  assert.equal(tasks[1].scope, "person");
  flip(1, "person");
  assert.equal(tasks[1].scope, "linked");
  assert.equal(win.gViewWrapper, activeWrapper);
  assert.equal(d.querySelector(".tm-banner").textContent, bannerText);
  assert.equal(openedViews.length, startViews + 1);
  assert.ok(top("person").checked);
  flip(1, "paint");
  assert.ok(option(1, "paint").checked);
  assert.ok(!option(0, "paint").checked && !top("paint").checked);
  // Les deux emplacements reflètent le même réglage, dans les deux sens.
  flip(0, "person");
  assert.ok(!top("person").checked);
  flip(0, "person");
  assert.ok(top("person").checked && option(0, "person").checked);
  assert.equal(openedViews.length, startViews + 3);
  top("person").click();
  assert.ok(!option(0, "person").checked);
  assert.equal(tasks[0].scope, "linked");
  assert.equal(openedViews.length, startViews + 4);
  flip(0, "paint");
  assert.ok(top("paint").checked);
  top("paint").click();
  assert.ok(!option(0, "paint").checked && option(1, "paint").checked);
  d.querySelector(".tm-banner").click();
  assert.equal(filterApplied, null);
  d.querySelector(".tm-collapse").click();
  assert.ok(tasks.every(t => !t.open));
  cards()[0].querySelector(".tm-open").click();
  assert.equal(cards()[0].querySelectorAll('input[type="checkbox"]').length, 2);
  assert.equal(cards()[0].querySelectorAll(".tm-swatch").length, 24);
  console.log("TOUT OK");
})().catch(e => { console.error(e); process.exit(1); });
