/**
 * Colour checks for the palette editor and theme picker (research D CU-22/23, IA-16): WCAG contrast ratios,
 * colour-vision-deficiency simulation (Machado, Oliveira & Fernandes 2009, severity 1) and CIE76 ΔE between
 * simulated colours, so palettes can be checked for adjacent pairs that collapse for colour-blind readers.
 *
 * @packageDocumentation
 */
import { lab, rgb } from 'd3-color';

/** WCAG relative luminance of a CSS colour (0..1). */
export function luminance(color: string): number {
  const c = rgb(color);
  const ch = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
}

/** WCAG contrast ratio between two colours (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Colour-vision deficiency types. */
export type CvdType = 'protanopia' | 'deuteranopia' | 'tritanopia';

const MACHADO: Record<CvdType, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

/** Simulates how a colour appears with a colour-vision deficiency (linear-RGB matrix, severity 1). */
export function simulateCvd(color: string, type: CvdType): string {
  const c = rgb(color);
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const gam = (v: number): number => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  };
  const m = MACHADO[type];
  const r = lin(c.r);
  const g = lin(c.g);
  const b = lin(c.b);
  const at = (i: number): number => m[i] as number;
  return rgb(gam(at(0) * r + at(1) * g + at(2) * b), gam(at(3) * r + at(4) * g + at(5) * b), gam(at(6) * r + at(7) * g + at(8) * b)).formatHex();
}

/** CIE76 ΔE between two colours. */
export function deltaE(a: string, b: string): number {
  const x = lab(a);
  const y = lab(b);
  return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
}

/** One palette warning. */
export interface PaletteIssue {
  kind: 'contrast' | 'cvd' | 'invalid';
  /** Palette index (for `cvd`: the first of the adjacent pair). */
  index: number;
  message: string;
}

/**
 * Checks a categorical palette against a background: every colour must reach 3:1 contrast with it (marks, IA-16)
 * and adjacent pairs must stay ≥ `minDeltaE` apart under each CVD simulation (CU-22).
 */
export function paletteIssues(colors: readonly string[], background: string, minDeltaE = 10): PaletteIssue[] {
  const out: PaletteIssue[] = [];
  colors.forEach((c, i) => {
    if (Number.isNaN(rgb(c).r)) {
      out.push({ kind: 'invalid', index: i, message: `Colour ${i + 1} (${c}) is not a valid colour` });
      return;
    }
    const cr = contrastRatio(c, background);
    if (cr < 3) out.push({ kind: 'contrast', index: i, message: `Colour ${i + 1} has ${cr.toFixed(2)}:1 contrast with the background (needs 3:1)` });
  });
  for (let i = 0; i + 1 < colors.length; i++) {
    const a = colors[i] as string;
    const b = colors[i + 1] as string;
    if (Number.isNaN(rgb(a).r) || Number.isNaN(rgb(b).r)) continue;
    for (const t of ['protanopia', 'deuteranopia', 'tritanopia'] as const) {
      const d = deltaE(simulateCvd(a, t), simulateCvd(b, t));
      if (d < minDeltaE) {
        out.push({ kind: 'cvd', index: i, message: `Colours ${i + 1} and ${i + 2} look alike with ${t} (ΔE ${d.toFixed(1)})` });
        break;
      }
    }
  }
  return out;
}

/** Parses a pasted list of hex colours (comma, space or newline separated). */
export function parseColorList(text: string): string[] {
  return (text.match(/#?[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) ?? []).map((c) => (c.startsWith('#') ? c : `#${c}`).toUpperCase());
}
