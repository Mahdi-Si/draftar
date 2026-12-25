/** A WebAssembly file as gzip data in base64. The build script compresses it. */
declare module '*.wasm' {
  const base64: string;
  export default base64;
}
