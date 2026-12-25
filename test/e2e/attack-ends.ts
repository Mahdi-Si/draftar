const ENDED = 'Error: (?:The attack ended\\.|reached: nothing)$';
const STOPPED = 'did not answer within 0\\.8 seconds|held up the window|crashed';

/** The attacks that never end. The plugin must stop them. */
const ENDLESS = ['close', 'flood', 'loop-frame', 'loop-load', 'memory-loop', 'never-settles', 'pollute', 'svg-bomb', 'widget-leave', 'widget-location'];
/** The attacks that end, and that the plugin can also stop before that because of what they do. */
const HEAVY = ['messages', 'widget-gpu'];
const OTHERS: Record<string, string> = {
  'break-out': 'stays text$',
  forge: 'sent an invalid or oversized answer',
};

/**
 * What a figure says when its attack has run to its end, or when the plugin has stopped it. Without that, a slow
 * computer can cut the attack off, and a test that sees no harm then proves nothing.
 */
export const endOf = (name: string): RegExp =>
  new RegExp(ENDLESS.includes(name) ? STOPPED : HEAVY.includes(name) ? `${ENDED}|${STOPPED}` : (OTHERS[name] ?? ENDED));
