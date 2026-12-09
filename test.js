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

for (const js of [...walk('themes/gstyle/source/js', '.js'), ...walk('themes/gstyle/scripts', '.js')]) {
  execFileSync(process.execPath, ['--check', js], { stdio: 'inherit' });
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
assert(!indexHtml.match(/<head>[\s\S]*?<\/head>/)[0].includes('watchface'), 'watchface leaked into <head>');
assert(!indexHtml.match(/<head>[\s\S]*?<\/head>/)[0].includes('gate-hero'), 'gate-hero leaked into <head>');
assert(indexHtml.includes('id="gateHero"') && indexHtml.includes('id="gateHeroCanvas"'), 'gate-hero WebGL canvas missing on home page');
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
const samplePostFile = walk('public/2026', '.html')[0];
assert(samplePostFile && !fs.readFileSync(samplePostFile, 'utf8').includes('liquid-glass.js'), 'liquid-glass should be disabled on post pages');
assert(indexHtml.includes('liquid-glass.js'), 'liquid-glass should remain enabled on home page');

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

console.log(`PASS (${htmlFiles.length} pages, ${imgCount} local images, ${desktopLinks.length} nav links verified)`);
