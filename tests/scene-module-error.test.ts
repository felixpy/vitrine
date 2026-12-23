import { SceneModuleError } from '@app/scene-module-error';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const origin = 'https://example.org';
const bundle = origin + '/vitrine/assets/build/three-example-DlP53TQb.js';
const reload = vi.fn();
const request = vi.fn<typeof fetch>();

function parseFailure(sourceURL: string) {
  return new SceneModuleError(Object.assign(new SyntaxError('Invalid character'), { sourceURL }));
}

beforeEach(() => {
  vi.stubEnv('BASE_URL', '/vitrine/');
  vi.stubGlobal('window', {
    location: { origin, href: origin + '/vitrine/scenes/example', reload },
  });
  vi.stubGlobal('fetch', request);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('finishes refreshing the malformed WebKit module before reloading the scene', async () => {
  const response = new Response('export default 1');
  request.mockResolvedValue(response);
  const error = parseFailure(bundle);
  expect(error.message).toBe('Invalid character');
  reload.mockImplementation(() => expect(response.bodyUsed).toBe(true));
  await error.reload();
  expect(request).toHaveBeenCalledExactlyOnceWith(
    new URL(bundle),
    expect.objectContaining({ cache: 'reload', mode: 'same-origin', redirect: 'error' }),
  );
  expect(reload).toHaveBeenCalledOnce();
});

it.each([
  'not a URL',
  'https://other.example/vitrine/assets/build/other-12345678.js',
  origin + '/admin/example.js',
  origin + '/vitrine/assets/build/../another/example.js',
  origin + '/vitrine/assets/build/other.bin',
])('never refetches an unrelated error source (%s)', async (url) => {
  await parseFailure(url).reload();
  expect(request).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledOnce();
});

it('still loads the new document when a chunk has been retired', async () => {
  request.mockRejectedValue(new TypeError('Failed to fetch'));
  await parseFailure(bundle).reload();
  expect(reload).toHaveBeenCalledOnce();
});

it('reloads directly for an import failure without a WebKit source URL', async () => {
  await new SceneModuleError(new TypeError('Import failed')).reload();
  expect(request).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledOnce();
});

it('leaves a visitor who returned to the gallery on that page', async () => {
  request.mockResolvedValue(new Response('export default 1'));
  const pending = parseFailure(bundle).reload();
  window.location.href = origin + '/vitrine/';
  await pending;
  expect(reload).not.toHaveBeenCalled();
});
