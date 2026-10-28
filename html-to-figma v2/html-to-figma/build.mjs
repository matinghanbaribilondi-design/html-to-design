import { build } from 'esbuild';
import fs from 'node:fs';

async function run() {
  await build({
    entryPoints: ['src/main/code.ts'],
    bundle: true,
    outfile: 'dist/code.js',
    target: 'es2017',
    format: 'iife',
    logLevel: 'warning',
  });
  const ui = await build({
    entryPoints: ['src/ui/main.ts'],
    bundle: true,
    write: false,
    target: 'es2019',
    format: 'iife',
    logLevel: 'warning',
  });
  const js = ui.outputFiles[0].text.replace(/<\/script>/g, '<\\/script>');
  const tpl = fs.readFileSync('src/ui/ui.template.html', 'utf8');
  fs.mkdirSync('dist', { recursive: true });
  fs.writeFileSync('dist/ui.html', tpl.replace('<!--INJECT_SCRIPT-->', () => `<script>${js}</script>`));
  console.log('Built dist/code.js and dist/ui.html');
}

await run();
if (process.argv.includes('--watch')) {
  let t;
  fs.watch('src', { recursive: true }, () => {
    clearTimeout(t);
    t = setTimeout(() => run().catch((e) => console.error(e.message)), 150);
  });
  console.log('Watching src/ ...');
}
