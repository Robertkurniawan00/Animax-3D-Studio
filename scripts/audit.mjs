import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");

const failures = [];
const warnings = [];
const passes = [];

function check(condition, okMsg, failMsg) {
  if (condition) passes.push(okMsg);
  else failures.push(failMsg);
}

const srcFiles = fs
  .readdirSync(SRC_DIR)
  .filter((f) => f.endsWith(".js"))
  .map((f) => ({ name: f, fullPath: path.join(SRC_DIR, f), content: fs.readFileSync(path.join(SRC_DIR, f), "utf8") }));

const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const stylesCss = fs.readFileSync(path.join(SRC_DIR, "styles.css"), "utf8");
const combinedJs = srcFiles.map((f) => f.content).join("\n");

// 1. ESM & Server Syntax Check
for (const file of srcFiles) {
  try {
    execFileSync(process.execPath, ["--input-type=module", "--check"], {
      input: file.content,
      stdio: ["pipe", "pipe", "pipe"],
    });
    passes.push(`Syntax OK: src/${file.name}`);
  } catch (err) {
    failures.push(`Syntax error in src/${file.name}: ${err.stderr?.toString() || err.message}`);
  }
}

try {
  execFileSync(process.execPath, ["--check", path.join(ROOT, "server.js")], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  passes.push("Syntax OK: server.js");
} catch (err) {
  failures.push(`Syntax error in server.js: ${err.stderr?.toString() || err.message}`);
}

// 2. Import Resolution (relative + three/addons)
let missingImports = 0;
const hasThreeInstalled = fs.existsSync(path.join(ROOT, "node_modules", "three"));
for (const file of srcFiles) {
  const importRegex = /import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const m of file.content.matchAll(importRegex)) {
    const spec = m[1];
    if (spec === "three") continue;
    if (spec.startsWith("three/addons/")) {
      if (hasThreeInstalled) {
        const target = path.join(ROOT, "node_modules", "three", "examples", "jsm", spec.slice("three/addons/".length));
        if (!fs.existsSync(target)) {
          failures.push(`Missing Three.js addon "${spec}" imported in src/${file.name}`);
          missingImports += 1;
        }
      }
    } else if (spec.startsWith("./") || spec.startsWith("../")) {
      const target = path.resolve(path.dirname(file.fullPath), spec);
      if (!fs.existsSync(target)) {
        failures.push(`Missing local module "${spec}" imported in src/${file.name}`);
        missingImports += 1;
      }
    }
  }
}
check(
  missingImports === 0,
  hasThreeInstalled ? "All relative & Three.js addon imports resolved" : "All relative module imports resolved (run npm install for Three.js addons)",
  `Found ${missingImports} unresolved import(s)`
);

// 3. Unused Exports Across src/*.js
const exportRegex = /export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g;
const unusedExports = [];
for (const file of srcFiles) {
  const otherJs = srcFiles
    .filter((other) => other.name !== file.name)
    .map((other) => other.content)
    .join("\n");
  for (const m of file.content.matchAll(exportRegex)) {
    const sym = m[1];
    const usedElsewhere = new RegExp(`\\b${sym}\\b`).test(otherJs);
    if (!usedElsewhere) unusedExports.push(`src/${file.name}:${sym}`);
  }
}
check(
  unusedExports.length === 0,
  "Zero unused module exports across src/*.js",
  `Unused exports found: ${unusedExports.join(", ")}`
);

// 4. Unused Top-Level Functions Across src/*.js
const fnRegex = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm;
const unusedFunctions = [];
for (const file of srcFiles) {
  for (const m of file.content.matchAll(fnRegex)) {
    const fnName = m[1];
    const refs = combinedJs.match(new RegExp(`\\b${fnName}\\b`, "g")) || [];
    if (refs.length < 2) unusedFunctions.push(`src/${file.name}:${fnName}`);
  }
}
check(
  unusedFunctions.length === 0,
  "Zero unused functions across src/*.js",
  `Unused functions found: ${unusedFunctions.join(", ")}`
);

// 5. HTML DOM ID Verification (exclude codeBridge.js which generates external engine snippet strings)
const htmlIds = new Set([...indexHtml.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
const missingDomIds = [];
for (const file of srcFiles) {
  if (file.name === "codeBridge.js") continue;
  for (const m of file.content.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)) {
    const id = m[1];
    if (!htmlIds.has(id)) missingDomIds.push(`src/${file.name}:#${id}`);
  }
}
check(
  missingDomIds.length === 0,
  `All DOM IDs referenced in JS exist in index.html (${htmlIds.size} IDs indexed)`,
  `Missing DOM IDs in index.html: ${missingDomIds.join(", ")}`
);

// 6. CSS Class Audit (detect dead styles)
const cssCleaned = stylesCss.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes[\s\S]*?\}\s*\}/g, "");
const cssClasses = new Set();
for (const m of cssCleaned.matchAll(/\.([a-zA-Z_-][\w-]*)(?=[\s.,:{>+~[\]])/g)) {
  const cls = m[1];
  if (cls === "to" || cls === "from") continue;
  cssClasses.add(cls);
}
const htmlClassText = [...indexHtml.matchAll(/\bclass=["']([^"']+)["']/g)].map((m) => m[1]).join(" ");
const unusedCss = [];
for (const cls of cssClasses) {
  const inHtml = new RegExp(`\\b${cls}\\b`).test(htmlClassText);
  const inJs = new RegExp(`["'\` .]${cls}\\b|\\b${cls}["'\` ]`).test(combinedJs);
  if (!inHtml && !inJs) unusedCss.push(`.${cls}`);
}
check(
  unusedCss.length === 0,
  `Zero dead CSS classes in src/styles.css (${cssClasses.size} classes audited)`,
  `Unused CSS classes found: ${unusedCss.join(", ")}`
);

// 7. i18n Parity & Key Usage Check
function extractLangBlock(source, lang) {
  const startMatch = source.match(new RegExp(`\\b${lang}:\\s*\\{`));
  if (!startMatch) return new Set();
  const keys = new Set();
  let depth = 1;
  let idx = startMatch.index + startMatch[0].length;
  let block = "";
  while (idx < source.length && depth > 0) {
    const ch = source[idx++];
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    if (depth > 0) block += ch;
  }
  for (const m of block.matchAll(/["']([^"']+)["']\s*:/g)) {
    keys.add(m[1]);
  }
  return keys;
}

const i18nSrc = srcFiles.find((f) => f.name === "i18n.js")?.content || "";
const idKeys = extractLangBlock(i18nSrc, "id");
const enKeys = extractLangBlock(i18nSrc, "en");
const missingInEn = [...idKeys].filter((k) => !enKeys.has(k));
const missingInId = [...enKeys].filter((k) => !idKeys.has(k));
check(
  missingInEn.length === 0 && missingInId.length === 0,
  `100% i18n key parity (${idKeys.size} keys in id & en)`,
  `i18n mismatch: missing in en [${missingInEn.join(", ")}], missing in id [${missingInId.join(", ")}]`
);

const htmlI18nKeys = [
  ...[...indexHtml.matchAll(/data-i18n(?:-title)?=["']([^"']+)["']/g)].map((m) => m[1]),
];
const missingHtmlKeys = htmlI18nKeys.filter((k) => !idKeys.has(k) || !enKeys.has(k));
check(
  missingHtmlKeys.length === 0,
  `All ${htmlI18nKeys.length} HTML data-i18n keys defined in id & en`,
  `Undefined data-i18n keys in index.html: ${missingHtmlKeys.join(", ")}`
);

const nonI18nJs = srcFiles.filter((f) => f.name !== "i18n.js").map((f) => f.content).join("\n");
const unusedI18nKeys = [...idKeys].filter(
  (k) => !htmlI18nKeys.includes(k) && !nonI18nJs.includes(`"${k}"`) && !nonI18nJs.includes(`'${k}'`)
);
if (unusedI18nKeys.length > 0) {
  warnings.push(`Unused i18n keys: ${unusedI18nKeys.join(", ")}`);
}

// 8. Repository Hygiene Check
const junkFound = [];
function walkHygiene(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "bin", "obj", "publish", "Github Upload file"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__pycache__" || entry.name === ".pytest_cache") junkFound.push(path.relative(ROOT, full));
      else walkHygiene(full);
    } else if (/\.(pyc|pyo|tmp|bak)$/i.test(entry.name)) {
      junkFound.push(path.relative(ROOT, full));
    }
  }
}
walkHygiene(ROOT);
check(junkFound.length === 0, "Repository hygiene clean (zero __pycache__/temp junk)", `Junk files/dirs found: ${junkFound.join(", ")}`);

// 9. Backend API & Native Desktop Artifacts Verification
const serverSrc = fs.readFileSync(path.join(ROOT, "server.js"), "utf8");
check(
  serverSrc.includes("/api/health") && serverSrc.includes("/api/assets") && serverSrc.includes("ETag") && serverSrc.includes("206"),
  "Backend server.js exposes /api/health, /api/assets, ETag, and HTTP Range 206",
  "server.js missing expected enterprise HTTP features"
);

const nativeCsproj = path.join(ROOT, "AnimaxStudio.Native", "AnimaxStudio.Native.csproj");
const nativeExe = path.join(ROOT, "AnimaxStudio.Native", "publish", "AnimaxStudio.exe");
check(fs.existsSync(nativeCsproj), "Native desktop .NET 8 WPF project exists", "Missing AnimaxStudio.Native.csproj");
if (fs.existsSync(path.join(ROOT, "AnimaxStudio.Native", "publish"))) {
  check(fs.existsSync(nativeExe), "Published standalone AnimaxStudio.exe exists", "Missing published AnimaxStudio.exe");
} else {
  passes.push("Native EXE publish directory clean (run `npm run native:publish` to build)");
}

// 10. Dead CSS Custom Properties & Dead C# Constants/Fields/Types Check
const unusedCssVars = [];
for (const m of stylesCss.matchAll(/^\s*(--[a-zA-Z0-9-]+)\s*:/gm)) {
  const v = m[1];
  if (!stylesCss.includes(`var(${v})`) && !combinedJs.includes(v)) unusedCssVars.push(v);
}
check(unusedCssVars.length === 0, "Zero unused CSS custom properties", `Unused CSS vars: ${unusedCssVars.join(", ")}`);

function collectNativeFiles(dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["bin", "obj", "publish", "Assets"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(collectNativeFiles(full));
    else if (entry.name.endsWith(".cs") || entry.name.endsWith(".xaml")) {
      out.push({ f: path.relative(path.join(ROOT, "AnimaxStudio.Native"), full), c: fs.readFileSync(full, "utf8") });
    }
  }
  return out;
}

const nativeFiles = collectNativeFiles(path.join(ROOT, "AnimaxStudio.Native"));
const nativeCombined = nativeFiles.map((x) => x.c).join("\n");
const unusedCsItems = [];
for (const { f, c } of nativeFiles) {
  if (!f.endsWith(".cs")) continue;
  for (const m of c.matchAll(/^\s*(?:public|private|internal)\s+(?:static\s+)?const\s+\w+\s+([A-Za-z_]\w*)\s*=/gm)) {
    const sym = m[1];
    if ((nativeCombined.match(new RegExp(`\\b${sym}\\b`, "g")) || []).length < 2) unusedCsItems.push(`${f}:${sym}`);
  }
  for (const m of c.matchAll(/\b(?:record|class|struct|enum)\s+([A-Za-z_]\w*)/g)) {
    const sym = m[1];
    if (["App", "MainWindow", "ThemeDialog"].includes(sym)) continue;
    if ((nativeCombined.match(new RegExp(`\\b${sym}\\b`, "g")) || []).length < 2) unusedCsItems.push(`${f}:${sym}`);
  }
}
check(
  unusedCsItems.length === 0,
  `Zero dead C# constants or types across ${nativeFiles.length} native files`,
  `Unused C# items: ${unusedCsItems.join(", ")}`
);

// 11. Clean Branding Check (zero Gumroad references across web & native sources)
const gumroadHits = [];
if (/gumroad/i.test(indexHtml) || /gumroad/i.test(combinedJs) || /gumroad/i.test(serverSrc) || /gumroad/i.test(nativeCombined)) {
  gumroadHits.push("source");
}
if (fs.existsSync(path.join(ROOT, "scripts", "package_gumroad.py")) || fs.existsSync(path.join(ROOT, "gumroad"))) {
  gumroadHits.push("package_gumroad");
}
check(gumroadHits.length === 0, "Zero Gumroad references across codebase", `Found leftover Gumroad references: ${gumroadHits.join(", ")}`);

// 12. Zero Em-Dash Check
const readmeSrc = fs.existsSync(path.join(ROOT, "README.md")) ? fs.readFileSync(path.join(ROOT, "README.md"), "utf8") : "";
const emDashHits = [];
if (indexHtml.includes("\u2014")) emDashHits.push("index.html");
if (combinedJs.includes("\u2014")) emDashHits.push("src/*.js");
if (serverSrc.includes("\u2014")) emDashHits.push("server.js");
if (readmeSrc.includes("\u2014")) emDashHits.push("README.md");
if (nativeCombined.includes("\u2014")) emDashHits.push("AnimaxStudio.Native");
check(emDashHits.length === 0, "Zero em-dash characters across codebase", `Em-dash found in: ${emDashHits.join(", ")}`);

// Report
console.log("\n=== Animax 3D Studio: Enterprise Audit ===");
for (const msg of passes) console.log(`  [PASS] ${msg}`);
for (const msg of warnings) console.log(`  [WARN] ${msg}`);
for (const msg of failures) console.error(`  [FAIL] ${msg}`);
console.log(`\nSummary: ${passes.length} passed, ${warnings.length} warning(s), ${failures.length} failure(s).\n`);

if (failures.length > 0 || warnings.length > 0) process.exit(1);
