const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");
const Store = require("../store.js");
const settings = Store.settings();
const task = Store.apply([], { type: "add", title: "Test", mails: [{ mid: "a", author: "alice@example.test" }] }, settings)[0];
assert.equal(task.scope, "linked");
assert.equal(task.colorMails, false);
let edited = Store.apply([task], { type: "update", id: task.id, scope: "person", color: "#3b82f6", colorMails: true }, settings)[0];
assert.equal(edited.scope, "person");
assert.equal(edited.color, "#3b82f6");
assert.equal(edited.colorMails, true);
assert.deepEqual(edited.mails, task.mails);
assert.equal(Store.scope(undefined), "linked");
assert.equal(Store.scope("thread"), "linked");
assert.equal(Store.color("bad"), "#64748b");
const me = new Set(["me@example.test"]);
assert.deepEqual(Store.contacts(["Alice@EXAMPLE.TEST"], ["me@example.test", "copie@example.test"], me), ["alice@example.test"]);
assert.deepEqual(Store.contacts(["me@example.test"], ["alice@example.test", "Alice@example.test"], me), ["alice@example.test"]);

const dom = new JSDOM('<table id="threadTree"><tbody><tr></tr><tr></tr></tbody></table>');
const win = dom.window;
const make = (messageId, author, recipients, refs = []) => ({
  messageId, author, recipients, flags: 0, numReferences: refs.length, getStringReference: i => refs[i],
});
const a = make("a", "Alice <alice@example.test>", "me@example.test");
const b = make("b", "me@example.test", "alice@example.test", ["a"]);
const c = make("c", "alice@example.test", "me@example.test");
const d = make("d", "bob@example.test", "me@example.test");
const e = make("e", "me@example.test", "bob@example.test");
const f = make("f", "me@example.test", "alice@example.test");
const folder = messages => {
  const x = { databaseOpen: true, isSpecialFolder: () => false, getFlag: () => false,
    msgDatabase: { getMsgHdrForMessageID: id => messages.find(h => h.messageId === id),
      getThreadContainingMsgHdr: () => null, enumerateMessages: () => messages } };
  messages.forEach(h => h.folder = x);
  return x;
};
// Bob écrit à Alice et à moi : Alice est destinataire, le mail est donc retenu.
const g = make("g", "bob@example.test", "alice@example.test, me@example.test");
const inbox = folder([a,c,d,g]), sent = folder([b,e,f]);
const parser = text => [...text.matchAll(/[\w.+-]+@[\w.-]+/g)].map(m => ({ email: m[0] }));
global.ChromeUtils = { importESModule: () => ({ MailServices: {
  accounts: { allIdentities: [{ email: "me@example.test" }], allServers: [{ type: "imap", rootFolder: { descendants: [inbox, sent] } }] },
  headerParser: { parseEncodedHeader: parser },
} }) };
global.Ci = { nsMsgFolderFlags: { Trash:1, Junk:2, Drafts:4, Templates:8, Queue:16, Virtual:32, Archive:64 },
  nsMsgMessageFlags:{ IMAPDeleted:1 } };
global.ExtensionCommon = { ExtensionAPI: class {}, EventManager: class { api() {} } };
let code = fs.readFileSync(__dirname + "/../api/implementation.js", "utf8");
code = code.replace("    return {\n      taskPane: {", "    globalThis.exposed = { findConversations, colorRows, setData(t, s) { tasks=t; settings=s; }, colorCache, scopeKey };\n    return {\n      taskPane: {");
eval(code + ";new taskPane().getAPI({extension:{}});");
(async () => {
  const linked = await exposed.findConversations(win, {...task, mails:[{mid:"a"},{mid:"e"},{mid:"zz"}]}, inbox, {});
  assert.deepEqual(linked.map(h=>h.messageId).sort(), ["a","e"], "mails liés de plusieurs dossiers");
  const person = await exposed.findConversations(win, edited, inbox, {});
  assert.deepEqual(person.map(h=>h.messageId).sort(), ["a","b","c","f","g"]);
  const outgoing = await exposed.findConversations(win, {...edited,mails:[{mid:"b",author:"me@example.test"}]}, inbox, {});
  assert.deepEqual(outgoing.map(h=>h.messageId).sort(), ["a","b","c","f","g"]);
  const rows = [...win.document.querySelectorAll("tr")];
  rows.forEach((row,i)=>row.index=i);
  let current = [a,c];
  win.gDBView = {getMsgHdrAt:i=>current[i]};
  exposed.setData([edited], settings);
  exposed.colorCache.set(edited.id,{key:exposed.scopeKey(edited),ids:new Set(person.map(h=>h.messageId))});
  exposed.colorRows(win);
  assert.ok(rows.every(r=>r.hasAttribute("data-tm-colored")));
  current=[d,a]; exposed.colorRows(win);
  assert.ok(!rows[0].hasAttribute("data-tm-colored"));
  assert.equal(rows[1].style.getPropertyValue("--tm-mail-color"), "#3b82f6");
  exposed.setData([{...edited,colorMails:false}],settings); exposed.colorRows(win);
  assert.ok(rows.every(r=>!r.hasAttribute("data-tm-colored")));
  console.log("FILTRES ET COULEURS OK");
  win.close();
})().catch(err=>{console.error(err);win.close();process.exitCode=1;});
