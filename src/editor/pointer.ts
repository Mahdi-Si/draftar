import { EditorSelection, type Transaction } from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { editorEditorField, livePreviewState } from 'obsidian';

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']);

/**
 * Keeps what is open until the author presses a key in the text. If a click or a move of the pointer closed
 * it, the text would move while the author aims, and the next key would delete what the click then selected.
 */
class PointerRest {
  /** Set from a press of the mouse until a key comes. */
  isResting = false;
  /** Set while a click moves the cursor with commands. */
  isClick = false;
  /** The open properties. They hide without the focus. */
  private properties?: HTMLElement;
  /** The clicked line and its place. Obsidian closes equations and callouts itself, shortly after a click elsewhere. */
  private clicked?: { at: number; top: number; scrollTop: number; until: number };
  /** The last click that put other text under the pointer. */
  private moved?: MouseEvent;
  private isIgnored = false;

  constructor(private readonly view: EditorView) {
    view.scrollDOM.addEventListener('mousedown', this.down, { capture: true });
    view.scrollDOM.addEventListener('click', this.click, { capture: true });
    view.scrollDOM.addEventListener('scroll', this.scroll);
    view.contentDOM.addEventListener('keydown', this.key, { capture: true });
  }

  destroy(): void {
    const { view } = this;
    view.scrollDOM.removeEventListener('mousedown', this.down, { capture: true });
    view.scrollDOM.removeEventListener('click', this.click, { capture: true });
    view.scrollDOM.removeEventListener('scroll', this.scroll);
    view.contentDOM.removeEventListener('keydown', this.key, { capture: true });
    this.properties?.removeClass('lp-held');
  }

  update({ view, changes, geometryChanged }: ViewUpdate): void {
    const { clicked } = this;
    if (!clicked) return;
    clicked.at = changes.mapPos(clicked.at);
    if (view.plugin(livePreviewState)?.mousedown) return;
    const now = performance.now();
    clicked.until = Math.min(clicked.until, now + 500);
    if (now > clicked.until) this.clicked = undefined;
    else if (geometryChanged) view.requestMeasure({ key: this, read: () => this.offset(), write: (offset) => this.keepInPlace(offset) });
  }

  /** Ignores a second click after one that put other text under the pointer, because nobody aims again so fast. */
  ignoreAfter(event: MouseEvent): void {
    this.moved = event;
  }

  /** Closes the properties that are still open after a click in the text. Returns whether there were any. */
  closeProperties(): boolean {
    const { view, properties } = this;
    if (!properties) return false;
    const top = () => view.contentDOM.getBoundingClientRect().top;
    const before = top();
    properties.removeClass('lp-held');
    this.properties = undefined;
    view.scrollDOM.scrollTop += top() - before;
    return true;
  }

  private offset(): number {
    const { view, clicked } = this;
    return clicked ? view.documentTop + view.lineBlockAt(clicked.at).top - clicked.top : 0;
  }

  private keepInPlace(offset: number): void {
    const { view, clicked } = this;
    if (!clicked || Math.abs(offset) < 1) return;
    // The author or a link has scrolled.
    if (Math.abs(view.scrollDOM.scrollTop - clicked.scrollTop) > 1) {
      this.clicked = undefined;
      return;
    }
    view.scrollDOM.scrollTop += offset;
    clicked.scrollTop = view.scrollDOM.scrollTop;
  }

  private click = (event: MouseEvent): void => {
    if (!this.isIgnored) return;
    event.preventDefault();
    event.stopPropagation();
  };

  private down = (event: MouseEvent): void => {
    const { view, moved } = this;
    const { target, clientX, clientY, timeStamp, detail } = event;
    const isSoon = moved !== undefined && timeStamp - moved.timeStamp < 1000;
    this.isIgnored = (isSoon && Math.hypot(clientX - moved.clientX, clientY - moved.clientY) < 50) || (detail > 1 && this.isIgnored);
    this.click(event);
    if (this.isIgnored) return;
    this.isResting = true;
    this.clicked = undefined;
    // A click on the title opens the properties above it.
    if (view.contentDOM.contains(target as Node) && !(target as Element).closest('.lp-title-block')) {
      const { from, top } = view.lineBlockAtHeight(clientY - view.documentTop);
      this.clicked = { at: from, top: view.documentTop + top, scrollTop: view.scrollDOM.scrollTop, until: Infinity };
    }
    this.properties ??= view.scrollDOM.find('.metadata-container:focus-within') ?? undefined;
    this.properties?.addClass('lp-held');
  };

  /** Out of view, the properties can close at once, because the scroll position takes up their height. */
  private scroll = (): void => {
    const { scrollDOM } = this.view;
    if (!this.properties || this.properties.matches(':focus-within')) return;
    if (this.properties.getBoundingClientRect().bottom <= scrollDOM.getBoundingClientRect().top) this.closeProperties();
  };

  /** Closes what is no longer in use, and scrolls so that the text at the cursor stays at its place. */
  private key = ({ key }: KeyboardEvent): void => {
    if (!this.isResting || MODIFIERS.has(key)) return;
    this.isResting = false;
    this.clicked = undefined;
    const { view } = this;
    this.closeProperties();
    const top = () => view.coordsAtPos(view.state.selection.main.head)?.top;
    const before = top();
    view.dispatch({});
    const after = top();
    if (before !== undefined && after !== undefined) view.scrollDOM.scrollTop += after - before;
  };
}

export const pointerRest = ViewPlugin.fromClass(PointerRest);

/**
 * The selection that decides what the sheet shows as raw text. As in Obsidian, the layout waits while the
 * mouse button is down. After that, a click opens its place at once, and what was open stays open.
 */
export function shownSelection(old: EditorSelection, tr: Transaction): EditorSelection {
  const { state, startState, changes } = tr;
  const view = state.field(editorEditorField, false);
  if (view?.plugin(livePreviewState)?.mousedown) return old.map(changes);
  // A command can also move the cursor after a click.
  const rest = view?.plugin(pointerRest);
  const isClick = rest?.isClick || tr.isUserEvent('select.pointer') || startState.selection.map(changes).eq(state.selection);
  if (!view || !isClick || !rest?.isResting) return state.selection;
  // Out of view, a block can close: the editor then corrects the scroll position itself.
  const { viewport } = view;
  const open = old.map(changes).ranges.filter(({ from, to }) => to >= viewport.from && from <= viewport.to);
  return EditorSelection.create([...open, ...state.selection.ranges]);
}
