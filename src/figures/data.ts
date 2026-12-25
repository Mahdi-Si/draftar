/** A data file of a figure, on its way to the figure's process. */
export interface DataFile {
  name: string;
  base64: string;
}

/**
 * Makes the `data` that figure functions receive: JSON and CSV files parsed, other text as a string,
 * and the rest as bytes. This function is sent to the figure's process as source text, so it must
 * not use anything from outside its own body.
 */
export function readData(files: readonly DataFile[]): Record<string, unknown> {
  /** One object for each row. The first row gives the names. */
  const parseCsv = (text: string): Record<string, string | number>[] => {
    const rows: string[][] = [];
    const separator = /[,\r\n]|$/g;
    let row: string[] = [];
    let at = 0;
    while (at < text.length) {
      let cell = '';
      if (text[at] === '"') {
        let from = at + 1;
        do {
          const end = text.indexOf('"', at + 1);
          if (end < 0) throw new SyntaxError('A quoted value has no end.');
          cell += text.slice(from, end);
          // Two quotes inside a value stand for one, which the next part starts with.
          from = at = end + 1;
        } while (text[at] === '"');
      }
      separator.lastIndex = at;
      const { index } = separator.exec(text)!;
      row.push(cell + text.slice(at, index));
      at = index;
      if (text[at] !== ',') {
        if (text.startsWith('\r\n', at)) at++;
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else if (at === text.length - 1) {
        rows.push([...row, '']);
      }
      at++;
    }
    const [names = [], ...values] = rows;
    const convert = (cell = '') => (cell.trim() === '' || Number.isNaN(Number(cell)) ? cell : Number(cell));
    return values.map((cells) => Object.fromEntries(names.map((name, i) => [name, convert(cells[i])])));
  };

  const read = ({ name, base64 }: DataFile): unknown => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    const parsers = new Map<string, (text: string) => unknown>([['json', JSON.parse], ['csv', parseCsv]]);
    const parse = parsers.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (parse) return parse(text);
      // Many binary files are also valid text, but text has no zero character.
      return text.includes('\0') ? bytes : text;
    } catch (error) {
      if (parse) throw new SyntaxError(`${name}: ${(error as Error).message}`);
      return bytes;
    }
  };
  return Object.fromEntries(files.map((file) => [file.name, read(file)]));
}
