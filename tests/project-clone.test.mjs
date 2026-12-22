import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('clones app-managed files and settings without copying exports', async () => {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'shorts-composer-clone-'));
  try {
    const output = execFileSync(process.execPath, [fileURLToPath(new URL('./helpers/clone-fixture.mjs', import.meta.url)), temporaryDirectory], { encoding: 'utf8' });
    assert.match(output, /clone verified/);
  } finally {
    if (path.dirname(temporaryDirectory) === os.tmpdir() && path.basename(temporaryDirectory).startsWith('shorts-composer-clone-')) {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
});
