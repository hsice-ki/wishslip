/** The iOS share extension opens "wishslip://dataUrl=...", which is not a route. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.includes('dataUrl=') ? '/' : path;
}
