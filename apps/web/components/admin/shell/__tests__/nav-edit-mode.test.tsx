import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import {render, screen, cleanup} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {ReactNode} from 'react';
import {setViewport} from '../../../editor/__tests__/viewport';
import {NavEditMode} from '../nav-edit-mode';

// Пункт «Режим правки» (`site-edit`) в боковой панели админки — второй
// выключатель рядом с тем, что на странице аккаунта. В Wave 2 он рендерится
// внутри группы «Товары и поставки» (не «Финансы»), а правка витрины по-прежнему
// доступна только на компьютере и только администратору.

vi.mock('next-intl', () => ({useTranslations: () => (key: string) => key}));

const editMode = {isAdmin: true, on: true, toggle: vi.fn()};
vi.mock('@/components/editor/useEditMode', () => ({useEditMode: () => editMode}));

vi.mock('@/components/ui/sidebar', () => ({
  SidebarMenu: ({children}: {children: ReactNode}) => <ul>{children}</ul>,
  SidebarMenuItem: ({children}: {children: ReactNode}) => <li>{children}</li>,
}));
vi.mock('../app-shared', () => ({
  CustomMenuButton: ({
    children,
    isActive,
    tooltip,
    ...rest
  }: {
    children: ReactNode;
    isActive?: boolean;
    tooltip?: string;
  }) => (
    <button type="button" data-active={isActive ? 'true' : undefined} title={tooltip} {...rest}>
      {children}
    </button>
  ),
}));

beforeEach(() => {
  editMode.isAdmin = true;
  editMode.on = true;
  editMode.toggle.mockClear();
});

afterEach(cleanup);

describe('пункт режима правки в панели админки', () => {
  it('390 px: пункта нет, даже когда режим уже включён', () => {
    setViewport(390);
    render(<NavEditMode />);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('1280 px: пункт на месте, отражает aria-checked и вызывает toggle при клике', async () => {
    setViewport(1280);
    const user = userEvent.setup();
    render(<NavEditMode />);

    const toggleBtn = screen.getByRole('switch');
    expect(toggleBtn).toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute('aria-checked', 'true');
    expect(toggleBtn).toHaveAttribute('data-active', 'true');
    expect(toggleBtn).toHaveTextContent('editModeOn');

    await user.click(toggleBtn);
    expect(editMode.toggle).toHaveBeenCalledTimes(1);
  });

  it('1280 px: при выключенном режиме показывает editModeOff и aria-checked="false"', () => {
    setViewport(1280);
    editMode.on = false;
    render(<NavEditMode />);

    const toggleBtn = screen.getByRole('switch');
    expect(toggleBtn).toHaveAttribute('aria-checked', 'false');
    expect(toggleBtn).not.toHaveAttribute('data-active');
    expect(toggleBtn).toHaveTextContent('editModeOff');
  });

  it('1280 px, но не владелец — пункта нет', () => {
    setViewport(1280);
    editMode.isAdmin = false;
    render(<NavEditMode />);
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
