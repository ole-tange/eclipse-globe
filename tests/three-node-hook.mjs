// Lets Node resolve the bare specifier 'three' to vendor/three.module.js (as the page's import map does).
// Usage in a test:  await import('./three-node-hook.mjs');  then dynamic-import modules that use 'three'.
import { register } from 'node:module';
const url = new URL('../vendor/three.module.js', import.meta.url).href;
const addons = new URL('../vendor/addons/', import.meta.url).href;   // 'three/addons/…' (task 6: fat lines)
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, n) {
    if (s === 'three') return { url: ${JSON.stringify(url)}, shortCircuit: true };
    if (s.startsWith('three/addons/')) return { url: ${JSON.stringify(addons)} + s.slice(13), shortCircuit: true };
    return n(s, c); }`));
