import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function stripModuleSyntax(code) {
  return code
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^export\s+(?=(const|let|var|function|class)\b)/gm, "");
}

function buildHtml({ artifactMode }) {
  const css = fs.readFileSync(path.join(rootDir, "src/styles.css"), "utf8");
  const curriculumJs = stripModuleSyntax(
    fs.readFileSync(path.join(rootDir, "src/curriculum.js"), "utf8")
  );
  const srsJs = stripModuleSyntax(
    fs.readFileSync(path.join(rootDir, "src/srs.js"), "utf8")
  );
  const appJs = stripModuleSyntax(
    fs.readFileSync(path.join(rootDir, "src/app.js"), "utf8")
  );

  // Escape closing script tags safely if any exist in content
  const safeScript = [curriculumJs, srsJs, appJs]
    .join("\n\n")
    .replace(/<\/script>/gi, "<\\/script>");

  const bodyClass = artifactMode ? ' class="artifact-mode"' : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Xopa! — Panama Spanish Coach</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%230f766e'/%3E%3Ctext x='50%25' y='54%25' dominant-baseline='middle' text-anchor='middle' fill='white' font-family='system-ui,sans-serif' font-weight='800' font-size='28'%3EX!%3C/text%3E%3C/svg%3E" />
  <meta name="description" content="Interactive Panamanian Spanish vocabulary and phrase coach for English speakers living in Panama. Spaced-repetition flashcards, word-by-word breakdowns, audio pronunciation, and local Panama expressions." />
  <style>
${css}
  </style>
</head>
<body${bodyClass}>
  <div id="app"></div>
  <script>
(function() {
${safeScript}

  document.addEventListener("DOMContentLoaded", function() {
    var root = document.getElementById("app");
    if (root) initApp(root);
  });
})();
  </script>
</body>
</html>
`;
}

// 1. Write root index.html for GitHub Pages
const siteHtml = buildHtml({ artifactMode: false });
fs.writeFileSync(path.join(rootDir, "index.html"), siteHtml, "utf8");

// 2. Write dist/artifact.html for Antigravity standalone artifact
fs.mkdirSync(path.join(rootDir, "dist"), { recursive: true });
const artifactHtml = buildHtml({ artifactMode: true });
fs.writeFileSync(path.join(rootDir, "dist/artifact.html"), artifactHtml, "utf8");

console.log(
  `Built index.html (${siteHtml.length} bytes) and dist/artifact.html (${artifactHtml.length} bytes)`
);
