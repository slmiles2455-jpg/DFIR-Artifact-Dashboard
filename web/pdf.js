// Reads the text of a PDF, page by page, so search can point to the right page.
import * as pdfjs from "./vendor/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
const tidy = s => s.replace(/(?<!\S)(?:\S ){3,}\S(?!\S)/g, m => m.replaceAll(" ", "")).replace(/[ \t\xa0]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
export async function readPdf(blob, progress) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, useWasm: false, enableXfa: false, disableFontFace: true, verbosity: 0 });
  try { const d = await task.promise, out = []; for (let i = 1; i <= d.numPages; i++) { progress && progress(i, d.numPages); try { const p = await d.getPage(i), t = await p.getTextContent(); out.push(tidy(t.items.map(x => (x.str || "") + (x.hasEOL ? "\n" : "")).join(""))); p.cleanup(); } catch (e) { out.push(""); } } return out; } finally { task.destroy(); }
}
