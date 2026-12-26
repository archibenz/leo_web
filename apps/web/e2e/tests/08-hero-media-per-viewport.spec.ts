import {test, expect, type Page} from '@playwright/test';
import {STOREFRONT_FIXTURE} from '../../lib/catalogue/fixture';
import {skipUnlessFixtureCatalogue} from '../fixtures/catalogue';
import {hydrateViaCookieNotice, openWhite} from '../fixtures/white';

// lw-smu6 — на широком экране первым кадром видна телефонная обложка героя.
// Причина: сервер не знает ширины экрана, поэтому portrait-файлы всегда уходили
// в разметку, а на десктопные их подменял useEffect — то есть уже ПОСЛЕ
// гидратации. Критерий владельца дословно: «при выключенном JavaScript на
// широком экране телефонного кадра нет вовсе».
//
// Обложка (poster) и ролик (video) чинятся по-разному и проверяются по-разному:
//
// - Обложка — `<picture><source media>`, решается браузером до всякого JS,
//   одинаково на chromium и webkit. Кейс 3 (без JS) не читает page.content()
//   построчным поиском портретного пути: `<picture>` обязан по спеке нести
//   <img src> с портретным файлом как fallback для браузеров без поддержки
//   <picture> — эта строка в разметке будет ЛЕЖАТЬ всегда, у любого
//   корректного решения, и её присутствие ничего не говорит о том, какой файл
//   браузер в итоге показал. Проверяется тем же способом, что и первые два
//   кейса, — какой файл ушёл по сети.
// - Ролик — сервер не отдаёт <source> вовсе (see WhiteShowcase.tsx): source
//   ставит только JS, после гидратации, одинаково на обоих движках. Без JS
//   ролика поэтому нет вообще ни на одном движке — раньше на Safari без JS
//   утекал портретный файл (media на <video><source> Safari не читает), а на
//   Chromium утекал бы верный файл, но утекал бы БЕЗ спроса; теперь не течёт
//   ничего, и это и есть новый инвариант кейса 3.
//
// Имена файлов не захардкожены: оба набора берутся из той же фикстуры
// (CATALOGUE_SOURCE=fixture, см. e2e/fixtures/catalogue.ts), которую отдаёт сама
// витрина, — так спек проверяет страницу, а не собственные ожидания о ней.

const HERO = STOREFRONT_FIXTURE.sections.find((s) => s.layout === 'hero')!;
const SETS = STOREFRONT_FIXTURE.sections.find((s) => s.layout === 'sets-teaser')!;
const SETS_POSTER = SETS.posterUrl === '/images/white/sets-static.jpg' ? '/images/white/sets-static.webp' : SETS.posterUrl!;

const NARROW = {width: 390, height: 844};
const WIDE = {width: 1440, height: 900};

// `networkidle` не годится: герой зациклен (loop), и проигрывание само тянет
// байт-рейнджи, так что сеть не «утихает» никогда. Используется только там, где
// нет `currentSrc`, за которым можно дождаться детерминированно (кейс без JS).
const SETTLE_MS = 2_000;

test.describe('hero waits for visible content', () => {
  // Initial cold load intentionally omits .page-enter (ShopTemplate only
  // animates subsequent soft navigations), so hold visibility directly via
  // display:none or opacity:0 while WhiteHeroVideo schedules deferred load.
  for (const hiddenStyle of ['display:none', 'opacity:0']) {
    test(`preloads at time zero behind ${hiddenStyle} and starts from the beginning after reveal`, async ({page}) => {
      await page.setViewportSize(WIDE);
      await page.addInitScript(() => {
        const observed = window as typeof window & {heroStarts: {time: number; visible: boolean}[]};
        observed.heroStarts = [];
        document.addEventListener('play', (event) => {
          const video = event.target;
          if (!(video instanceof HTMLVideoElement) || video.id !== 'wv-hero-video') return;
          let visible = video.getBoundingClientRect().height > 0;
          for (let element: Element | null = video; element; element = element.parentElement) {
            const style = getComputedStyle(element);
            visible &&= style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) >= 0.99;
          }
          observed.heroStarts.push({time: video.currentTime, visible});
        }, true);
      });
      // Hold the real rendered page hidden, as a delayed stream boundary or
      // page-enter animation does, without replacing its media/controller.
      await page.route('**/ru', async (route) => {
        const response = await route.fetch();
        const html = await response.text();
        const nonce = html.match(/nonce="([^"]+)"/)?.[1] ?? '';
        const hold = hiddenStyle === 'display:none'
          ? '#wv-main{display:none!important}'
          : '#wv-main{opacity:0!important}';
        await route.fulfill({response, body: html.replace('<head>', `<head><style id="hero-reveal-hold" nonce="${nonce}">${hold}</style>`)});
      });
      await openWhite(page, '/ru');
      const video = page.locator('#wv-hero-video');
      await expect(video).toHaveAttribute('src', HERO.videoDesktopUrl!);
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(SETTLE_MS);
      expect(await video.evaluate((element: HTMLVideoElement) => ({paused: element.paused, time: element.currentTime})))
        .toEqual({paused: true, time: 0});
      expect(await page.evaluate(() => (window as typeof window & {heroStarts: unknown[]}).heroStarts)).toEqual([]);

      await page.evaluate(() => document.getElementById('hero-reveal-hold')!.remove());
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2);
      const starts = await page.evaluate(() => (window as typeof window & {heroStarts: {time: number; visible: boolean}[]}).heroStarts);
      expect(starts.length).toBeGreaterThan(0);
      expect(starts[0].visible).toBe(true);
      expect(starts[0].time).toBeLessThan(0.1);
    });
  }
});

function trackRequestPaths(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (req) => paths.push(new URL(req.url()).pathname));
  return paths;
}

// Ждёт, пока JS не выберет и не поставит src (единственный источник этого
// решения теперь — эффект в WhiteShowcase.tsx, ни один движок не решает сам).
// Таймаут — это и есть проверка: если src не появился, значит эффект не
// выполнился или выбрал не то, и тест должен упасть, а не тихо проехать.
async function waitForHeroVideoSrc(page: Page): Promise<string> {
  const handle = await page.waitForFunction(
    () => document.querySelector<HTMLVideoElement>('section video')?.currentSrc || null,
    undefined,
    {timeout: 5_000},
  );
  const src = await handle.jsonValue();
  // Небольшой буфер после появления currentSrc: сам сетевой запрос — побочный
  // эффект присвоения .src браузером, и может долететь до page.on('request')
  // на тик позже, чем currentSrc успевает измениться в DOM.
  await page.waitForTimeout(300);
  return src as string;
}

test.beforeEach(async ({request}) => {
  await skipUnlessFixtureCatalogue(request);
});

test.describe('collection media waits for the viewer', () => {
  test.beforeEach(async ({page}) => {
    await page.route('**/api/auth/me', (route) => route.fulfill({status: 401, json: {error: 'unauthorized'}}));
  });

  for (const viewport of [NARROW, WIDE]) {
    test(`preloads without playing below the ${viewport.width}px viewport, then pauses and resumes on screen`, async ({page}) => {
      await page.setViewportSize(viewport);
      await openWhite(page, '/ru');
      await hydrateViaCookieNotice(page);
      const video = page.locator('#wv-atelier video');
      const placeVideo = (top: number) => video.evaluate((element, y) => {
        window.scrollBy({top: element.getBoundingClientRect().top - y, behavior: 'instant'});
      }, top);

      await placeVideo(viewport.height + 100);
      await expect(video).toHaveAttribute('poster', SETS_POSTER);
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2);
      await page.waitForTimeout(1_000);
      const waiting = await video.evaluate((element: HTMLVideoElement) => ({
        top: element.getBoundingClientRect().top, paused: element.paused, time: element.currentTime,
      }));
      expect(waiting.top).toBeGreaterThan(viewport.height);
      expect(waiting.paused).toBe(true);
      expect(waiting.time).toBe(0);

      await placeVideo(100);
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.2);
      const opacity = await video.evaluate((element) => {
        let effectiveOpacity = 1;
        for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
          effectiveOpacity *= Number(getComputedStyle(ancestor).opacity);
        }
        return effectiveOpacity;
      });
      expect(opacity).toBe(1);

      await placeVideo(viewport.height + 100);
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
      const pausedAt = await video.evaluate((element: HTMLVideoElement) => element.currentTime);
      await page.waitForTimeout(300);
      expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(pausedAt, 2);
      await placeVideo(100);
      await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(pausedAt + 0.1);
    });
  }

  test('reduced motion keeps both posters without requesting either video', async ({page}) => {
    await page.setViewportSize(WIDE);
    await page.emulateMedia({reducedMotion: 'reduce'});
    const paths = trackRequestPaths(page);
    await openWhite(page, '/ru');
    await hydrateViaCookieNotice(page);
    const video = page.locator('#wv-atelier video');
    await video.scrollIntoViewIfNeeded();
    await expect(video).toHaveAttribute('poster', SETS_POSTER);
    await page.waitForTimeout(SETTLE_MS);
    expect(await video.evaluate((element: HTMLVideoElement) => ({paused: element.paused, time: element.currentTime})))
      .toEqual({paused: true, time: 0});
    expect(paths).not.toContain(SETS.videoUrl!);
    expect(paths).not.toContain(HERO.videoUrl!);
    expect(paths).not.toContain(HERO.videoDesktopUrl!);
  });
});

const DESKTOP_POSTERS = [
  HERO.posterDesktopUrl!,
  '/images/white/hero-desktop.avif',
  '/images/white/hero-desktop.webp',
];
const PORTRAIT_POSTERS = [
  HERO.posterUrl!,
  '/images/white/hero-mark2.avif',
  '/images/white/hero-mark2.webp',
];

test.describe('hero media stays on its own side of the breakpoint', () => {
  test(`narrow (${NARROW.width}x${NARROW.height}) never fetches the desktop cut, and the video lands on the portrait cut`, async ({page}) => {
    await page.setViewportSize(NARROW);
    const paths = trackRequestPaths(page);
    await openWhite(page, '/ru');
    const src = await waitForHeroVideoSrc(page);

    for (const desktopPoster of DESKTOP_POSTERS) {
      expect(paths, `narrow viewport requested the desktop poster (${desktopPoster})`).not.toContain(desktopPoster);
    }
    expect(paths, 'narrow viewport requested the desktop video').not.toContain(HERO.videoDesktopUrl!);
    expect(src, 'narrow viewport video did not land on the portrait cut').toContain(HERO.videoUrl!);
  });

  test(`wide (${WIDE.width}x${WIDE.height}) never fetches the portrait cut, and the video lands on the desktop cut`, async ({page}) => {
    await page.setViewportSize(WIDE);
    const paths = trackRequestPaths(page);
    await openWhite(page, '/ru');
    const src = await waitForHeroVideoSrc(page);

    // No per-engine exception here on purpose: the video no longer ships a
    // <source> for either engine's native resource selection to get right or
    // wrong, so both are held to exactly the same bar.
    for (const portraitPoster of PORTRAIT_POSTERS) {
      expect(paths, `wide viewport requested the portrait poster (${portraitPoster})`).not.toContain(portraitPoster);
    }
    expect(paths, 'wide viewport requested the portrait video').not.toContain(HERO.videoUrl!);
    expect(src, 'wide viewport video did not land on the desktop cut').toContain(HERO.videoDesktopUrl!);
  });

  test('with JavaScript off, the wide viewport never fetches any video, and the poster is correct', async ({browser}) => {
    const context = await browser.newContext({viewport: WIDE, javaScriptEnabled: false});
    const page = await context.newPage();
    const paths = trackRequestPaths(page);
    await openWhite(page, '/ru');
    await page.waitForTimeout(SETTLE_MS);

    expect(
      paths.some((p) => DESKTOP_POSTERS.includes(p)),
      `wide + no JS never requested any desktop poster (${DESKTOP_POSTERS.join(', ')})`,
    ).toBe(true);
    for (const portraitPoster of PORTRAIT_POSTERS) {
      expect(paths, `wide + no JS requested the portrait poster (${portraitPoster})`).not.toContain(portraitPoster);
    }
    // The video has no <source> in the server markup at all — without JS to
    // set one, neither cut should ever be requested, on either engine.
    expect(paths, 'wide + no JS requested the desktop video').not.toContain(HERO.videoDesktopUrl!);
    expect(paths, 'wide + no JS requested the portrait video').not.toContain(HERO.videoUrl!);

    await context.close();
  });
});
