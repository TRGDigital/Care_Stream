// Checks for src/lib/indexnow.ts. Run from the repository root: node apps/web/scripts/check-indexnow.cjs
const ts = require("typescript"); const fs = require("fs"); const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "indexnow.ts"), "utf8");
const key = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "src", "lib", "indexnow-key.json"), "utf8"));
const js = ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "es2019", resolveJsonModule: true, esModuleInterop: true } }).outputText;
const m = { exports: {} }; new Function("module", "exports", "require", js)(m, m.exports, (n) => n.endsWith("indexnow-key.json") ? key : require(n));
const { indexNowPayload, INDEXNOW_KEY } = m.exports; let fail = 0;
const eq = (n, g, w) => { const ok = JSON.stringify(g) === JSON.stringify(w); if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + n + (ok ? "" : `\n  got ${JSON.stringify(g)}\n  want ${JSON.stringify(w)}`)); };
const p = indexNowPayload(["https://www.carestreamai.com/a", "https://www.carestreamai.com/a", " https://www.carestreamai.com/b ", "http://www.carestreamai.com/c", "https://evil.example.com/x", "not a url", "https://carestreamai.com/d"]);
eq("keeps only our own https pages, once each", p.urlList, ["https://www.carestreamai.com/a", "https://www.carestreamai.com/b"]);
eq("key and location", [p.key === INDEXNOW_KEY, p.keyLocation, p.host], [true, `https://www.carestreamai.com/${INDEXNOW_KEY}.txt`, "www.carestreamai.com"]);
eq("key file name matches the key", fs.existsSync(path.join(__dirname, "..", "public", INDEXNOW_KEY + ".txt")) && fs.readFileSync(path.join(__dirname, "..", "public", INDEXNOW_KEY + ".txt"), "utf8").trim(), INDEXNOW_KEY);
eq("limit of 10,000", indexNowPayload(Array.from({ length: 10050 }, (_, i) => `https://www.carestreamai.com/p${i}`)).urlList.length, 10000);
console.log(fail ? `${fail} FAILED` : "all passed"); process.exit(fail ? 1 : 0);
