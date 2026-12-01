/**
 * Visual-regression harness page: renders every gallery chart (see gallery.ts) as the chart engine's SVG, one
 * `<figure data-name>` per chart, at `?theme=light|dark&size=regular|small`. Deterministic: bundled Inter variable
 * font (awaited before `window.__visual.ready`), no animation, fixed sizes, the engine's stable ids.
 */
import '@fontsource-variable/inter';
import { compileChart, coreRegistry, renderSvgString } from '@chartmaker/chart-engine';
import { VISUAL_GALLERY, typesOf } from './gallery';

/** Harness sizes: `regular` = the engine's snapshot size, `small` = a dashboard tile. Presets scale from native. */
export const SIZES = { regular: [480, 300], small: [320, 200] } as const;

declare global {
  interface Window {
    __visual?: {
      ready: boolean;
      names: string[];
      registryTypes: string[];
      coveredTypes: string[];
      errors: string[];
    };
  }
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  const size = params.get('size') === 'small' ? 'small' : 'regular';
  const only = params.get('only');
  document.documentElement.dataset['theme'] = theme;
  document.body.style.background = theme === 'dark' ? '#0f1115' : '#ffffff';
  const host = document.getElementById('charts')!;
  const errors: string[] = [];
  for (const e of VISUAL_GALLERY) {
    if (only && e.name !== only) continue;
    const [w, h] = e.size
      ? size === 'regular'
        ? e.size
        : [Math.round(e.size[0] * 0.6), Math.round(e.size[1] * 0.6)]
      : SIZES[size];
    const fig = document.createElement('figure');
    fig.dataset['name'] = `${e.group}-${e.name}`;
    fig.style.width = `${w}px`;
    fig.style.height = `${h}px`;
    try {
      const { scene, diagnostics } = compileChart(e.spec, e.data, {
        width: w,
        height: h,
        theme,
        instanceId: `${e.group}-${e.name}`,
      });
      for (const d of diagnostics) if (d.level === 'error') errors.push(`${e.name}: ${d.message}`);
      fig.innerHTML = renderSvgString(scene);
    } catch (err) {
      errors.push(`${e.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
    host.appendChild(fig);
  }
  // Fonts: wait for the variable Inter faces the SVG text uses.
  await Promise.all([
    document.fonts.load('400 13px "Inter Variable"'),
    document.fonts.load('600 13px "Inter Variable"'),
    document.fonts.load('italic 400 13px "Inter Variable"'),
  ]);
  await document.fonts.ready;
  window.__visual = {
    ready: true,
    names: VISUAL_GALLERY.map((e) => `${e.group}-${e.name}`),
    registryTypes: coreRegistry.list().map((p) => p.id),
    coveredTypes: [...new Set(VISUAL_GALLERY.flatMap(typesOf))],
    errors,
  };
}

void main();
