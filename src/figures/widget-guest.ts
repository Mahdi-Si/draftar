import type { readData } from './data';
import type { Answer, Nonce, Request } from './guest';

type Values = Record<string, unknown>;
type Listener = (...args: unknown[]) => void;
/** The checks that a browser makes on text that becomes HTML or a script. */
interface TrustedTypes {
  createPolicy(name: string, rules: Record<'createHTML' | 'createScript' | 'createScriptURL', (text: string) => string>): void;
}

/** The functions of an anywidget module. Only `render` is required, and `snapshot` is our own addition. */
interface WidgetModule {
  initialize?: (args: object) => Promise<unknown>;
  render?: (args: object) => Promise<unknown>;
  /** Returns the still: an SVG string, or anything that a canvas can draw. */
  snapshot?: (args: object) => Promise<unknown>;
}

/**
 * Runs in a frame inside the page of a widget's process, in the same realm as the widget code. It is
 * sent there as source text, so it must not use anything from outside its own function body.
 */
export function widgetMain(readDataHere: typeof readData): void {
  const { parent, document: page } = window;
  const { apply } = Reflect;
  const getContext = Reflect.get(OffscreenCanvas.prototype, 'getContext') as () => unknown;
  // WebGL uses the GPU process, which Obsidian's own window needs. The settings of the process turn it off
  // for the other canvas only.
  OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, ...args: [string, object?]) {
    return args[0] === '2d' ? (apply(getContext, this, args) as unknown) : null;
  } as OffscreenCanvas['getContext'];
  // Every message is work for Obsidian's main process, and nobody can read it.
  for (const name of Object.keys(console)) Reflect.set(console, name, () => {});
  // With one click of the reader, this could replace the clipboard. It has no policy that denies it.
  Reflect.deleteProperty(Document.prototype, 'execCommand');
  // Peer connections and link elements, such as `<link rel="prerender">`, go around every content policy. In the plugin
  // they have no way out, but an exported file opens in a normal browser. So nothing here can make a link, or an inner
  // page, which could hold one: all HTML text goes through the policy below, and the methods that go around it are gone.
  // The widget can change every built-in object, so the checks use none that they have not kept.
  // shortcut: `location.href` still makes Chrome ask a name server, and a name can carry data. No page can stop that, so
  // the author must allow widgets in a file; run them there by default when browsers can deny a frame its navigation.
  const isInstance = Reflect.get(Function.prototype, Symbol.hasInstance) as (value: unknown) => boolean;
  const banned = ['Link', 'IFrame', 'Frame', 'Object', 'Embed', 'FencedFrame'].map((name) => Reflect.get(window, `HTML${name}Element`) as unknown).filter(Boolean);
  const exec = Reflect.get(RegExp.prototype, 'exec') as (text: string) => unknown;
  const refuse = () => {
    throw new TypeError('A widget cannot make a link element or an inner page.');
  };
  const BANNED = /<(?:[^\s<>/]*:)?(?:link|i?frame|object|embed|fencedframe)[\s/>]|<!entity/i;
  // An old browser has no such policy.
  (window as { trustedTypes?: TrustedTypes }).trustedTypes?.createPolicy('default', {
    createHTML: (text) => (apply(exec, BANNED, [text]) ? refuse() : text),
    createScript: (text) => text,
    createScriptURL: (text) => text,
  });
  for (const name of ['createElement', 'createElementNS'] as const) {
    const create = Reflect.get(Document.prototype, name) as () => unknown;
    Reflect.set(Document.prototype, name, function (this: Document, ...args: []) {
      const el = apply(create, this, args) as Element;
      for (let i = 0; i < banned.length; i++) if (apply(isInstance, banned[i] as () => unknown, [el])) refuse();
      return el;
    });
  }
  const define = Reflect.get(CustomElementRegistry.prototype, 'define') as (name: string, constructor: CustomElementConstructor) => void;
  // Without the options, which can make a new kind of link.
  CustomElementRegistry.prototype.define = function (name, constructor) {
    apply(define, this, [name, constructor]);
  };
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'XSLTProcessor', 'trustedTypes']) Reflect.deleteProperty(window, name);
  for (const name of ['write', 'writeln']) Reflect.deleteProperty(Document.prototype, name);
  Reflect.deleteProperty(DOMImplementation.prototype, 'createDocument');
  const known = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'getHTML', 'setHTMLUnsafe', 'parseHTMLUnsafe'];
  for (const owner of [Element.prototype, ShadowRoot.prototype, Document]) {
    for (const name of Object.getOwnPropertyNames(owner)) {
      if (name.includes('HTML') && !known.includes(name)) Reflect.deleteProperty(owner, name);
    }
  }
  const send = parent.postMessage.bind(parent);
  let url = '';
  let data: Values = {};
  let widget: WidgetModule = {};
  let isChanged = false;
  let problem: { message: string; line?: number } | undefined;
  const values: Values = {};
  const cleanups: unknown[] = [];

  let listeners: [name: string, callback: Listener][] = [];
  const emit = (name: string, ...args: unknown[]) => {
    for (const [wanted, callback] of [...listeners]) if (wanted === name) callback(...args);
  };
  const model = {
    get: (name: string) => values[name],
    set(name: string | Values, value?: unknown) {
      const next = typeof name === 'object' ? name : { [name]: value };
      const changed = Object.keys(next).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(values[key]));
      Object.assign(values, next);
      if (changed.length === 0) return;
      isChanged = true;
      for (const key of changed) emit(`change:${key}`, model, values[key]);
      emit('change', model);
    },
    /** The host keeps every change, so there is nothing left to do. */
    save_changes() {},
    on(names: string, callback: Listener) {
      for (const name of names.split(' ')) listeners.push([name, callback]);
    },
    off(names?: string, callback?: Listener) {
      const isLeft = ([name, other]: [string, Listener]) =>
        (names && !names.split(' ').includes(name)) || (callback && callback !== other);
      listeners = listeners.filter(isLeft);
    },
  };

  const describe = (error: unknown) => {
    const stack = error instanceof Error ? String(error.stack) : '';
    const line = stack.split(`${url}:`)[1]?.match(/^\d+/)?.[0];
    return { message: String(error), line: line ? Number(line) : undefined };
  };
  window.addEventListener('error', ({ error, message }) => (problem ??= describe(error ?? message)));
  window.addEventListener('unhandledrejection', ({ reason }) => (problem ??= describe(reason)));

  const load = async (code: string, state: string) => {
    Object.assign(values, JSON.parse(state));
    url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    // eslint-disable-next-line no-unsanitized/method -- This process exists to run widget code.
    const exported = (await import(url)) as WidgetModule & { default?: WidgetModule | (() => Promise<WidgetModule>) };
    const own = typeof exported.default === 'function' ? await exported.default() : exported.default;
    widget = { ...exported, ...own };
    if (typeof widget.render !== 'function') throw new TypeError('The widget does not export a render() function.');
    cleanups.push(await widget.initialize?.({ model, data }));
  };

  const draw = async (width: number, height: number, pixelWidth: number, pixelHeight: number): Promise<Answer> => {
    if (typeof widget.snapshot !== 'function') {
      throw new Error('This widget has no still. Name a picture with the setting "image", or export a snapshot() function.');
    }
    const picture = await widget.snapshot({ model, data, width, height });
    if (typeof picture === 'string') return { type: 'frame', svg: picture };
    const ctx = new OffscreenCanvas(pixelWidth, pixelHeight).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(picture as CanvasImageSource, 0, 0, pixelWidth, pixelHeight);
    return { type: 'frame', pixels: ctx.getImageData(0, 0, pixelWidth, pixelHeight).data };
  };

  const answer = async (request: Request): Promise<Answer> => {
    switch (request.type) {
      case 'data':
        data = readDataHere(request.files);
        break;
      case 'load':
        await load(request.code, request.state!);
        break;
      case 'render': {
        const el = page.createElement('div');
        page.body.append(el);
        // A widget may wait for something of its own, so only a loop makes the answer late.
        Promise.resolve(widget.render!({ model, el, data })).then(
          (cleanup) => cleanups.push(cleanup),
          (error: unknown) => (problem = describe(error)),
        );
        break;
      }
      case 'draw':
        return draw(request.width, request.height, request.pixelWidth, request.pixelHeight);
      case 'end':
        for (const cleanup of cleanups.splice(0)) if (typeof cleanup === 'function') await (cleanup as () => Promise<void>)();
        break;
      case 'ping': {
        page.documentElement.style.colorScheme = request.dark ? 'dark' : 'light';
        const news: Answer = { type: 'alive', ...(isChanged && { state: JSON.stringify(values) }), ...problem };
        isChanged = false;
        problem = undefined;
        return news;
      }
    }
    return { type: 'ready' };
  };

  window.addEventListener('message', ({ data: request, source }: MessageEvent<Request & Nonce>) => {
    if (source !== parent) return;
    const { nonce } = request;
    answer(request).then(
      (reply) => send({ ...reply, nonce }, '*'),
      (error: unknown) => send({ type: 'error', ...describe(error), nonce }, '*'),
    );
  });
}
