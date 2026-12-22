import {afterEach, describe, it, expect, vi} from 'vitest';
import {cleanup, render, screen} from '@testing-library/react';
import enMessages from '../../messages/en.json';
import ruMessages from '../../messages/ru.json';
import GlobalError from '../global-error';

vi.mock('../../lib/clientErrors', () => ({
  reportClientError: vi.fn(),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('GlobalError', () => {
  it('infers Russian locale from pathname and matches messages/ru.json errors.serverError', () => {
    window.history.replaceState(null, '', '/ru/shop');
    const error = Object.assign(new Error('boom'), {digest: 'srv-1'});
    render(<GlobalError error={error} reset={() => {}} />);

    const expected = ruMessages.errors.serverError;
    expect(screen.getByRole('heading', {level: 1, name: expected.title})).toBeInTheDocument();
    expect(screen.getByText(expected.description)).toBeInTheDocument();
    expect(screen.getByRole('button', {name: expected.actionRetry})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: expected.actionHome})).toHaveAttribute('href', '/ru');
  });

  it('infers English locale for /en routes and matches messages/en.json errors.serverError', () => {
    window.history.replaceState(null, '', '/en/product/test');
    const error = Object.assign(new Error('boom'), {digest: 'srv-2'});
    render(<GlobalError error={error} reset={() => {}} />);

    const expected = enMessages.errors.serverError;
    expect(screen.getByRole('heading', {level: 1, name: expected.title})).toBeInTheDocument();
    expect(screen.getByText(expected.description)).toBeInTheDocument();
    expect(screen.getByRole('button', {name: expected.actionRetry})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: expected.actionHome})).toHaveAttribute('href', '/en');
  });
});
