import { browser } from '@wdio/globals';

/** Milliseconds that the main thread has worked since the page started. */
async function busyTime(): Promise<number> {
  const { metrics } = (await browser.sendCommandAndGetResult('Performance.getMetrics', {})) as {
    metrics: { name: string; value: number }[];
  };
  return metrics.find(({ name }) => name === 'TaskDuration')!.value * 1000;
}

/**
 * Types `text` at the cursor with real key events, and returns the main-thread time per key in
 * milliseconds. That time covers scripts, style, layout and paint, also when they run after a
 * delay. It does not include the wait for the next frame, which would hide small differences.
 */
export async function measureTyping(text: string): Promise<number[]> {
  await browser.sendCommand('Performance.enable', {});
  const times: number[] = [];
  let before = await busyTime();
  for (const key of text) {
    await browser.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key });
    await browser.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key });
    await browser.pause(40); // Lets the frame of this key finish.
    const after = await busyTime();
    times.push(after - before);
    before = after;
  }
  return times;
}

/**
 * Types `count` keys, each one after a pause in which a delayed task can start. Returns how long each
 * key waited in milliseconds, from the key event to the first handler in the page.
 */
export async function measureFirstKeys(count: number): Promise<number[]> {
  await browser.execute(() => {
    const waits: number[] = [];
    Object.assign(window, { waits });
    window.addEventListener('keydown', (event) => waits.push(performance.now() - event.timeStamp), { capture: true });
  });
  for (let i = 0; i < count; i++) {
    await browser.pause(320 + ((i * 97) % 400));
    await browser.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'e', text: 'e' });
    await browser.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e' });
  }
  return await browser.execute(() => (window as unknown as { waits: number[] }).waits);
}

export function percentile(values: readonly number[], percent: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * percent) / 100))]!;
}
