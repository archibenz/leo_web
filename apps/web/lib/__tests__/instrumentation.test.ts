import {afterEach, describe, expect, it, vi} from 'vitest';
import {onRequestError} from '../../instrumentation';

// Серверный рендер Next → API сайта (instrumentation.ts). Ошибку, которую
// браузер видит лишь как digest, знает только сервер — и только отсюда она
// попадает в аналитику.
describe('onRequestError', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('шлёт render с шаблоном маршрута, а не адресом', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, {status: 202}));
    vi.stubGlobal('fetch', fetchMock);

    const err = new TypeError('cannot read price');
    await onRequestError(err, {path: '/ru/product/palto?token=secret'}, {routePath: '/[locale]/product/[slug]'});

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/client-errors$/);
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.events[0]).toMatchObject({
      kind: 'render',
      errorClass: 'TypeError',
      message: 'cannot read price',
      route: '/[locale]/product/[slug]',
    });
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('недоступный API не роняет ответ', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    await expect(onRequestError(new Error('x'), {}, {})).resolves.toBeUndefined();
  });
});

describe('register', () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  afterEach(() => {
    if (originalRuntime === undefined) {
      delete process.env.NEXT_RUNTIME;
    } else {
      process.env.NEXT_RUNTIME = originalRuntime;
    }
    vi.doUnmock('sharp');
    vi.resetModules();
  });

  it('отключает кеш и ограничивает потоки sharp в nodejs runtime', async () => {
    process.env.NEXT_RUNTIME = 'nodejs';
    const cache = vi.fn();
    const concurrency = vi.fn();
    vi.resetModules();
    vi.doMock('sharp', () => ({default: {cache, concurrency}}));

    const {register} = await import('../../instrumentation');
    await register();

    expect(cache).toHaveBeenCalledTimes(1);
    expect(cache).toHaveBeenCalledWith(false);
    expect(concurrency).toHaveBeenCalledTimes(1);
    expect(concurrency).toHaveBeenCalledWith(1);
  });

  it('ничего не делает в edge runtime', async () => {
    process.env.NEXT_RUNTIME = 'edge';
    const cache = vi.fn();
    const concurrency = vi.fn();
    const factory = vi.fn(() => ({default: {cache, concurrency}}));
    vi.resetModules();
    vi.doMock('sharp', factory);

    const {register} = await import('../../instrumentation');
    await expect(register()).resolves.toBeUndefined();
    expect(factory).not.toHaveBeenCalled();
    expect(cache).not.toHaveBeenCalled();
    expect(concurrency).not.toHaveBeenCalled();
  });

  it('не падает, если импорт sharp завершился ошибкой', async () => {
    process.env.NEXT_RUNTIME = 'nodejs';
    vi.resetModules();
    vi.doMock('sharp', () => {
      throw new Error('Cannot find module sharp');
    });

    const {register} = await import('../../instrumentation');
    await expect(register()).resolves.toBeUndefined();
  });
});
