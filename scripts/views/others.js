/* Recordings of other speakers (scripts/content/not_reb_yoel.json) do not reach the site.
   Nothing is deleted: they stay in the item store and at their source, and a link to one of them says why it is not here. */
"use strict";
const { groups } = require("../content/not_reb_yoel.json");

function withoutOthers(items) {
  const gone = new Map();
  for (const g of groups) {
    const rule = new RegExp(g.match), found = items.filter(it => rule.test(it[g.field] || ""));
    if (!found.length) throw new Error(`not_reb_yoel.json: no recording fits the rule "${g.name}"`);
    for (const it of found) gone.set(it.id, g.name);
  }
  const stays = items.filter(it => !gone.has(it.id));
  const orphan = stays.find(it => gone.has(it.dupOf));
  if (orphan) throw new Error(`not_reb_yoel.json: ${orphan.id} "${orphan.ot || orphan.t}" is a copy of ${orphan.dupOf}, which leaves the site`);
  return { items: stays, gone, addresses: groups.map(g => g.address).filter(Boolean), names: groups.filter(g => g.address).map(g => [g.name, g.address]), old: groups.flatMap(g => g.old || []) };
}

module.exports = { withoutOthers };
