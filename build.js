// Recopie store.js et panel.css dans implementation.js : Thunderbird peut refuser
// de charger des fichiers annexes du module depuis le code privilégié.
const fs = require("fs");
const file = __dirname + "/api/implementation.js";
const read = name => fs.readFileSync(`${__dirname}/${name}`, "utf8");
const between = (text, tag, content) => {
  const start = `// <${tag}>\n`, end = `    // </${tag}>`;
  const i = text.indexOf(start), j = text.indexOf(end);
  if (i < 0 || j < 0) {
    throw new Error(`Repères <${tag}> absents`);
  }
  return text.slice(0, i + start.length) + content + text.slice(j);
};
const store = read("store.js").split('if (typeof module')[0];
let code = read("api/implementation.js");
code = between(code, "store", `    const Store = (() => {\n${store}return Store;\n    })();\n`);
code = between(code, "css", `    const CSS = ${JSON.stringify(read("api/panel.css"))};\n`);
fs.writeFileSync(file, code);
