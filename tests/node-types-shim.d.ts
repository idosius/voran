// Happy-dom's typings reference `UnderlyingDefaultSource`, which @types/node 24 lacks (added in 26).
// Drop this file once @types/node 24 declares it or happy-dom stops referencing it.
export {};

declare module 'node:stream/web' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors the `R = any` default of the sibling declarations
  type UnderlyingDefaultSource<R = any> = UnderlyingSource<R>;
}
