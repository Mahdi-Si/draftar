import { config as base } from './wdio.conf.mts';

export const config: WebdriverIO.Config = {
  ...base,
  specs: ['./test/e2e/*budget.e2e.ts'],
  exclude: [],
  maxInstances: 1,
};
