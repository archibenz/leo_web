import {afterEach, describe, it, expect, vi} from 'vitest';
import {render, screen, fireEvent, waitFor, within, cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WhiteMobileMenu from './WhiteMobileMenu';

const mockPathname = vi.fn(() => '/ru');
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
  delete document.documentElement.dataset.drawerOpen;
});

describe('WhiteMobileMenu drawer', () => {
  it('opens a left-drawer dialog from the hamburger and lists categories without index numbers', async () => {
    const user = userEvent.setup();
    render(<WhiteMobileMenu locale="ru" />);

    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', {name: 'openMenu'}));

    const dialog = await screen.findByRole('dialog', {name: 'menu'});
    // The primary category links are large serif rows — never prefixed with a
    // "01 /02" numeral (the redesign dropped them; nav isn't a sequence).
    const links = within(dialog).getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) {
      expect(a.textContent ?? '').not.toMatch(/^\s*\d/);
    }
    // Bag/Saved live in the drawer base.
    expect(within(dialog).getByRole('link', {name: 'saved'})).toBeInTheDocument();
    expect(within(dialog).getByRole('link', {name: 'bag'})).toBeInTheDocument();
  });

  it('keeps close inside the dialog and restores trigger focus on keyboard close', async () => {
    const user = userEvent.setup();
    render(<WhiteMobileMenu locale="ru" />);
    const trigger = screen.getByRole('button', {name: 'openMenu'});
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog');
    const close = within(dialog).getByRole('button', {name: 'close'});
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {timeout: 1500});
    expect(trigger).toHaveFocus();
  });

  it('locks body scroll while open and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<WhiteMobileMenu locale="ru" />);

    await user.click(screen.getByRole('button', {name: 'openMenu'}));
    await screen.findByRole('dialog');
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.keyDown(document, {key: 'Escape'});
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {timeout: 1500});
    // The white portal owns the page lock; the drawer must not clobber it — but
    // in this standalone test nothing else set it, so it restores to ''.
    expect(document.body.style.overflow).toBe('');
  });

  it('closes when the scrim is clicked', async () => {
    const user = userEvent.setup();
    render(<WhiteMobileMenu locale="ru" />);
    await user.click(screen.getByRole('button', {name: 'openMenu'}));
    await screen.findByRole('dialog');

    // The scrim is the aria-hidden overlay sibling of the dialog.
    const scrim = document.querySelector('[aria-hidden="true"].fixed');
    expect(scrim).not.toBeNull();
    fireEvent.click(scrim!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {timeout: 1500});
  });

  it('defers auth resolution until the drawer is opened', async () => {
    vi.resetModules();
    const fetchSpy = vi.fn().mockResolvedValue(new Response('', {status: 403}));
    vi.stubGlobal('fetch', fetchSpy);
    const {default: FreshMobileMenu} = await import('./WhiteMobileMenu');
    const user = userEvent.setup();

    try {
      render(<FreshMobileMenu locale="ru" />);
      expect(fetchSpy).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', {name: 'openMenu'}));
      await screen.findByRole('dialog');
      await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith('/api/auth/me', expect.anything()));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('pins the dialog without transform, slides the surface, morphs wv-burger, and syncs drawerOpen', async () => {
    render(<WhiteMobileMenu locale="ru" />);
    const trigger = screen.getByRole('button', {name: 'openMenu'});
    expect(trigger.querySelector('.wv-burger')).toHaveAttribute('data-open', 'false');
    expect(document.documentElement.dataset.drawerOpen).toBeUndefined();

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', {name: 'menu'});
    const scrim = document.querySelector('[aria-hidden="true"].fixed');
    const surface = dialog.querySelector('[data-drawer-surface]') as HTMLElement;
    const dialogBurger = dialog.querySelector('.wv-burger');

    expect(scrim).not.toBeNull();
    expect(scrim!.className).not.toContain('pointer-events-none');
    expect(dialog.className).not.toContain('pointer-events-none');
    expect(dialog.style.transform).toBe('');
    expect(surface).not.toBeNull();
    expect(surface.style.transform).toBe('translate3d(-100%, 0, 0)');
    expect(dialogBurger).toHaveAttribute('data-open', 'false');
    expect(trigger.className).toContain('opacity-0');
    expect(trigger.className).toContain('pointer-events-none');
    expect(document.documentElement.dataset.drawerOpen).toBe('1');

    await waitFor(() => expect(dialog).toHaveAttribute('data-drawer-state', 'open'));
    expect(scrim!.className).not.toContain('pointer-events-none');
    expect(dialog.className).not.toContain('pointer-events-none');
    expect(dialog.style.transform).toBe('');
    expect(surface.style.transform).toBe('translate3d(0, 0, 0)');
    expect(dialogBurger).toHaveAttribute('data-open', 'true');

    fireEvent.click(within(dialog).getByRole('button', {name: 'close'}));
    expect(dialog).toHaveAttribute('data-drawer-state', 'closing');
    expect(scrim!.className).toContain('pointer-events-none');
    expect(dialog.className).toContain('pointer-events-none');
    expect(surface.style.transform).toBe('translate3d(-100%, 0, 0)');
    expect(dialogBurger).toHaveAttribute('data-open', 'false');
    expect(document.documentElement.dataset.drawerOpen).toBe('1');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), {timeout: 1500});
    expect(document.documentElement.dataset.drawerOpen).toBeUndefined();
    expect(trigger.querySelector('.wv-burger')).toHaveAttribute('data-open', 'false');
  });
});
