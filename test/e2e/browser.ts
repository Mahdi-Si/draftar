import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PROGRAMS = [
  process.env['CHROME_PATH'],
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

type Values = Record<string, unknown>;
interface Message {
  id?: number;
  method?: string;
  params?: Values;
  result?: Values;
  error?: { message: string };
  sessionId?: string;
}

/** A normal browser with an empty profile, driven through its own debugging protocol. */
export interface Chrome {
  open(url: string, options?: { dark?: boolean; script?: boolean }): Promise<Tab>;
  /** Ends the browser. Returns its log of the network, which also has the names that it asked a name server for. */
  close(): Promise<string>;
}

export interface Tab {
  /** Every address that the page or one of its frames asked for, without those that the content policy blocked. */
  readonly requests: ReadonlyMap<string, string>;
  /** Every address that the page or one of its frames began to go to, also when the content policy then blocked it. */
  readonly visits: readonly string[];
  /** Runs code in the page and returns its value. */
  run<T>(code: string): Promise<T>;
  /** Waits until the code gives a true value. */
  until(code: string, ms?: number): Promise<void>;
  /** Sends a real click or drag, which also reaches the frames inside the page. */
  mouse(from: [x: number, y: number], to?: [x: number, y: number]): Promise<void>;
  send(method: string, params?: Values): Promise<Values>;
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startChrome(): Promise<Chrome> {
  const program = PROGRAMS.find((file) => file && existsSync(file));
  if (!program) throw new Error('This test needs Chrome or Edge. Set CHROME_PATH to its program file.');
  const profile = await mkdtemp(path.join(tmpdir(), 'draftar-chrome-'));
  const child = spawn(program, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-background-networking',
    `--log-net-log=${path.join(profile, 'net.json')}`,
    '--window-size=1000,900',
    'about:blank',
  ]);
  const ended = new Promise((resolve) => child.once('exit', resolve));
  let place = '';
  for (let i = 0; i < 100 && !place; i++) {
    await sleep(100);
    place = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
  }
  const [port, address] = place.split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });

  let count = 0;
  const waiting = new Map<number, (message: Message) => void>();
  const listeners = new Set<(message: Message) => void>();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data)) as Message;
    if (message.id === undefined) for (const listener of listeners) listener(message);
    else waiting.get(message.id)?.(message);
  };
  const send = async (method: string, params: Values = {}, sessionId?: string): Promise<Values> => {
    const id = ++count;
    const reply = await new Promise<Message>((resolve) => {
      waiting.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
    waiting.delete(id);
    if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
    return reply.result!;
  };

  return {
    async open(url, { dark = false, script = true } = {}) {
      // Frames of two tabs can share a process, but those of two profiles cannot.
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const sessions = new Set([sessionId as string]);
      const requests = new Map<string, string>();
      const visits: string[] = [];
      const watch = (id: string) =>
        Promise.all([
          send('Network.enable', {}, id),
          // A worker has no pages.
          send('Page.enable', {}, id).catch(() => {}),
          send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, id),
        ]);
      const listener = ({ method, params, sessionId: from }: Message) => {
        if (!sessions.has(from!)) return;
        const id = params?.['requestId'] as string;
        if (method === 'Network.requestWillBeSent') requests.set(id, (params!['request'] as { url: string }).url);
        if (method === 'Page.frameStartedNavigating') visits.push(params!['url'] as string);
        if (method === 'Network.loadingFailed' && params!['blockedReason'] === 'csp') requests.delete(id);
        if (method !== 'Target.attachedToTarget') return;
        // Chrome gives a sandboxed frame or a worker a session of its own.
        const child = params!['sessionId'] as string;
        sessions.add(child);
        void watch(child)
          .catch(() => {})
          .then(() => send('Runtime.runIfWaitingForDebugger', {}, child))
          .catch(() => {});
      };
      listeners.add(listener);
      const ask = (method: string, params?: Values) => send(method, params, sessionId as string);
      await watch(sessionId as string);
      await ask('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      await ask('Emulation.setScriptExecutionDisabled', { value: !script });
      const run = async <T>(code: string): Promise<T> => {
        const { result, exceptionDetails } = await ask('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
        return (result as { value: T }).value;
      };
      const until = async (code: string, ms = 10_000) => {
        for (const end = performance.now() + ms; !(await run(code)); await sleep(50)) {
          if (performance.now() > end) throw new Error(`This never became true: ${code}`);
        }
      };
      const { errorText } = await ask('Page.navigate', { url });
      if (errorText) throw new Error(errorText as string);
      await until('document.readyState === "complete"');
      return {
        requests,
        visits,
        run,
        until,
        send: ask,
        async mouse(from, to = from) {
          const move = (type: string, [x, y]: [number, number]) => ask('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: 1, clickCount: 1 });
          await move('mouseMoved', from);
          await move('mousePressed', from);
          if (to !== from) await move('mouseMoved', to);
          await move('mouseReleased', to);
        },
        async close() {
          listeners.delete(listener);
          await send('Target.disposeBrowserContext', { browserContextId });
        },
      };
    },
    async close() {
      await send('Browser.close').catch(() => {});
      await ended;
      const log = await readFile(path.join(profile, 'net.json'), 'utf8');
      // Windows keeps some files of the profile for a moment.
      await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
      return log;
    },
  };
}
