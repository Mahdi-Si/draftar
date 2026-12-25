import dampedWave from './damped-wave.md';
import functionPlot from './function-plot.md';
import randomWalk from './random-walk.md';
import vectorField from './vector-field.md';

/** Each text is a complete `live` block with its ID below it, as it goes into the note. */
export const starters: readonly { name: string; text: string }[] = [
  { name: 'Damped wave', text: dampedWave },
  { name: 'Function plot', text: functionPlot },
  { name: 'Vector field', text: vectorField },
  { name: 'Random walk', text: randomWalk },
];
