export function isGermanPath(pathname: string) {
  // eslint-disable-next-line no-restricted-syntax -- Central definition of the German route prefix.
  return pathname === "/de" || pathname.startsWith("/de/");
}
