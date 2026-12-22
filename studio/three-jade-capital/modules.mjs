import { registerHooks } from 'node:module';

export const root = new URL('../../src/scenes/three-jade-capital/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(root.href) &&
      specifier.startsWith('./') &&
      !specifier.endsWith('.ts')
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
