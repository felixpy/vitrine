export class SceneModuleError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'SceneModuleError';
  }

  async reload(): Promise<void> {
    const { href, origin } = window.location;
    const error = this.cause;
    // WebKit can reuse a malformed script even on reload. Refresh only the failed local bundle.
    if (
      error instanceof SyntaxError &&
      'sourceURL' in error &&
      typeof error.sourceURL === 'string'
    ) {
      try {
        const url = new URL(error.sourceURL);
        if (
          url.origin === origin &&
          url.pathname.startsWith(import.meta.env.BASE_URL + 'assets/build/') &&
          url.pathname.endsWith('.js')
        ) {
          const response = await fetch(url, {
            cache: 'reload',
            mode: 'same-origin',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
          });
          await response.arrayBuffer();
        }
      } catch {
        // A retired bundle can disappear on deploy. The new document supplies its successor.
      }
    }
    // The browser can cache rejected imports for the lifetime of the document.
    if (window.location.href === href) window.location.reload();
  }
}
