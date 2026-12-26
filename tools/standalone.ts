import { build } from 'vite';
import { writeFileSync } from 'node:fs';

/** Packs the whole game into play.html, which runs by double-clicking it: no server, nothing to install. */
const result = await build({ logLevel: 'warn', build: { write: false, assetsInlineLimit: 1e9, cssCodeSplit: false } });
const out = (Array.isArray(result) ? result : [result as any]).flatMap((r: any) => r.output) as any[];
const js = out.find((f) => f.type === 'chunk' && f.isEntry).code as string;
const css = out.filter((f) => f.fileName.endsWith('.css')).map((f) => String(f.source)).join('\n');
let html = String(out.find((f) => f.fileName === 'index.html').source);
html = html.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`);
html = html.replace('</body>', () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`);
writeFileSync('play.html', html);
console.log(`play.html written, ${(html.length / 1e6).toFixed(1)} MB`);
