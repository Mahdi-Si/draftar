import path from 'node:path';

const vault = path.resolve('test/vault');

export const config: WebdriverIO.Config = {
  runner: 'local',
  framework: 'mocha',
  specs: ['./test/e2e/*.e2e.ts'],
  exclude: ['./test/e2e/*budget.e2e.ts'],
  maxInstances: 4,
  capabilities: [
    {
      browserName: 'obsidian',
      browserVersion: '1.16.2',
      'wdio:obsidianOptions': { installerVersion: '1.16.2', plugins: ['.'], vault },
    },
  ],
  services: ['obsidian'],
  reporters: ['obsidian'],
  cacheDir: path.resolve(process.env['OBSIDIAN_CACHE'] ?? '.obsidian-cache'),
  mochaOpts: {
    ui: 'bdd',
    timeout: 60_000,
    require: ['./test/e2e/hooks.ts'],
  },
  logLevel: 'warn',
};
