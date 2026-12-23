'use strict';

const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function walk(dir, ext, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, out);
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

const configYml = fs.readFileSync('_config.yml', 'utf8');
const rootMatch = configYml.match(/^root:\s*(\S+)/m);
const root = rootMatch ? rootMatch[1] : '/';
assert(/^post_asset_folder:\s*true\b/m.test(configYml), '_config.yml must keep post_asset_folder: true');
assert(/archive_generator:\s*[\r\n]+\s+per_page:\s*0\b/.test(configYml), 'archive_generator.per_page must be 0');

const jsFiles = [...walk('themes/gstyle/source/js', '.js'), ...walk('themes/gstyle/scripts', '.js')];
const cssFiles = walk('themes/gstyle/source/css', '.css');
const ejsFiles = walk('themes/gstyle/layout', '.ejs');

for (const js of jsFiles) {
  execFileSync(process.execPath, ['--check', js], { stdio: 'inherit' });
  const src = fs.readFileSync(js, 'utf8');
  assert(!/\btouch(?:start|move)\b/.test(src), `Desktop-only theme forbids touch handler in ${js}`);
  assert(!/^\s*(?:\/\/|\/\*)\s*[-=]{3,}/m.test(src), `Remove section-banner comment in ${js}`);
}

for (const css of cssFiles) {
  const src = fs.readFileSync(css, 'utf8');
  assert(!/@media[^{]*\b(?:max|min)-width\b/i.test(src), `Desktop-only theme forbids viewport @media query in ${css}`);
  assert(!/^\s*\/\*\s*[-=]{3,}/m.test(src), `Remove section-banner comment in ${css}`);
}

for (const ejs of ejsFiles) {
  const src = fs.readFileSync(ejs, 'utf8');
  assert(!/<script[^>]+src=["']https?:\/\//i.test(src), `External script CDN forbidden in ${ejs}`);
  assert(!/<link[^>]+rel=["']stylesheet["'][^>]+href=["']https?:\/\//i.test(src), `External stylesheet CDN forbidden in ${ejs}`);
}

assert(walk('source', '.css').length === 0 && walk('source', '.js').length === 0, 'Presentation CSS/JS must live in themes/, not source/');

const helpersJs = fs.readFileSync('themes/gstyle/scripts/helpers.js', 'utf8');
assert(helpersJs.includes("register('post_cover'"), 'helpers.js must register post_cover helper');
for (const tpl of ['themes/gstyle/layout/index.ejs', 'themes/gstyle/layout/archive.ejs']) {
  const src = fs.readFileSync(tpl, 'utf8');
  assert(src.includes('post_cover('), `${tpl} must resolve covers via post_cover()`);
  assert(!/\bpost\.cover\b/.test(src), `${tpl} must not bypass post_cover() with post.cover`);
}

assert(fs.readFileSync('themes/gstyle/layout/partials/nav.ejs', 'utf8').includes('theme.menu'), 'nav.ejs must read theme.menu');
const mainCss = fs.readFileSync('themes/gstyle/source/css/main.css', 'utf8');
assert(!/(^|\n)\s*header\s*\{[^}]*position:\s*sticky/m.test(mainCss), 'Sticky header must stay scoped to body > header');
const liquidGlassJs = fs.readFileSync('themes/gstyle/source/js/liquid-glass.js', 'utf8');
assert(liquidGlassJs.includes('--lg-filter') && liquidGlassJs.includes('liquid-glass-active'), 'liquid-glass.js must expose --lg-filter and .liquid-glass-active');

const lgOptics = require('./themes/gstyle/source/js/liquid-glass.js');
assert(lgOptics.bezel(0) > 0.95 && lgOptics.bezel(0) <= 1 && lgOptics.bezel(1) === 0, 'bezel() must peak near rim and decay to 0 at interior');
assert(lgOptics.bezel(0.1) > lgOptics.bezel(0.4) && lgOptics.bezel(0.4) > lgOptics.bezel(0.8), 'bezel() must decrease toward interior');

const sdfOut = { distance: 0, x: 0, y: 0 };
lgOptics.edgeOf(0, 0, 50, 20, 20, sdfOut);
assert(sdfOut.distance === -20, 'edgeOf() center distance mismatch');
lgOptics.edgeOf(50, 0, 50, 20, 20, sdfOut);
assert(Math.abs(sdfOut.distance) < 1e-6 && sdfOut.x === 1 && sdfOut.y === 0, 'edgeOf() straight edge mismatch');

const rim = lgOptics.rimMap({ width: 40, height: 40, radius: 16 }, 0.4, 2, [0, 0, 0, 0.08]);
const rimAlpha = (col, row) => rim.data[(row * rim.columns + col) * 4 + 3];
assert(rimAlpha(Math.floor(rim.columns / 2), Math.floor(rim.rows / 2)) === 0, 'rimMap() interior must be transparent');
const tlMax = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => rimAlpha(10 + i, 10 + i)));
const trMax = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => rimAlpha(rim.columns - 11 - i, 10 + i)));
assert(tlMax > trMax, 'rimMap() top-left specular rim must exceed top-right');

const along = lgOptics.alongRimMap({ width: 80, height: 40, radius: 20 }, 0.58, 2);
const alongAlpha = (col, row) => along.data[(row * along.columns + col) * 4 + 3];
assert(alongAlpha(Math.floor(along.columns / 2), Math.floor(along.rows / 2)) === 0, 'alongRimMap() interior must be transparent');
const topMidMax = Math.max(...[0, 1, 2, 3].map(r => alongAlpha(Math.floor(along.columns / 2), r)));
const sideMidMax = Math.max(...[0, 1, 2, 3].map(c => alongAlpha(c, Math.floor(along.rows / 2))));
assert(topMidMax > sideMidMax && topMidMax > 80, 'alongRimMap() top edge specular must exceed upright side');

const lens = lgOptics.lensMaps({ width: 60, height: 40, radius: 20 }, 1);
for (let i = 0; i < lens.across.length; i += 4) {
  assert(lens.across[i] === lens.across[i + 1] && lens.across[i] === lens.across[i + 2], 'lensMaps().across must be pure greyscale');
  assert(lens.down[i] === lens.down[i + 1] && lens.down[i] === lens.down[i + 2], 'lensMaps().down must be pure greyscale');
}
const midIdx = (20 * lens.columns + 30) * 4;
assert(lens.across[midIdx] === 128 && lens.down[midIdx] === 128 && lens.mask[midIdx + 3] === 0, 'lensMaps() flat interior must stay neutral and unmasked');
const edgeIdx = (20 * lens.columns + 2) * 4;
assert(lens.across[edgeIdx] > 128 && lens.mask[edgeIdx + 3] > 0, 'lensMaps() bezel must refract and mask active');

const postFiles = walk('source/_posts', '.md');
assert(postFiles.length > 0, 'No posts found in source/_posts');
for (const postFile of postFiles) {
  const raw = fs.readFileSync(postFile, 'utf8');
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert(fmMatch, `Missing YAML front-matter in ${postFile}`);
  const fm = fmMatch[1];
  assert(/^title:\s*\S+/m.test(fm), `Missing title in ${postFile}`);
  assert(/^date:\s*\d{4}-\d{1,2}-\d{1,2}/m.test(fm), `Missing/invalid date in ${postFile}`);
  assert(/^categories:\s*(?:\r?\n\s*-\s*\S+|\S+)/m.test(fm), `Missing categories in ${postFile}`);
  const coverMatch = fm.match(/^cover:\s*(\S+)/m);
  if (coverMatch) {
    const coverPath = path.join(path.dirname(postFile), path.basename(postFile, '.md'), coverMatch[1]);
    assert(fs.existsSync(coverPath), `Missing cover asset ${coverPath} for ${postFile}`);
  }
}

const readPublic = rel => fs.readFileSync(path.join('public', rel), 'utf8');
const indexHtml = readPublic('index.html');
const archiveHtml = readPublic('archives/index.html');
const aboutHtml = readPublic('about/index.html');

const navHtml = indexHtml.match(/<ul class="ac-ln-menu-items">[\s\S]*?<\/ul>/)[0];
const extractHrefs = html => [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
const desktopLinks = extractHrefs(navHtml);
assert(desktopLinks.length > 0, 'nav menu is empty');
assert(!indexHtml.includes('ac-ln-menu-tray'), 'mobile nav tray should be removed');
assert(!archiveHtml.includes('mobile-filter-modal'), 'mobile archive modal should be removed');

for (const href of desktopLinks) {
  if (!href.startsWith(root)) continue;
  const rel = decodeURIComponent(href.slice(root.length));
  const target = path.join('public', rel);
  assert(fs.existsSync(target) || fs.existsSync(path.join(target, 'index.html')), `Broken nav link: ${href}`);
}

const htmlFiles = walk('public', '.html');
let imgCount = 0;
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
    const src = m[1];
    if (!src.startsWith(root)) continue;
    imgCount++;
    const rel = decodeURIComponent(src.slice(root.length));
    assert(fs.existsSync(path.join('public', rel)), `Missing image ${src} in ${file}`);
  }
}

assert(!fs.existsSync('public/archives/page'), 'Unexpected archive pagination directory');
const nonGlobalAssets = [
  ...cssFiles.map(f => path.basename(f)).filter(f => f !== 'main.css' && f !== 'archive.css'),
  ...walk('themes/gstyle/source/js', '.js').map(f => path.basename(f)).filter(f => f !== 'archive.js' && f !== 'liquid-glass.js')
];
const headPages = [indexHtml, archiveHtml, aboutHtml];
for (const html of headPages) {
  const head = html.match(/<head>[\s\S]*?<\/head>/)[0];
  for (const asset of nonGlobalAssets) {
    assert(!head.includes(asset), `Self-contained partial asset ${asset} leaked into <head>`);
  }
}
assert(indexHtml.includes('id="gateHero"') && indexHtml.includes('id="gateHeroCanvas"'), 'gate-hero WebGL canvas missing on home page');
assert(indexHtml.includes('id="gateHeroDock" data-liquid-glass="clear"') && indexHtml.includes('id="gateHeroTag" data-liquid-glass="clear"'), 'gate-hero floating controls missing clear liquid glass hooks');
assert(indexHtml.includes('data-mode-btn="layers"') && indexHtml.includes('id="gateHeroExplode"'), 'gate-hero dual-mode controls missing');
assert(indexHtml.includes('ahjzu-logo.png') && fs.existsSync('public/img/ahjzu-logo.png'), 'ahjzu logo missing');
assert(!indexHtml.includes('gate-hero__pill'), 'gate-hero__pill should be removed');
for (const tex of [
  'color.webp', 'depth.webp', 'normal.webp', 'gloss.webp', 'seg.webp',
  'layer-0-sky.webp', 'layer-1-campus.webp', 'layer-2-gate.webp', 'layer-3-plaza.webp'
]) {
  assert(fs.existsSync(path.join('public/img/gate', tex)), `Missing gate asset: ${tex}`);
}
assert(aboutHtml.includes('class="page-markdown"') && aboutHtml.includes('郑一鸣'), 'about markdown content missing');
assert(!aboutHtml.includes('liquid-glass.js'), 'liquid-glass should be disabled on about page');
const garminHtml = readPublic('garmin/index.html');
assert(garminHtml.includes('id="garminApp"') && garminHtml.includes('css/garmin.css') && garminHtml.includes('js/garmin.js'), 'garmin page missing self-contained hooks');
assert(!garminHtml.includes('liquid-glass.js'), 'liquid-glass should be disabled on garmin page');
assert(fs.existsSync('public/garmin/data.json'), 'garmin static data.json missing from public/');
const samplePostFile = walk('public/2026', '.html')[0];
assert(samplePostFile && !fs.readFileSync(samplePostFile, 'utf8').includes('liquid-glass.js'), 'liquid-glass should be disabled on post pages');
assert(indexHtml.includes('liquid-glass.js'), 'liquid-glass should remain enabled on home page');
assert(archiveHtml.includes('liquid-glass.js'), 'liquid-glass should remain enabled on archive page');
assert(!indexHtml.includes('data-lg-tabs') && !indexHtml.includes('ac-ln-brand'), 'navbar should match unified about-page design');
assert(
  indexHtml.includes('data-lg-segmented') &&
  indexHtml.includes('data-lg-slider') &&
  indexHtml.includes('class="lg-checkbox"'),
  'home page missing liquid glass hero control hooks'
);
assert(
  archiveHtml.includes('data-liquid-glass="field"') &&
  archiveHtml.includes('data-liquid-glass="menu"') &&
  archiveHtml.includes('data-lg-menu'),
  'archive page missing liquid glass select/menu hooks'
);

const categoryAttrs = [...archiveHtml.matchAll(/data-categories="([^"]+)"/g)];
assert(categoryAttrs.length > 0, 'archive items missing data-categories');
for (const m of categoryAttrs) {
  const decoded = m[1].replace(/&#34;|&quot;/g, '"');
  const parsed = JSON.parse(decoded);
  assert(Array.isArray(parsed) && parsed.length > 0, `Invalid data-categories: ${m[1]}`);
}

const extractImgs = html => [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map(m => m[1]);
const archiveImgs = new Set(extractImgs(archiveHtml));
for (const src of extractImgs(indexHtml)) {
  if (src.includes('/img/gate/')) continue;
  assert(archiveImgs.has(src), `Home cover missing in archive: ${src}`);
}

console.log(`PASS (${postFiles.length} posts, ${htmlFiles.length} pages, ${imgCount} local images, ${desktopLinks.length} nav links verified)`);
