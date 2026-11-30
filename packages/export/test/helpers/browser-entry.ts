/**
 * Browser test bundle entry: the package API plus fixtures on `window.CM`. Fonts are served from `/fonts/`.
 */
import * as api from '../../src/index.js';
import { toBase64 } from '../../src/util.js';
import * as fixtures from '../fixtures.js';

api.setFontAssetLoader(async (name) => {
  const res = await fetch(`/fonts/${name}`);
  if (!res.ok) throw new Error(`font ${name}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
});

(globalThis as unknown as { CM: unknown }).CM = { ...api, fixtures, toBase64 };
