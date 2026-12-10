
const fs = require('fs');
const path = require('path');

const projectDir = process.cwd();
const nextDir = path.join(projectDir, '.next');

const packageJson = require('../node_modules/next/package.json');
const rootPackage = require(path.join(projectDir, 'package.json'));

const nextVersion = packageJson.version;

// Libraries whose version banners should be hidden.
const libraries = [
  'next',
  'tailwindcss',
  '@tailwindcss/postcss',
  'postcss',
  'react',
  'react-dom',
  'webpack',
  'autoprefixer',
  'bootstrap',
  'jquery',
  'vite',
  'typescript',
  'sass',
  'less',
  'styled-components',
  'emotion',
  '@emotion/react',
  '@emotion/styled',
  'babel',
  'core-js',
  'lodash',
  'axios'
];

// Collect installed versions.
const versions = new Map();

function getPackageVersion(name) {
  try {
    const packagePath = require.resolve(
      `${name}/package.json`,
      { paths: [projectDir] }
    );

    return JSON.parse(
      fs.readFileSync(packagePath, 'utf8')
    ).version;
  } catch {
    try {
      const packagePath = path.join(
        projectDir,
        'node_modules',
        name,
        'package.json'
      );

      return JSON.parse(
        fs.readFileSync(packagePath, 'utf8')
      ).version;
    } catch {
      return null;
    }
  }
}

for (const library of libraries) {
  const version = getPackageVersion(library);

  if (version) {
    versions.set(library, version);
  }
}

console.log('Detected library versions:');

for (const [name, version] of versions) {
  console.log(`${name}: ${version}`);
}

if (nextVersion) {
  console.log(`Next.js version: ${nextVersion}`);
}

// Files to skip.
const binaryExtensions = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.ico', '.woff', '.woff2', '.ttf', '.eot',
  '.otf', '.wasm', '.gz', '.br', '.zst',
  '.zip', '.pdf', '.mp4', '.mp3'
]);

// Escape regex special characters.
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Match known library names inside version comments.
const libraryPattern = [...versions.keys()]
  .map(escapeRegex)
  .join('|');

const versionPattern =
  /(?:^|[\s|@])v?\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/i;

function sanitizeContent(content) {
  let modified = content;

  // Remove CSS/JS /*! ... */ version banners
  // only when they identify a known library.
  modified = modified.replace(
    /\/\*![\s\S]*?\*\//g,
    (comment) => {
      const hasLibrary = new RegExp(
        libraryPattern,
        'i'
      ).test(comment);

      if (hasLibrary && versionPattern.test(comment)) {
        return '';
      }

      return comment;
    }
  );

  // Remove known Next.js version from remaining text,
  // preserving the behavior of your original script.
  if (nextVersion) {
    modified = modified.split(nextVersion).join('');
  }

  return modified;
}

let processed = 0;
let modifiedCount = 0;

function processDirectory(dir) {
  if (!fs.existsSync(dir)) return;

  for (const entry of fs.readdirSync(dir, {
    withFileTypes: true
  })) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      processDirectory(fullPath);
      continue;
    }

    if (!entry.isFile()) continue;

    const ext = path.extname(entry.name).toLowerCase();

    if (binaryExtensions.has(ext)) continue;

    try {
      const data = fs.readFileSync(fullPath);
      const text = data.toString('utf8');

      // Skip files containing invalid UTF-8 replacement characters.
      if (text.includes('\uFFFD')) continue;

      processed++;

      const modified = sanitizeContent(text);

      if (modified !== text) {
        fs.writeFileSync(fullPath, modified, 'utf8');

        modifiedCount++;

        console.log(
          `Sanitized: ${path.relative(projectDir, fullPath)}`
        );
      }

    } catch (err) {
      console.warn(
        `Skipped ${path.relative(projectDir, fullPath)}: ${err.message}`
      );
    }
  }
}

if (fs.existsSync(nextDir)) {
  processDirectory(nextDir);
}

console.log('\nVersion sanitization completed.');
console.log(`Files scanned: ${processed}`);
console.log(`Files modified: ${modifiedCount}`);
