/** Normalize HTML and trailing-slash links relative to the Vitrine mount. */
export function sceneRedirect(pathname: string): string | undefined {
  return /^(\/scenes\/[a-z0-9-]+)(?:\/|\.html)$/.exec(pathname)?.[1];
}
