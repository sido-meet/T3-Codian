import { describe, expect, it } from 'vitest';
import { collectBundleViolations, MAX_BUNDLE_BYTES } from '../scripts/bundlePolicy.mjs';
import { privateViewProperties } from '../scripts/private-view-properties.mjs';

const compliantBundle = 'var obsidian = require("obsidian");';

it('only shortens exclusive private view properties, keeping host, dynamic and wire keys intact', () => {
  const view = `
    class ObsidianT3CodeView extends ItemView {
      private readonly toolbarButton = this.containerEl;
      private quotedField = 1;
      private serializedName = '';
      private sharedName = '';
      private renderToolbar() { this.toolbarButton.focus(); }
      onOpen() {
        this.renderToolbar();
        return [this['quotedField'], { serializedName: this.serializedName }, this.sharedName];
      }
    }
  `;
  const options = privateViewProperties(view, 'const result = event.sharedName;');
  expect(Object.keys(options.mangleCache).sort()).toEqual(['renderToolbar', 'toolbarButton']);
  expect(options.mangleProps.test('toolbarButton')).toBe(true);
  for (const name of ['toolbarButtonHost', 'onOpen', 'sharedName', 'serializedName', 'quotedField', 'containerEl']) {
    expect(options.mangleProps.test(name)).toBe(false);
  }
});

const check = (overrides: Partial<Parameters<typeof collectBundleViolations>[0]> = {}) =>
  collectBundleViolations({
    bundleText: compliantBundle,
    sizeBytes: 1024,
    manifestVersion: '0.1.0',
    packageVersion: '0.1.0',
    ...overrides,
  });

describe('bundle compliance policy', () => {
  it('accepts a compliant bundle', () => {
    expect(check()).toEqual([]);
  });

  it('rejects a bundle at or above the size limit', () => {
    expect(check({ sizeBytes: MAX_BUNDLE_BYTES })).toContainEqual(
      expect.stringContaining('byte limit'),
    );
  });

  it('rejects a bundle that inlined the obsidian runtime', () => {
    expect(check({ bundleText: 'var App = function () {};' })).toContainEqual(
      expect.stringContaining('external module'),
    );
  });

  it('rejects a manifest and package version mismatch', () => {
    expect(check({ manifestVersion: '0.1.0', packageVersion: '0.2.0' })).toContainEqual(
      expect.stringContaining('version mismatch'),
    );
  });

  it('accepts the exact manifest version as a release tag', () => {
    expect(check({ releaseTag: '0.1.0' })).toEqual([]);
  });

  it.each(['v0.1.0', '0.2.0', '0.1.0-beta.1'])('rejects release tag %s', releaseTag => {
    expect(check({ releaseTag })).toContainEqual(expect.stringContaining('release tag'));
  });

  it('rejects a matching release tag when the version is not x.y.z', () => {
    expect(check({ manifestVersion: '0.1.0-beta.1', packageVersion: '0.1.0-beta.1', releaseTag: '0.1.0-beta.1' }))
      .toContainEqual(expect.stringContaining('release tag'));
  });

  it('reports every violation at once', () => {
    expect(
      check({
        bundleText: 'var App = function () {};',
        sizeBytes: MAX_BUNDLE_BYTES + 1,
        manifestVersion: '0.1.0',
        packageVersion: '0.2.0',
      }),
    ).toHaveLength(3);
  });
});
