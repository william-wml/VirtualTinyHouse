// VtH public-release static audit (Node.js built-ins only).
// Run from the threejs directory: npm run audit
// This checks the bundled model and project structure, not browser rendering.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const base = resolve(import.meta.dirname, '..');
const problems = [];
const checks = [];
const pass = (label, condition, detail = '') => {
  checks.push({ label, ok: Boolean(condition), detail });
  if (!condition) problems.push(`${label}${detail ? ': ' + detail : ''}`);
};

const required = [
  'index.html', 'package.json', 'src/main.js', 'src/viewer.js',
  'src/lighting.js', 'src/structuralEdges.js', 'src/componentExplorer.js',
  'src/componentDescriptions.js', 'src/utils/studioPositioning.js',
  'public/models/VtH.glb', 'src/publicationCategories.js'
];
for (const path of required) pass(`Required file ${path}`, existsSync(resolve(base, path)));

const html = existsSync(resolve(base, 'index.html'))
  ? readFileSync(resolve(base, 'index.html'), 'utf8') : '';
for (const id of [
  'viewer', 'model-loading', 'loading-title', 'loading-message',
  'loading-track', 'loading-fill', 'loading-percent', 'loading-retry',
  'component-list', 'reset-btn', 'show-all-btn', 'edges-toggle',
  'selection-name', 'selection-description',
  'focus-btn', 'clear-btn', 'status'
]) pass(`UI element #${id}`, new RegExp(`id=["']${id}["']`).test(html));

const url = resolve(base, 'public/models/VtH.glb');
if (existsSync(url)) {
  const bytes = readFileSync(url);
  pass('GLB binary header', bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'glTF');
  pass('GLB 2.0 version', bytes.length >= 20 && bytes.readUInt32LE(4) === 2);
  pass('GLB declared size', bytes.length >= 20 && bytes.readUInt32LE(8) === bytes.length);
  if (bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'glTF') {
    try {
      const size = bytes.readUInt32LE(12);
      const jsonType = bytes.readUInt32LE(16);
      pass('GLB first chunk is JSON', jsonType === 0x4e4f534a);
      pass('GLB JSON fits file', size + 20 <= bytes.length);
      const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + size));
      const nodes = gltf.nodes ?? [];
      const meshNodes = nodes.filter(node => Number.isInteger(node.mesh));
      const meshes = gltf.meshes ?? [];
      const categoryCounts = {};
      const casterCounts = new Map();
      const fasteners = meshNodes.filter(n => n.extras?.vth_category === 'VTH_FASTENERS_OTHER');
      for (const n of meshNodes) {
        const e = n.extras ?? {};
        const category = e.structural_category ?? 'MISSING';
        categoryCounts[category] = (categoryCounts[category] ?? 0) + 1;
        const id = /^STUDIO_CASTER_INSTANCE_(\d{2}) \|/.exec(e.source_name ?? '')?.[1];
        if (id) {
          if (!casterCounts.has(id)) casterCounts.set(id, []);
          casterCounts.get(id).push(e.original_object);
        }
      }
      pass('PUB12G exact publication binary SHA-256', createHash('sha256').update(bytes).digest('hex') === 'd78f2e4bc78f078757acf054d48df07aa7baea099d8b28f3528bf2b274afd800');
      pass('3216 mesh nodes', meshNodes.length === 3216);
      pass('404 mesh definitions, all referenced', meshes.length === 404 && new Set(meshNodes.map(n=>n.mesh)).size === 404 && meshNodes.every(n=>n.mesh>=0 && n.mesh<meshes.length));
      pass('Complete source and structural metadata', meshNodes.every(n=>['original_object','source_name','source_collection','structural_category'].every(k=>typeof n.extras?.[k]==='string' && n.extras[k].trim().length>0)));
      pass('Ten caster assemblies, seven distinct components each', casterCounts.size===10 && Array.from({length:10},(_,i)=>String(i+1).padStart(2,'0')).every(id=>casterCounts.get(id)?.length===7 && new Set(casterCounts.get(id)).size===7));
      console.log('Caster inventory:', Object.fromEntries(casterCounts));
      const refs = new Set(fasteners.map(n=>n.mesh));
      pass('691 recovered fasteners use shared geometry', fasteners.length===691 && refs.size===5, `found ${fasteners.length} nodes / ${refs.size} definitions`);
      pass('36 recovered hurricane ties', meshNodes.filter(n=>n.extras?.vth_category==='VTH_ROOF_HURRICANE_TIES').length===36);
      pass('Recovered connection metadata', meshNodes.filter(n=>n.extras?.vth_category).length===727 && meshNodes.filter(n=>n.extras?.vth_category).every(n=>n.extras.connection_family && n.extras.publication_status));
      const sill = meshNodes.filter(n=>n.extras?.original_object==='04-0001-001.10567');
      pass('Window rough sill included once', sill.length===1 && sill[0].extras.structural_category==='03 Exterior walls');
      console.log(`\nGLB: ${(bytes.length/1048576).toFixed(2)} MiB | ${meshNodes.length} mesh nodes | ${meshes.length} geometry definitions`);
      console.log('Export categories:', categoryCounts);
    } catch (error) {
      pass('GLB JSON parsing', false, error.message);
    }
  }
}
console.log('\nVtH public-release static audit');
for (const {label, ok, detail} of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
}
console.log(`\n${checks.filter(x=>x.ok).length}/${checks.length} checks passed.`);
if (problems.length) {
  console.error('Release audit failed. Preserve the previous working deployment.');
  process.exitCode = 1;
} else {
  console.log('Static audit passed. Browser, performance, and production-build testing remain necessary.');
}
