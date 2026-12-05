import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const releaseDir = path.resolve('release');
fs.mkdirSync(releaseDir, { recursive: true });

let html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

// Inline CSS
html = html.replace(
  /<link[^>]+rel="stylesheet"[^>]+href="(?:\.\/|\/)?assets\/([^"]+)"[^>]*>/g,
  (_match, cssFile) => {
    const cssContent = fs.readFileSync(path.join(distDir, 'assets', cssFile), 'utf8');
    return `<style>\n${cssContent}\n</style>`;
  }
);

// Inline JS module safely (escaping </script> if present)
html = html.replace(
  /<script[^>]+src="(?:\.\/|\/)?assets\/([^"]+)"[^>]*><\/script>/g,
  (_match, jsFile) => {
    const jsContent = fs
      .readFileSync(path.join(distDir, 'assets', jsFile), 'utf8')
      .replace(/<\/script>/gi, '<\\/script>');
    return `<script type="module">\n${jsContent}\n</script>`;
  }
);

const outPath = path.join(releaseDir, 'kill-team-pixel-standalone.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Bundled standalone HTML -> ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`);
