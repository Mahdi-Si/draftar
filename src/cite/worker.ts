import { initSync } from '@retorquere/bibtex-parser';
import { readBib } from './bibliography';

export interface Task {
  module: WebAssembly.Module;
  /** The text of a `.bib` file. */
  text: string;
}

/** Answers with the entries, or ends with an error. */
self.onmessage = ({ data: { module, text } }: MessageEvent<Task>) => {
  initSync({ module });
  self.postMessage(readBib(text));
};
