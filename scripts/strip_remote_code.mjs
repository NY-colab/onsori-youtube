// Chrome Web Store MV3 review flags any CDN script URL left in the vendored bundles, even
// when the extension always passes package-local paths. Replace the upstream CDN defaults
// with package-local paths so every executable file is resolved inside the extension.
// Run by scripts/build_browser.mjs after vendoring; safe to run again on patched files.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const vendor=path.join(root,'extension/vendor');

const patches=[
  // tesseract.js default workerPath -> worker.min.js beside this ESM bundle.
  ['tesseract/tesseract.esm.min.js',/`https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js@v\$\{\w+\}\/dist\/worker\.min\.js`/g,'new URL("./worker.min.js",import.meta.url).href'],
  // tesseract.js-core default corePath -> folder of worker.min.js (importScripts resolves from the worker URL).
  ['tesseract/worker.min.js',/"https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js-core@v"\.concat\(\w+\.substring\(1\)\)/g,'"./"'],
  // tesseract default langPath -> package folder (the extension always passes the pinned tessdata URL).
  ['tesseract/worker.min.js',/"https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract\.js-data\/"\.concat\(\w+,\w+\?"\/4\.0\.0_best_int":"\/4\.0\.0"\)/g,'"./"'],
  // transformers.js default ONNX Runtime wasmPaths -> folder of this bundle.
  ['transformers/transformers.min.js',/`https:\/\/cdn\.jsdelivr\.net\/npm\/@huggingface\/transformers@\$\{[\w.]+\}\/dist\/`/g,'new URL("./",import.meta.url).href'],
];

const touched=new Set();
for(const [relative,pattern,replacement] of patches){
  const file=path.join(vendor,relative);
  const text=await fs.readFile(file,'utf8');
  const next=text.replace(pattern,replacement);
  if(next!==text){await fs.writeFile(file,next,'utf8');touched.add(relative);}
}

// Fail the build if any CDN script host is still referenced from executable vendor code.
const CDN=/https?:\/\/(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|esm\.sh|cdn\.skypack\.dev)/;
async function* walk(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){const full=path.join(dir,entry.name);if(entry.isDirectory())yield* walk(full);else yield full;}}
const leftovers=[];
for await(const file of walk(vendor)){if(!/\.(m?js)$/.test(file))continue;if(CDN.test(await fs.readFile(file,'utf8')))leftovers.push(path.relative(vendor,file));}
if(leftovers.length)throw new Error('Remote CDN code reference left in: '+leftovers.join(', '));

// Keep build-manifest.json hashes in step with the patched files.
const manifestPath=path.join(vendor,'build-manifest.json');
const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
for(const entry of manifest.files){const bytes=await fs.readFile(path.join(vendor,entry.path));entry.size=bytes.length;entry.sha256=createHash('sha256').update(bytes).digest('hex');}
manifest.remote_code_stripped=true;
await fs.writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
console.log(touched.size?'Stripped CDN defaults from: '+[...touched].join(', '):'No CDN defaults left to strip.');
