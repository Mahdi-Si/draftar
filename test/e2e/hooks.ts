import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { browser } from '@wdio/globals';
import { obsidianPage } from 'wdio-obsidian-service';

const FIXTURES = path.resolve('test/vault');

/** Runs around every spec file, through `mochaOpts.require`. */
export const mochaHooks = {
  /** Keeps the page focused. The window of another run can take the focus, and then Obsidian saves the note and closes its lists. */
  async beforeAll(): Promise<void> {
    await browser.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  },

  /** A spec that edits a note on purpose must edit a note that it created, or undo its edit. */
  async afterAll(): Promise<void> {
    // Obsidian delays the save after an edit, so an unwanted edit may still be only in memory.
    await browser.executeObsidian(async ({ app, obsidian }) => {
      const views: InstanceType<typeof obsidian.TextFileView>[] = [];
      app.workspace.iterateAllLeaves(({ view }) => {
        if (view instanceof obsidian.TextFileView) views.push(view);
      });
      await Promise.all(views.map((view) => view.save()));
    });

    const vault = obsidianPage.getVaultPath();
    const entries = await readdir(FIXTURES, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      const file = path.relative(FIXTURES, path.join(entry.parentPath, entry.name));
      if (!entry.isFile() || file.startsWith('.obsidian')) continue;
      const [before, after] = await Promise.all([FIXTURES, vault].map((dir) => readFile(path.join(dir, file))));
      // The error then shows what changed. Latin-1 keeps every byte apart.
      assert.deepEqual({ file, text: after!.toString('latin1') }, { file, text: before!.toString('latin1') });
    }
  },
};
