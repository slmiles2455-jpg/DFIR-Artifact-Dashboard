import { get } from "./db.js";
const p = new URLSearchParams(location.search), say = t => { const e = document.createElement("p"); e.textContent = t; document.body.replaceChildren(e); };
try {
  const d = await get("docs", +p.get("id")); if (!d) say("That document is no longer on the shelf."); else {
    document.title = d.name; const u = URL.createObjectURL(d.blob), pdf = d.blob.type === "application/pdf", e = document.createElement(pdf ? "iframe" : "img"); if (pdf) e.title = d.name; else e.alt = d.name; e.src = u + (pdf && +p.get("page") > 1 ? "#page=" + +p.get("page") : ""); document.body.replaceChildren(e);
  }
} catch (e) { say(e.message); }
