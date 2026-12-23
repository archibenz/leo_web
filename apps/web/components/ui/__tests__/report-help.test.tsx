import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Popover, PopoverContent, PopoverTrigger } from '../popover';
import { ReportHelp, infoOpen, infoTransition, initialInfoState } from '../report-help';

afterEach(() => {
  vi.useRealTimers();
});

describe('ReportHelp state machine (infoTransition / infoOpen)', () => {
  it('opens on hover/focus and closes when hover/focus leave', () => {
    expect(infoOpen(initialInfoState)).toBe(false);

    const hovered = infoTransition(initialInfoState, 'enter');
    expect(infoOpen(hovered)).toBe(true);

    const left = infoTransition(hovered, 'leave');
    expect(infoOpen(left)).toBe(false);

    const focused = infoTransition(initialInfoState, 'focus');
    expect(infoOpen(focused)).toBe(true);

    const blurred = infoTransition(focused, 'blur');
    expect(infoOpen(blurred)).toBe(false);
  });

  it('pins on toggle, unpins and dismisses on second toggle, and resets dismissed on next enter/focus', () => {
    const pinned = infoTransition(initialInfoState, 'toggle');
    expect(pinned.pinned).toBe(true);
    expect(infoOpen(pinned)).toBe(true);

    const unpinned = infoTransition(pinned, 'toggle');
    expect(unpinned.pinned).toBe(false);
    expect(unpinned.dismissed).toBe(true);
    expect(infoOpen(unpinned)).toBe(false);

    const hoveredAgain = infoTransition(unpinned, 'enter');
    expect(hoveredAgain.dismissed).toBe(false);
    expect(infoOpen(hoveredAgain)).toBe(true);

    const dismissed = infoTransition(hoveredAgain, 'dismiss');
    expect(dismissed).toEqual({ hover: false, focus: false, pinned: false, dismissed: true });
    expect(infoOpen(dismissed)).toBe(false);

    const focusedAgain = infoTransition(dismissed, 'focus');
    expect(focusedAgain.dismissed).toBe(false);
    expect(infoOpen(focusedAgain)).toBe(true);
  });
});

describe('ReportHelp component', () => {
  it('renders Phase 67.1 borderless compact trigger by default and full label when compact=false', () => {
    const { rerender } = render(
      <ReportHelp title="О показателях">
        <p>Пояснение к расчёту.</p>
      </ReportHelp>,
    );

    const trigger = screen.getByRole('button', { name: 'О показателях' });
    expect(trigger).toHaveClass(
      'analytics-info-trigger',
      'border-0',
      'bg-transparent',
      'shadow-none',
      'size-11',
      'sm:min-h-7',
      'sm:size-7',
    );
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger.textContent).toBe('');

    rerender(
      <ReportHelp title="О показателях" compact={false}>
        <p>Пояснение к расчёту.</p>
      </ReportHelp>,
    );

    const fullTrigger = screen.getByRole('button', { name: 'О показателях' });
    expect(fullTrigger).toHaveClass('px-2.5');
    expect(fullTrigger).not.toHaveClass('size-11');
    expect(fullTrigger).toHaveTextContent('О показателях');
  });

  it('toggles pinned popover on click and renders scrollable overscroll-contain content', () => {
    render(
      <ReportHelp title="Справка по разделу">
        <p>Подробное описание методики.</p>
      </ReportHelp>,
    );

    const trigger = screen.getByRole('button', { name: 'Справка по разделу' });
    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const content = document.querySelector<HTMLElement>('[data-report-help-content="true"]');
    expect(content).toBeInTheDocument();
    expect(content).toHaveAttribute('aria-label', 'Справка по разделу');
    expect(content).toHaveTextContent('Справка по разделу');
    expect(content).toHaveTextContent('Подробное описание методики.');

    const scrollBox = content?.querySelector('.overscroll-contain');
    expect(scrollBox).toBeInTheDocument();
    expect(scrollBox).toHaveClass('overflow-y-auto');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('[data-report-help-content="true"]')).not.toBeInTheDocument();
  });

  it('opens on mouse hover, keeps open while moving into content, and closes after 220ms delay', () => {
    vi.useFakeTimers();

    render(
      <ReportHelp title="Подсказка">
        <p>Текст подсказки.</p>
      </ReportHelp>,
    );

    const trigger = screen.getByRole('button', { name: 'Подсказка' });

    // Touch pointerEnter must not trigger hover-open
    fireEvent.pointerEnter(trigger, { pointerType: 'touch' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const content = document.querySelector<HTMLElement>('[data-report-help-content="true"]')!;
    expect(content).toBeInTheDocument();

    // Moving pointer from trigger to content within 220ms keeps it open
    fireEvent.pointerLeave(trigger, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.pointerEnter(content, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    // Leaving content closes after 220ms
    fireEvent.pointerLeave(content, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(219);
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('pins and moves focus into content on Tab keydown, and dismisses cleanly on Escape', () => {
    render(
      <ReportHelp title="Клавиатурная справка">
        <p>Содержимое справки.</p>
      </ReportHelp>,
    );

    const trigger = screen.getByRole('button', { name: 'Клавиатурная справка' });
    trigger.focus();

    fireEvent.keyDown(trigger, { key: 'Tab' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const content = document.querySelector<HTMLElement>('[data-report-help-content="true"]')!;
    expect(content).toBeInTheDocument();
    expect(document.activeElement).toBe(content);

    fireEvent.keyDown(content, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('supports optional portalContainer on ReportHelp and PopoverContent', () => {
    const portalHost = document.createElement('div');
    portalHost.dataset.testid = 'custom-portal';
    document.body.appendChild(portalHost);

    try {
      render(
        <ReportHelp title="Портал справки" portalContainer={portalHost}>
          <p>Внутри контейнера.</p>
        </ReportHelp>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Портал справки' }));
      expect(portalHost.querySelector('[data-report-help-content="true"]')).toBeInTheDocument();

      render(
        <Popover open>
          <PopoverTrigger asChild>
            <button type="button">Открыть</button>
          </PopoverTrigger>
          <PopoverContent portalContainer={portalHost}>
            <span>Содержимое поповера</span>
          </PopoverContent>
        </Popover>,
      );

      expect(portalHost).toHaveTextContent('Содержимое поповера');
    } finally {
      portalHost.remove();
    }
  });
});
