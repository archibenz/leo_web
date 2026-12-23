import type { ReactNode } from 'react';

import LoadingLink from '@/components/loading/LoadingLink';
import { actionLinkClass } from '@/components/ui/action-link';
import { LiquidGlassNav } from '@/components/ui/liquid-glass-nav';
import { cn } from '@/lib/utils';

export interface SectionSubnavItem {
  key: string;
  href: string;
  label: string;
  desktopOnly?: boolean;
}

export interface SectionSubnavProps {
  ariaLabel: string;
  items: ReadonlyArray<SectionSubnavItem>;
  activeKey: string;
  navId?: string;
  backLink?: { href: string; label: string };
  right?: ReactNode;
  className?: string;
}

export function SectionSubnav({
  ariaLabel,
  items,
  activeKey,
  navId,
  backLink,
  right,
  className,
}: SectionSubnavProps) {
  if (items.length === 0) return null;

  const hasWrapper = Boolean(backLink || right);

  const nav = (
    <LiquidGlassNav
      navId={navId}
      ariaLabel={ariaLabel}
      activeKey={activeKey}
      keys={items.map((item) => item.key)}
      className={cn(
        'inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full p-1',
        !hasWrapper && 'mb-5',
        !hasWrapper && className,
      )}
    >
      {items.map((item) => {
        const isCurrent = item.key === activeKey;
        return (
          <LoadingLink
            key={item.key}
            href={item.href}
            data-glass-key={item.key}
            aria-current={isCurrent ? 'page' : undefined}
            className={cn(
              'analytics-control relative z-10 inline-flex h-11 sm:h-9 items-center justify-center rounded-full px-4 text-xs font-medium leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
              isCurrent
                ? 'analytics-glass-thumb text-foreground'
                : 'text-muted-foreground hover:text-foreground',
              item.desktopOnly && 'hidden lg:inline-flex',
            )}
          >
            {item.label}
          </LoadingLink>
        );
      })}
    </LiquidGlassNav>
  );

  if (hasWrapper) {
    return (
      <div className={cn('mb-5 flex flex-wrap items-center justify-between gap-3', className)}>
        <div className="flex flex-wrap items-center gap-3">
          {nav}
          {backLink ? (
            <LoadingLink href={backLink.href} className={actionLinkClass({ size: 'sm' })}>
              {backLink.label}
            </LoadingLink>
          ) : null}
        </div>
        {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
      </div>
    );
  }

  return nav;
}

export type StorefrontSectionKey = 'homepage' | 'care' | 'texts' | 'socials';

export interface StorefrontSectionNavProps {
  locale: string;
  current: StorefrontSectionKey;
  right?: ReactNode;
  className?: string;
}

export function StorefrontSectionNav({
  locale,
  current,
  right,
  className,
}: StorefrontSectionNavProps) {
  return (
    <SectionSubnav
      navId="storefront-subnav"
      ariaLabel="Разделы витрины"
      activeKey={current}
      items={[
        { key: 'homepage', href: `/${locale}/admin/homepage`, label: 'Главная' },
        { key: 'care', href: `/${locale}/admin/care`, label: 'Уход' },
        { key: 'texts', href: `/${locale}/admin/texts`, label: 'Тексты' },
        { key: 'socials', href: `/${locale}/admin/socials`, label: 'Соцсети' },
      ]}
      right={right}
      className={className}
    />
  );
}
