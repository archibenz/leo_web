import {afterEach, describe, it, expect, vi} from 'vitest';
import {cleanup, render, screen} from '@testing-library/react';
import GlobalError from '../global-error';

vi.mock('../../lib/clientErrors', () => ({
  reportClientError: vi.fn(),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('GlobalError', () => {
  it('infers Russian locale from pathname and renders non-empty fallback UI immediately', () => {
    window.history.replaceState(null, '', '/ru/shop');
    const error = Object.assign(new Error('boom'), {digest: 'srv-1'});
    render(<GlobalError error={error} reset={() => {}} />);

    expect(screen.getByRole('heading', {level: 1, name: /ателье на паузе/i})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /обновить страницу/i})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: /на главную/i})).toHaveAttribute('href', '/ru');
  });

  it('infers English locale for /en routes and renders usable UI without crashing', () => {
    window.history.replaceState(null, '', '/en/product/test');
    const error = Object.assign(new Error('boom'), {digest: 'srv-2'});
    render(<GlobalError error={error} reset={() => {}} />);

    expect(screen.getByRole('heading', {level: 1, name: /atelier on pause/i})).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /refresh page/i})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: /go home/i})).toHaveAttribute('href', '/en');
  });
});
