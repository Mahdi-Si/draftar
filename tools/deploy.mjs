import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const vault = (await readFile('.vault-path', 'utf8')).trim();
const config = path.join(vault, '.obsidian');
await stat(config); // A wrong path must fail here, not create a new folder tree.

const target = path.join(config, 'plugins', 'draftar');
await mkdir(target, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) {
  await copyFile(file, path.join(target, file));
}
console.log(`Copied the plugin to ${target}`);
