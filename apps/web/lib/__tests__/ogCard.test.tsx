import {describe, it, expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {renderOgCard, loadOgFonts} from '../ogCard';
import * as rootOg from '../../app/opengraph-image';
import * as localeOg from '../../app/[locale]/opengraph-image/route';

describe('ogCard & font loading', () => {
  it('renders the Russian OG card with Cyrillic tagline and Jost fontFamily', () => {
    const html = renderToStaticMarkup(renderOgCard('ru'));
    expect(html).toContain('Премиальная женская одежда');
    expect(html).toContain('REINASLEO');
    expect(html).toContain('Jost');
  });

  it('loads static Jost 400 and 300 TTF buffers and renders a real PNG via /ru/opengraph-image', async () => {
    expect(rootOg.runtime).toBe('nodejs');
    expect(localeOg.runtime).toBe('nodejs');

    const fonts = await loadOgFonts();
    expect(fonts).toHaveLength(2);
    expect(fonts.map((f) => ({name: f.name, weight: f.weight, style: f.style}))).toEqual([
      {name: 'Jost', weight: 400, style: 'normal'},
      {name: 'Jost', weight: 300, style: 'normal'},
    ]);
    for (const font of fonts) {
      expect(font.data).toBeInstanceOf(ArrayBuffer);
      expect(font.data.byteLength).toBeGreaterThan(10_000);
    }

    const res = await localeOg.GET(new Request('https://reinasleo.com/ru/opengraph-image'), {
      params: Promise.resolve({locale: 'ru'}),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/png');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
