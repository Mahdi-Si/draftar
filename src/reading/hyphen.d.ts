declare module 'hyphen' {
  export default function createHyphenator(patterns: unknown): (text: string) => string;
}
/** The patterns of one language as JSON text. The build script writes it. */
declare module 'hyphen/patterns/*' {
  const json: string;
  export default json;
}
