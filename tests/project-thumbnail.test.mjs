import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getThumbnailPath } from '../src/lib/projects.ts';

test('project thumbnail comes from the first image in the source thumbnail folder', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'shorts-thumbnail-'));
  const previousRoot = process.env.SHORTS_SOURCE_ROOT;
  try {
    const sourceRoot = path.join(base, 'source');
    const sourceFolder = path.join(sourceRoot, 'Hatton Garden', 'thumbnail');
    const managedFolder = path.join(base, 'managed');
    await mkdir(sourceFolder, { recursive: true });
    await mkdir(path.join(managedFolder, 'Thumbnail'), { recursive: true });
    await writeFile(path.join(sourceFolder, 'notes.txt'), 'not an image');
    await writeFile(path.join(sourceFolder, 'b.jpeg'), 'image b');
    await writeFile(path.join(sourceFolder, 'a.png'), 'image a');
    await writeFile(path.join(managedFolder, 'Thumbnail', 'old.jpg'), 'stale image');
    process.env.SHORTS_SOURCE_ROOT = sourceRoot;

    const project = { name: 'Hatton Garden', folderPath: managedFolder };
    assert.equal(getThumbnailPath(project), path.join(sourceFolder, 'a.png'));
    await rm(path.join(sourceFolder, 'a.png'));
    await rm(path.join(sourceFolder, 'b.jpeg'));
    assert.equal(getThumbnailPath(project), null);
  } finally {
    if (previousRoot === undefined) delete process.env.SHORTS_SOURCE_ROOT;
    else process.env.SHORTS_SOURCE_ROOT = previousRoot;
    await rm(base, { recursive: true, force: true });
  }
});
