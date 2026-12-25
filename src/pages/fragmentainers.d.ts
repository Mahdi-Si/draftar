/** The part of the page engine that the composer uses. The package has no types of its own. */
declare module '@pagedjs/fragmentainers' {
  export interface ConstraintSpace {
    availableInlineSize: number;
    availableBlockSize: number;
  }

  /** Where a box continues in the next column. */
  export interface BreakToken {
    node: LayoutNode;
    isBreakBefore: boolean;
    textOffset?: number;
    childBreakTokens?: BreakToken[];
  }

  export interface LayoutNode {
    element?: Element;
    /** The engine makes this list once and keeps it. */
    children: LayoutNode[];
    context: FlowContext;
    breakInside: string;
    breakAfter: string;
    isTable: boolean;
    isTableHeaderGroup: boolean;
    isTableRow: boolean;
    isInlineNode: boolean;
    orphans: number;
    widows: number;
    /** Text and boxes of an inline node, with offsets into its flat text. */
    measuredItems: { type: string; startOffset: number; endOffset: number; element?: Element; domNode?: Node }[];
    /** Height of a line that holds only text. */
    lineHeight: number;
    /** The top of each line, which the engine compares with that of a letter. */
    lineBlockStarts: (this: LayoutNode) => number[];
    measureLines: (this: LayoutNode) => MeasuredLines;
  }

  /** The lines of a paragraph. The `ink` values include all boxes in a line. */
  export interface MeasuredLines {
    count: number;
    lineHeight: number;
    firstLineHeight: number;
    blockStarts: number[];
    inkBlockStarts: number[];
    inkBlockSizes: number[];
  }

  /** The part of a box that is in one column. */
  export interface Fragment {
    /** Null for a line of text. */
    node: LayoutNode | null;
    blockSize: number;
    blockOffset: number;
    childFragments: Fragment[];
    breakToken: BreakToken | null;
    /** Whether the content ends in this column. */
    isLast: boolean;
    build(token: BreakToken | null): DocumentFragment;
    inlineElements(token: BreakToken | null): Iterable<{ element: Element; isContinuation: boolean }>;
  }

  export interface Handlers {
    get<T extends LayoutHandler>(type: new () => T): T | undefined;
  }

  export interface FlowContext {
    styles: CSSStyleSheet[];
    handlers: Handlers;
    /** A change makes the engine measure all boxes again. */
    layoutEpoch: number;
  }

  export const REMOVED: object;

  export interface NodeInput {
    node: LayoutNode;
    constraintSpace: ConstraintSpace;
    breakToken: BreakToken | null;
    isRoot: boolean;
    /** Lays out the box. The handler must then return a result. */
    readonly layout: () => { fragment: Fragment; breakToken: BreakToken | null };
  }

  export class LayoutHandler {
    context: FlowContext;
    init(input: { options: FragmenterOptions }): void;
    prepareContent(input: { content: DocumentFragment }): void;
    beforeChildren(input: { node: LayoutNode; breakToken: BreakToken | null }): object | null;
    layoutNode(input: NodeInput): object | void;
    discardLayout(input: { node: LayoutNode }): void;
    getFlow(): object | null;
  }

  export interface FragmenterOptions {
    styles: CSSStyleSheet[];
    /** Receives the engine's own rules, scoped to `fragment-container`. */
    styleSheet: CSSStyleSheet;
    resolver: { resolve(index: number): object };
    handlers: (typeof LayoutHandler)[];
    /** The others are not options of the engine, which hands all options to each handler. */
    text: HTMLElement;
    css: string;
    start: object | undefined;
    done: string[];
    notes: ReadonlyMap<string, HTMLElement>;
    waiting: readonly HTMLElement[];
    columns: number;
  }

  export class Fragmenter {
    constructor(content: DocumentFragment, options: FragmenterOptions);
    handlers: Handlers;
    /** One for each column so far. */
    readonly fragments: Fragment[];
    preloadFonts(): Promise<unknown>;
    /** Prepares and measures the content. Without it, the first `next()` does so. */
    layout(): void;
    next(): { value?: HTMLElement };
    destroy(): void;
  }
}

declare module '@pagedjs/fragmentainers/fragmentation.js' {
  import type { BreakToken, ConstraintSpace, FlowContext, Fragment, LayoutNode } from '@pagedjs/fragmentainers';

  export function findChildBreakToken(parent: BreakToken | null, child: LayoutNode): BreakToken | null;

  export const BlockBreakToken: { createBreakBefore(node: LayoutNode): BreakToken };

  /** A box without content. */
  export const Fragment: new (node: LayoutNode, blockSize: number) => Fragment;

  export class FragmentFlow {
    constructor(context: FlowContext);
    readonly hasPending: boolean;
    readonly context: FlowContext;
    prepareFragmentainer(input: { constraintSpace: ConstraintSpace }): void;
    releaseMeasurement(): void;
    extractChildren(input: { fragment: Fragment; breakToken: BreakToken | null; maxBlockSize: number }): {
      children: LayoutNode[];
      pushForward: Element[];
    };
    getLayoutSpace(input: { constraintSpace: ConstraintSpace; maxBlockSize: number }): ConstraintSpace;
    getBreak(): number | null;
    getReservation(input: { fragment: Fragment }): number;
    compose(input: { element: Element; fragment: Fragment; breakToken: BreakToken | null }): void;
    enqueue(nodes: LayoutNode[]): void;
    layoutFragmentainer(space: ConstraintSpace): { fragment: Fragment };
    snapshot(): object;
    restore(snapshot: object): void;
  }
}

declare module '@pagedjs/fragmentainers/layout.js' {
  import type { LayoutNode } from '@pagedjs/fragmentainers';

  export const DOMLayoutNode: new (element: Element) => LayoutNode;
  export const AnonymousBlockNode: { prototype: LayoutNode };
}

declare module '@pagedjs/fragmentainers/resolvers.js' {
  export const RegionConstraints: new (input: {
    regionIndex: number;
    element: Element;
    contentArea: { inlineSize: number; blockSize: number };
  }) => object;
}

declare module '@pagedjs/fragmentainers/components.js' {
  import type { ConstraintSpace } from '@pagedjs/fragmentainers';

  export class ContentMeasureElement extends HTMLElement {
    injectFragment(content: DocumentFragment, styles: CSSStyleSheet[]): Element;
    applyConstraintSpace(space: ConstraintSpace): void;
  }
}

declare module '*.css' {
  const text: string;
  export default text;
}
