import { describe, expect, it } from 'vitest';
import { runInNewContext } from 'node:vm';
import { sharePropertyKeys } from '../scripts/share-property-keys.mjs';
import {
  BUNDLE_ALERT_BYTES,
  BUNDLE_WARN_BYTES,
  classifyBundleSize,
  collectBundleViolations,
  MAX_BUNDLE_BYTES,
  summarizeBundleInputs,
} from '../scripts/bundlePolicy.mjs';
import { privateBundleProperties } from '../scripts/private-view-properties.mjs';

const compliantBundle = 'var obsidian = require("obsidian");';

it('shares repeated static keys without renaming host or wire properties, losing strict mode or changing receivers', () => {
  const body = `"use strict";const host = {
    threadIdentity: 'id',
    getActiveThread() { return this.threadIdentity }
  };
  const read = ($0, $1) => [$0.getActiveThread(), $0?.getActiveThread(), $1?.getActiveThread(),
    $0.threadIdentity, $0?.threadIdentity, $0["threadIdentity"], "host.threadIdentity"];
  const data = JSON.stringify({ threadIdentity: host.threadIdentity });
  [read(host), host.getActiveThread(), data, (function(){return this===undefined})()]`;
  const packed = sharePropertyKeys(body);
  expect(packed.length).toBeLessThan(body.length);
  expect(runInNewContext(packed)).toEqual(runInNewContext(body));
  expect(sharePropertyKeys(body)).toBe(packed);
});

it('keeps literal source, directives, short properties and one-off access byte-identical', () => {
  const body = '"use strict";const s="x.name x.name x.name"; function f(x){return x.a + x.extraordinaryName + s}';
  expect(sharePropertyKeys(body)).toBe(body);
});

it('preserves optional chain short circuits, assignments, nested reads and private names', () => {
  const body = `class Example {
    #threadIdentity = 2;
    get() {return this.#threadIdentity}
  }
  const a = {threadIdentity: {threadIdentity: 1}}, b = null;
  a.threadIdentity.threadIdentity++;
  [a.threadIdentity.threadIdentity, b?.threadIdentity.threadIdentity, new Example().get()]`;
  const packed = sharePropertyKeys(body);
  expect(packed.length).toBeLessThan(body.length);
  expect(runInNewContext(packed)).toEqual(runInNewContext(body));
});

it('allocates short collision-free names to frequently accessed private fields', () => {
  const fields = Array.from({ length: 80 }, (_, index) => 'private field' + index + ' = 0;');
  const { mangleCache } = privateBundleProperties([
    `class RpcBackend {
       ${fields.join('\n')}
       private hotValue = 1;
       read() { return this.hotValue + this.hotValue + this._0 + this._a + this._v0; }
     }`,
  ]);
  const aliases = Object.values(mangleCache);
  expect(new Set(aliases).size).toBe(81);
  expect(aliases.every(key => /^_\w+$/.test(key) && !['_0', '_a', '_v0'].includes(key))).toBe(true);
  expect(mangleCache.hotValue.length).toBeLessThan(mangleCache.field79.length);
});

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
  const options = privateBundleProperties([view, 'const result = event.sharedName;']);
  expect(Object.keys(options.mangleCache).sort()).toEqual(['renderToolbar', 'toolbarButton']);
  expect(options.mangleProps.test('toolbarButton')).toBe(true);
  for (const name of ['toolbarButtonHost', 'onOpen', 'sharedName', 'serializedName', 'quotedField', 'containerEl']) {
    expect(options.mangleProps.test(name)).toBe(false);
  }
});

it('keeps backend protocol names, unrelated owners, inherited names and computed accesses out of the cache', () => {
  const options = privateBundleProperties([
    `class RpcBackend {
       private dispatchCommand() { this.checkSession(); }
       private checkSession() {}
       private sharedState = 0;
       private stringLookup = 1;
       private crossOwner = 2;
       private latestRunId = '';
       public manageThread() {
         this.dispatchCommand();
         return { latestRunId: this.latestRunId, other: this['stringLookup'] };
       }
     }
     class Other { method() { return this.crossOwner; } }`,
    `class ObsidianT3CodeView extends ItemView {
       private sharedState = 0;
       private renderToolbar() { this._v0(); }
       onOpen() { this.renderToolbar(); }
     }`,
    `class T3BackendManager {
       private computeIdentity() {}
       private withExternalReader() {}
     }`,
    `const read = service.withExternalReader; class External { private leaveAlone() {} }`,
  ]);
  expect(Object.keys(options.mangleCache).sort()).toEqual(['checkSession', 'computeIdentity', 'dispatchCommand', 'renderToolbar']);
  expect(new Set(Object.values(options.mangleCache)).size).toBe(4);
  expect(Object.values(options.mangleCache)).not.toContain('_v0');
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
  it('classifies bundle headroom before the hard failure boundary', () => {
    expect(BUNDLE_WARN_BYTES).toBe(Math.floor(MAX_BUNDLE_BYTES * 0.9));
    expect(BUNDLE_ALERT_BYTES).toBe(Math.floor(MAX_BUNDLE_BYTES * 0.95));
    expect(classifyBundleSize(BUNDLE_WARN_BYTES - 1)).toBe('normal');
    expect(classifyBundleSize(BUNDLE_WARN_BYTES)).toBe('warn');
    expect(classifyBundleSize(BUNDLE_ALERT_BYTES)).toBe('alert');
    expect(classifyBundleSize(MAX_BUNDLE_BYTES)).toBe('fail');
  });

  it('summarizes the main output inputs by contribution and keeps ties stable', () => {
    expect(summarizeBundleInputs({
      outputs: {
        'other.js': { inputs: { 'other.ts': { bytesInOutput: 999 } } },
        'main.js': {
          inputs: {
            'src/z.ts': { bytesInOutput: 12 },
            'src/a.ts': { bytesInOutput: 12 },
            'src/b.ts': { bytesInOutput: 20 },
          },
        },
      },
    })).toEqual([
      { path: 'src/b.ts', bytes: 20 },
      { path: 'src/a.ts', bytes: 12 },
      { path: 'src/z.ts', bytes: 12 },
    ]);
  });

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
