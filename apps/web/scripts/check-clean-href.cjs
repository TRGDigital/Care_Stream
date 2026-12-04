// Checks for src/lib/clean-href.ts against the exact broken values reported by Ahrefs on 04-12-26. Run from the repository root: node apps/web/scripts/check-clean-href.cjs
const ts = require("typescript");
const fs = require("fs"); const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "clean-href.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: "commonjs", target: "es2019" } }).outputText;
const m = { exports: {} }; new Function("module", "exports", js)(m, m.exports); const { cleanHref, cleanBodyLinks, ownPathFromBrokenUrl } = m.exports;
let fail = 0; const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`)); };
// the exact values behind the Ahrefs findings
eq("list dash path", cleanHref("- /staff-training/end-of-life-palliative-care"), "/staff-training/end-of-life-palliative-care");
eq("list dash path 2", cleanHref("- /collection/mandatory-care-training"), "/collection/mandatory-care-training");
eq("list dash full own address", cleanHref("- https://www.carestreamai.com/features/training-compliance-matrix-renewals-gaps"), "/features/training-compliance-matrix-renewals-gaps");
eq("stray bracket pdf", cleanHref("(https://www.skillsforcare.org.uk/resources/documents/Developing-your-workforce/Care-Certificate/Care-Certificate-Standards/Care-Certificate-standards-FAQs.pdf"), "https://www.skillsforcare.org.uk/resources/documents/Developing-your-workforce/Care-Certificate/Care-Certificate-Standards/Care-Certificate-standards-FAQs.pdf");
eq("bracket pair around address", cleanHref("(https://www.example.org/a)"), "https://www.example.org/a");
eq("host without protocol", cleanHref("england.nhs.uk/national-infection-prevention-and-control-manual-nipcm-for-england"), "https://england.nhs.uk/national-infection-prevention-and-control-manual-nipcm-for-england");
// things that must NOT change
for (const same of ["/blog/x", "#section", "?a=1", "mailto:a@b.co", "tel:01444416841", "https://example.org/a_(b)", "https://www.england.nhs.uk/x/", "staff-training/care-certificate", "/", ""]) eq("unchanged " + JSON.stringify(same), cleanHref(same), same);
eq("balanced brackets kept", cleanHref("https://en.wikipedia.org/wiki/Care_(film)"), "https://en.wikipedia.org/wiki/Care_(film)");
// body html
const body = '<p><a href="/blog/ok">fine</a> <a href="(https://www.skillsforcare.org.uk/a.pdf">pdf</a> <a href="england.nhs.uk/x" class="c">nhs</a> <a href=\'- /collection/y\'>y</a> <a href="https://a.co/?x=1&amp;y=2">amp</a></p>';
eq("body links", cleanBodyLinks(body), '<p><a href="/blog/ok">fine</a> <a href="https://www.skillsforcare.org.uk/a.pdf">pdf</a> <a href="https://england.nhs.uk/x" class="c">nhs</a> <a href=\'/collection/y\'>y</a> <a href="https://a.co/?x=1&amp;y=2">amp</a></p>');
// redirects for the broken internal URLs
eq("redirect internal", ownPathFromBrokenUrl(["-%20https:", "www.carestreamai.com", "blog", "infection-control-audit"]), "/blog/infection-control-audit");
eq("redirect internal 2", ownPathFromBrokenUrl(["- https:", "www.carestreamai.com", "features", "training-compliance-matrix-renewals-gaps"]), "/features/training-compliance-matrix-renewals-gaps");
eq("no redirect for external", ownPathFromBrokenUrl(["(https:", "www.skillsforcare.org.uk", "x.pdf"]), null);
eq("no open redirect", ownPathFromBrokenUrl(["-%20https:", "evil.com", "www.carestreamai.com.evil.com", "x"]), null);
eq("ordinary page", ownPathFromBrokenUrl(["about", "us"]), null);
console.log(fail ? `\n${fail} FAILED` : "\nall passed"); process.exit(fail ? 1 : 0);
