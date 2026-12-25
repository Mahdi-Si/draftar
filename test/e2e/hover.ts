import { browser, expect } from '@wdio/globals';

/**
 * Hovers an element without the mouse. When another window opens over this one, the system moves the
 * real mouse, which ends a hover. This also fails when something covers the element.
 */
export async function hover(el: WebdriverIO.Element): Promise<void> {
  await el.scrollIntoView({ block: 'center' });
  const isOnTop = await browser.execute((el) => {
    const target = el;
    const { left, top, width, height } = target.getClientRects()[0]!;
    const [clientX, clientY] = [left + width / 2, top + height / 2];
    const found = document.elementFromPoint(clientX, clientY);
    found?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true, view: window, clientX, clientY }));
    return target.contains(found);
  }, el);
  expect(isOnTop).toBe(true);
}
