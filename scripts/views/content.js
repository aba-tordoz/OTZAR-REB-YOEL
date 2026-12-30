/* Names that were checked by hand (scripts/content/*.json). See AGENTS.md, "Names a visitor sees". */
"use strict";
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "..", "content");

function read(name, fallback) {
  const file = path.join(DIR, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

function load() {
  return {
    units: read("unit_names.json", {}),       // shelf -> "volume|label" -> { to, note, into }
    volumes: read("volume_names.json", {}),   // shelf -> folder -> the volume it is shown in
    topics: read("lesson_topics.json", {}),   // topic found in a file name -> what to show ("" = nothing)
    same: read("same_recordings.json", []),   // lists of ids that are one recording
    lessons: read("lesson_titles.json", {}),  // recording id -> title
  };
}

module.exports = { load };
