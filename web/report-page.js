import { get } from "./db.js";
import { render } from "./report.js";
const out = document.querySelector("#r"); document.querySelector("#bar button").onclick = () => print();
try {
  const r = await get("reports", +new URLSearchParams(location.search).get("id")); if (!r) out.textContent = "That report no longer exists."; else { const d = new DOMParser().parseFromString(render(r.title, r.data), "text/html"); document.title = r.title; document.head.append(...d.querySelectorAll("style")); out.replaceChildren(...d.body.childNodes); }
} catch (e) { out.textContent = e.message; }
