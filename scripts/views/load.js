/* Reads the item store (data/chunks/*.js) that build_site_data.py writes. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadItems(root) {
  const dir = path.join(root, "data", "chunks");
  const items = [];
  const sandbox = { window: { __REBYOEL_CHUNK: (cid, list) => { for (const it of list) items.push(it); } } };
  vm.createContext(sandbox);
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".js")).sort()) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), "utf8"), sandbox, { filename: file });
  }
  return items;
}

module.exports = { loadItems };
