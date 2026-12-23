import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {ReactNode} from 'react';
import {NavUser} from '../nav-user';

const mocks = vi.hoisted(() => ({
  logout: vi.fn(),
  user: {
    name: 'Admin fixture',
    email: 'admin@example.test',
    role: 'admin',
  } as {name?: string; email?: string | null; role?: string} | null,
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({user: mocks.user, logout: mocks.logout}),
}));

vi.mock('next-intl', () => ({useTranslations: () => (key: string) => key}));

vi.mock('@/components/loading/LoadingLink', () => ({
  default: ({children, href}: {children: ReactNode; href: string}) => (
    <a data-loading-link="true" href={href}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/ui/dropdown-menu', () => {
  const Box = ({
    children,
    className,
    'data-testid': testId,
  }: {
    children: ReactNode;
    className?: string;
    'data-testid'?: string;
  }) => (
    <div className={className} data-testid={testId}>
      {children}
    </div>
  );
  return {
    DropdownMenu: Box,
    DropdownMenuContent: ({
      children,
      className,
      sideOffset,
    }: {
      children: ReactNode;
      className?: string;
      sideOffset?: number;
    }) => (
      <div
        data-testid="dropdown-content"
        data-side-offset={sideOffset}
        className={className}
      >
        {children}
      </div>
    ),
    DropdownMenuGroup: ({children}: {children: ReactNode}) => (
      <div data-testid="dropdown-group">{children}</div>
    ),
    DropdownMenuLabel: ({children, className}: {children: ReactNode; className?: string}) => (
      <div data-testid="dropdown-label" className={className}>
        {children}
      </div>
    ),
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuTrigger: ({children}: {children: ReactNode}) => (
      <div data-testid="dropdown-trigger">{children}</div>
    ),
    DropdownMenuItem: ({
      children,
      onSelect,
      disabled,
      variant,
    }: {
      children: ReactNode;
      onSelect?: (e: {preventDefault: () => void}) => void;
      disabled?: boolean;
      variant?: string;
    }) =>
      onSelect ? (
        <button
          type="button"
          disabled={disabled}
          data-variant={variant}
          onClick={() => onSelect({preventDefault: () => {}})}
        >
          {children}
        </button>
      ) : (
        <div data-testid="dropdown-item">{children}</div>
      ),
  };
});

const originalLocation = window.location;

function stubLocation(href: string) {
  const location = {href};
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: location,
  });
  return location;
}

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: originalLocation,
  });
  vi.unstubAllGlobals();
  mocks.logout.mockReset();
  mocks.user = {
    name: 'Admin fixture',
    email: 'admin@example.test',
    role: 'admin',
  };
});

describe('NavUser (Analytics parity + site admin shell)', () => {
  it('satisfies static styling and hygiene checks (trigger sizing, rounded-2xl dropdown, no dark:, no bare accent, no useRouter)', () => {
    const src = readFileSync(join(__dirname, '..', 'nav-user.tsx'), 'utf8');
    expect(src).toContain('size-11 sm:size-9');
    expect(src).toContain('hover:!transform-none active:!transform-none');
    expect(src).toContain('w-72');
    expect(src).toContain('max-h-[calc(100dvh-5rem)] overflow-y-auto');
    expect(src).toContain('rounded-2xl');
    expect(src).toContain('p-2 shadow-xl');
    expect(src).not.toContain('useRouter');
    expect(src).not.toMatch(/\bdark:[a-z[]/);
    expect(src).not.toMatch(/\b(?:bg|text|border)-accent(?!-foreground)\b/);
  });

  it('renders profile card with role badge, Crystal Liquid Glass theme switcher, analytics-settings first in profileServiceItems (plain <a>), site links (LoadingLink), and logout', () => {
    const {container} = render(<NavUser locale="ru" />);

    const trigger = screen.getByRole('button', {name: 'Admin fixture'});
    expect(trigger.className).toContain('size-11 sm:size-9');

    const content = screen.getByTestId('dropdown-content');
    expect(content).toHaveAttribute('data-side-offset', '10');
    expect(content.className).toContain('w-72');
    expect(content.className).toContain('rounded-2xl');

    // Profile card + role badge
    expect(screen.getByText('Admin fixture')).toBeInTheDocument();
    expect(screen.getByText('admin@example.test')).toBeInTheDocument();
    expect(screen.getByText('Администратор')).toBeInTheDocument();

    // Theme switcher (variant="menu") rendered directly inside dropdown (not inside DropdownMenuItem)
    const themeGroup = screen.getByRole('radiogroup', {name: 'Тема оформления'});
    expect(themeGroup).toBeInTheDocument();
    expect(themeGroup.closest('[data-testid="dropdown-item"]')).toBeNull();
    expect(container.querySelector('.analytics-theme-thumb')).not.toBeNull();
    expect(screen.getByRole('radio', {name: 'Светлая'})).toBeInTheDocument();
    expect(screen.getByRole('radio', {name: 'Авто'})).toBeInTheDocument();
    expect(screen.getByRole('radio', {name: 'Тёмная'})).toBeInTheDocument();

    // No «Служебное» heading
    expect(screen.queryByText('Служебное')).toBeNull();

    // Links order: analytics-settings FIRST, then checklist/experiments/frozen (plain <a>), then toSite & myAccount (LoadingLink)
    const links = Array.from(content.querySelectorAll<HTMLAnchorElement>('a[href]'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/analytics/settings',
      '/analytics/finance/checklist',
      '/analytics/finance/experiments',
      '/analytics/frozen',
      '/ru',
      '/ru/account',
    ]);

    // Analytics links MUST be plain <a> (NOT LoadingLink), site links MUST use LoadingLink
    for (const analyticsLink of links.slice(0, 4)) {
      expect(analyticsLink.dataset.loadingLink).toBeUndefined();
    }
    for (const siteLink of links.slice(4)) {
      expect(siteLink.dataset.loadingLink).toBe('true');
    }
    expect(links[0]?.textContent).toContain('Настройки');
  });

  it('falls back trigger aria-label to t("myAccount") when user.name is absent (E2E fixture compatibility)', () => {
    mocks.user = {role: 'admin'};
    render(<NavUser locale="ru" />);

    expect(screen.getByRole('button', {name: 'myAccount'})).toBeInTheDocument();
    expect(screen.getByText('Аккаунт REINASLEO')).toBeInTheDocument();
    expect(screen.getByText('Администратор')).toBeInTheDocument();
  });

  it('omits profileServiceItems when signed out while keeping theme switcher and site links', () => {
    mocks.user = null;
    render(<NavUser locale="ru" />);

    expect(screen.getByText('Гость')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', {name: 'Тема оформления'})).toBeInTheDocument();
    const links = Array.from(
      screen.getByTestId('dropdown-content').querySelectorAll<HTMLAnchorElement>('a[href]'),
    );
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/ru', '/ru/account']);
  });
});

describe('admin exit navigation waits for server confirmation', () => {
  it('keeps the current page while logout is pending and shows alert after a refused exit', async () => {
    let finish!: (result: {success: boolean}) => void;
    mocks.logout.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<NavUser locale="ru" />);
    const location = stubLocation('/ru/admin');
    fireEvent.click(screen.getByRole('button', {name: 'signOut'}));
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('/ru/admin');
    await act(async () => {
      finish({success: false});
    });
    expect(location.href).toBe('/ru/admin');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Выход не подтверждён. Попробуйте ещё раз.',
    );
  });

  it('uses a full navigation only after cookie clearing succeeds', async () => {
    mocks.logout.mockResolvedValue({success: true});
    render(<NavUser locale="en" />);
    const location = stubLocation('/en/admin');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', {name: 'signOut'}));
    });
    expect(location.href).toBe('/en');
  });
});
