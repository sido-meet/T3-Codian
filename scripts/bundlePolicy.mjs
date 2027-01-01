// ADR-0007: the knowledge-workspace scope adds Context Pack, retrieval, edit
// approval, and bundled SKILL.md content. The original MVP 200 KiB gate is
// superseded by a documented 256 KiB gate; ADR-0009 raises it to 288 KiB for
// the Issue #68-#77 UI interaction polish without adding dependencies. It
// remains a hard build failure.
export const MAX_BUNDLE_BYTES = 288 * 1024;
export const BUNDLE_WARN_BYTES = Math.floor(MAX_BUNDLE_BYTES * 0.9);
export const BUNDLE_ALERT_BYTES = Math.floor(MAX_BUNDLE_BYTES * 0.95);

/**
 * @param {number} sizeBytes
 * @returns {'normal' | 'warn' | 'alert' | 'fail'}
 */
export function classifyBundleSize(sizeBytes) {
  if (sizeBytes >= MAX_BUNDLE_BYTES) return 'fail';
  if (sizeBytes >= BUNDLE_ALERT_BYTES) return 'alert';
  if (sizeBytes >= BUNDLE_WARN_BYTES) return 'warn';
  return 'normal';
}

/**
 * Return the largest inputs for the main output in stable size order.
 * @param {{ outputs?: Record<string, { inputs?: Record<string, { bytesInOutput?: number }> }> }} metafile
 * @param {string} outputName
 * @returns {Array<{ path: string, bytes: number }>}
 */
export function summarizeBundleInputs(metafile, outputName = 'main.js') {
  const output = Object.entries(metafile.outputs ?? {})
    .find(([path]) => path.endsWith(outputName))?.[1];
  return Object.entries(output?.inputs ?? {})
    .map(([path, input]) => ({ path, bytes: input.bytesInOutput ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));
}

/**
 * Pure compliance policy for the built plugin bundle.
 * Returns one message per violation; an empty array means the bundle is compliant.
 *
 * @param {{ bundleText: string, sizeBytes: number, manifestVersion: string, packageVersion: string, releaseTag?: string }} input
 * @returns {string[]}
 */
export function collectBundleViolations({ bundleText, sizeBytes, manifestVersion, packageVersion, releaseTag }) {
  const violations = [];

  if (sizeBytes >= MAX_BUNDLE_BYTES) {
    violations.push(
      `main.js is ${sizeBytes} bytes, which is not below the ${MAX_BUNDLE_BYTES} byte limit.`,
    );
  }

  if (!/require\(\s*["']obsidian["']\s*\)/.test(bundleText)) {
    violations.push(
      'main.js does not reference obsidian as an external module; it must not be bundled.',
    );
  }

  if (manifestVersion !== packageVersion) {
    violations.push(
      `version mismatch: manifest.json is ${manifestVersion} but package.json is ${packageVersion}.`,
    );
  }

  if (releaseTag !== undefined && (releaseTag !== manifestVersion || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(releaseTag))) {
    violations.push(`release tag "${releaseTag}" must match the manifest version "${manifestVersion}" in x.y.z format.`);
  }

  return violations;
}

