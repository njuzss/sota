import { readFile, writeFile, mkdir } from 'node:fs/promises';
const here = new URL('./', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('.openai/hosting.json', here), 'utf8'));
if (!manifest.capabilities.includes('mcp')) throw Error('Site must expose the research tools');
const assets = {};
for (const [name, type] of Object.entries({
  'index.html': 'text/html',
  'ui.js': 'text/javascript',
  'style.css': 'text/css',
  'research.js': 'text/javascript',
  'illustration.js': 'text/javascript',
})) {
  let body = await readFile(new URL('../web/' + name, here), 'utf8');
  if (name === 'index.html')
    body = body.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-site="private">');
  assets[name === 'index.html' ? '/' : '/' + name] = { body, type };
}
const source = await readFile(new URL('worker.mjs', here), 'utf8');
const output =
  source +
  '\nconst files = ' +
  JSON.stringify(assets) +
  ';\nexport default { fetch(request, env) { return serveSite(request, env, files); } };\n';
await mkdir(new URL('dist/server/', here), { recursive: true });
await writeFile(new URL('dist/server/index.js', here), output);
if (manifest.project_id) {
  await mkdir(new URL('dist/.openai/', here), { recursive: true });
  await writeFile(new URL('dist/.openai/hosting.json', here), JSON.stringify(manifest, null, 2));
}
console.log(
  manifest.project_id
    ? 'Private Site Worker built'
    : 'Preview build complete. Native Sites registration is pending.',
);
