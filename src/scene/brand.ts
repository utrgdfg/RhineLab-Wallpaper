// Folia-RhineLab terminal mark presets & renderer.
// Default preset is an original geometric mark; the optional official fan mark
// is isolated in ./brand-official-fan.ts and never enabled by default.
import { OFFICIAL_FAN_MARK } from "@local-mark";

export type LogoPreset = "default" | "original";

export interface LogoConfig {
  preset: LogoPreset;
}

// Original default oscilloscope / twin hexagon mark.
export const bootMarkContour = "M55 12H255L297 72L255 132H55L13 72Z";
const DEFAULT_PATHS =
  '<path d="' +
  bootMarkContour +
  '" fill="none" stroke="currentColor" stroke-width="17"/><path d="M117 57v30M146 40v64M175 29v86M204 56v33" stroke="currentColor" stroke-width="15"/>';

export const labelMarkSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 145" color="#161711">' +
  DEFAULT_PATHS +
  "</svg>";
export const logo =
  '<svg viewBox="0 0 310 185" aria-label="Folia RhineLab" role="img">' +
  DEFAULT_PATHS +
  '<text x="155" y="175" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" letter-spacing="21">RHINE·LAB</text></svg>';

export const HAS_OFFICIAL_FAN_MARK = Boolean(OFFICIAL_FAN_MARK);

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function resolveLogoPreset(preset: unknown): LogoPreset {
  if (preset === "original") return OFFICIAL_FAN_MARK ? "original" : "default";
  return "default";
}

export function renderBrandMarkMarkup(
  config: LogoConfig,
  options: { withCaption?: boolean; ariaLabel?: string } = {},
): string {
  const effective = resolveLogoPreset(config.preset);
  const label = escapeAttr(options.ariaLabel || "Folia RhineLab");
  const withCaption = options.withCaption !== false;
  const innerPaths =
    effective === "original" && OFFICIAL_FAN_MARK
      ? OFFICIAL_FAN_MARK.staticPaths
      : DEFAULT_PATHS;
  const vb = withCaption ? "0 0 310 185" : "0 0 310 145";
  const caption = withCaption
    ? '<text x="155" y="175" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="700" letter-spacing="21">RHINE·LAB</text>'
    : "";
  return `<svg viewBox="${vb}" aria-label="${label}" role="img">${innerPaths}${caption}</svg>`;
}

export function renderLabelMarkDataUrl(config: LogoConfig): string {
  const effective = resolveLogoPreset(config.preset);
  const innerPaths =
    effective === "original" && OFFICIAL_FAN_MARK
      ? OFFICIAL_FAN_MARK.staticPaths
      : DEFAULT_PATHS;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 145" width="310" height="145" color="#161711">${innerPaths}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
