import { browser } from '@wdio/globals';

/** Lets the main process of Obsidian see a computer with a free core, or with none, whatever else runs. Without a state, it sees the real one. */
export const seeProcessor = (state?: 'free' | 'full') =>
  browser.executeObsidian((_, state) => {
    const { remote } = window.require('electron') as typeof import('electron');
    const change = remote.require('node:vm').runInThisContext(`(os, state) => {
      const real = os.cpus.real ?? os.cpus;
      const see = () => real().map((core) => ({ ...core, times: { ...core.times, idle: state === 'free' ? Date.now() * 100 : 0 } }));
      os.cpus = state ? see : real;
      os.cpus.real = real;
    }`) as (os: unknown, state?: string) => void;
    change(remote.require('node:os'), state);
  }, state);
