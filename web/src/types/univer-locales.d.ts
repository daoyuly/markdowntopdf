// Univer publishes locale subpaths through package "exports", which the
// project's node-style module resolution does not follow. The runtime modules
// do exist; give the dynamic imports an opaque map shape for type checking.
declare module '@univerjs/preset-sheets-core/locales/*' {
  const locale: Record<string, unknown>
  export default locale
}
