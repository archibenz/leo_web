"use client";

import {useId, useRef, type KeyboardEvent, type RefObject} from "react";
import {useTranslations} from "next-intl";
import {Moon, Sun, SunMoon, type LucideIcon} from "lucide-react";
import {useSiteTheme} from "../../components/theme/SiteThemeProvider";
import type {
  SiteThemePreference,
  ThemeTransitionOrigin,
} from "../../lib/theme/siteTheme";
import {useLiquidLens} from "@/lib/use-liquid-lens";
import {cn} from "@/lib/utils";
import {HAIR, MUTED} from "./wv-palette";

export type WhiteThemeSwitchVariant = "footer" | "account" | "menu";

export interface WhiteThemeSwitchProps {
  variant?: WhiteThemeSwitchVariant;
  className?: string;
  navId?: string;
}

interface WhiteThemeLabels {
  label: string;
  heading: string;
  light: string;
  auto: string;
  dark: string;
  titleLight: string;
  titleAuto: string;
  titleDark: string;
  hintLight: string;
  hintDark: string;
  hintSystemLight: string;
  hintSystemDark: string;
  hintTimeLight: string;
  hintTimeDark: string;
}

const MENU_RU_LABELS: WhiteThemeLabels = {
  label: "Тема оформления",
  heading: "Оформление",
  light: "Светлая",
  auto: "Авто",
  dark: "Тёмная",
  titleLight: "Светлая тема",
  titleAuto: "Авто (как на устройстве)",
  titleDark: "Тёмная тема",
  hintLight: "Светлая",
  hintDark: "Тёмная",
  hintSystemLight: "Как на устройстве · сейчас светлая",
  hintSystemDark: "Как на устройстве · сейчас тёмная",
  hintTimeLight: "По времени (20:00–07:00) · сейчас светлая",
  hintTimeDark: "По времени (20:00–07:00) · сейчас тёмная",
};

const OPTIONS: ReadonlyArray<{
  value: SiteThemePreference;
  labelKey: "light" | "auto" | "dark";
  titleKey: "titleLight" | "titleAuto" | "titleDark";
  Icon: LucideIcon;
}> = [
  {value: "light", labelKey: "light", titleKey: "titleLight", Icon: Sun},
  {value: "auto", labelKey: "auto", titleKey: "titleAuto", Icon: SunMoon},
  {value: "dark", labelKey: "dark", titleKey: "titleDark", Icon: Moon},
];

const THEME_VALUES: readonly SiteThemePreference[] = OPTIONS.map((o) => o.value);

function activeIconClass(
  value: SiteThemePreference,
  active: boolean,
): string | undefined {
  if (!active) return undefined;
  return value === "light"
    ? "analytics-icon-sun"
    : value === "auto"
      ? "analytics-icon-auto"
      : "analytics-icon-moon";
}

function originFromElement(
  el: HTMLElement | null,
): ThemeTransitionOrigin | undefined {
  if (!el || typeof el.getBoundingClientRect !== "function") return undefined;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return undefined;
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function WhiteThemeSwitchView({
  variant,
  className,
  navId,
  labels,
}: {
  variant: WhiteThemeSwitchVariant;
  className?: string;
  navId?: string;
  labels: WhiteThemeLabels;
}) {
  const {preference, setPreference, resolved, source, hasExplicitPreference} =
    useSiteTheme();
  const groupId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  // Inside /ru/admin (variant="menu"), an unpersisted session follows OS dark/light mode,
  // so visually highlight "auto" until the user makes an explicit choice.
  const displayedPref: SiteThemePreference =
    variant === "menu" && hasExplicitPreference === false ? "auto" : preference;

  const activeIndex = Math.max(
    0,
    OPTIONS.findIndex((o) => o.value === displayedPref),
  );

  const selectOption = (
    value: SiteThemePreference,
    buttonEl: HTMLButtonElement | null,
  ) => {
    setPreference(value, originFromElement(buttonEl));
  };

  const {
    trackRef,
    thumbRef,
    registerItem,
    isDragging,
    isLensReady,
    trackHandlers,
  } = useLiquidLens<SiteThemePreference>({
    value: displayedPref,
    values: THEME_VALUES,
    navId: navId ?? `theme-switch-${variant}`,
    onSelect: (val, el) =>
      selectOption(val, (el as HTMLButtonElement | null) ?? null),
  });

  const onKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + OPTIONS.length) % OPTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = OPTIONS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    event.stopPropagation();
    const target = OPTIONS[nextIndex];
    if (!target) return;
    const targetBtn =
      groupRef.current?.querySelector<HTMLButtonElement>(
        `button[data-theme-option="${target.value}"]`,
      ) ?? null;
    targetBtn?.focus();
    selectOption(target.value, targetBtn);
  };

  const statusText =
    source === null || resolved === null
      ? null
      : source === "manual"
        ? resolved === "dark"
          ? labels.hintDark
          : labels.hintLight
        : source === "time"
          ? resolved === "dark"
            ? labels.hintTimeDark
            : labels.hintTimeLight
          : resolved === "dark"
            ? labels.hintSystemDark
            : labels.hintSystemLight;

  const thumbStyle = isLensReady
    ? undefined
    : {transform: `translateX(${activeIndex * 100}%)`};

  if (variant === "menu") {
    return (
      <div className={cn("px-0 py-1", className)}>
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label={labels.label}
          className="analytics-theme-capsule p-1"
        >
          <div
            ref={trackRef as RefObject<HTMLDivElement>}
            onPointerDown={trackHandlers.onPointerDown}
            onClickCapture={trackHandlers.onClickCapture}
            className={cn(
              "relative grid grid-cols-3 items-center",
              isDragging && "cursor-grabbing",
            )}
          >
            <span
              ref={thumbRef}
              aria-hidden="true"
              className="analytics-theme-thumb pointer-events-none z-20 overflow-hidden"
              style={thumbStyle}
            >
              <span data-glass-rim="true" className="analytics-glass-rim" />
            </span>
            {OPTIONS.map(({value, labelKey, titleKey, Icon}, index) => {
              const active = index === activeIndex;
              return (
                <button
                  key={value}
                  ref={registerItem(value)}
                  type="button"
                  role="radio"
                  data-theme-option={value}
                  data-glass-key={value}
                  aria-checked={active}
                  title={labels[titleKey]}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onClick={(e) => selectOption(value, e.currentTarget)}
                  className="analytics-theme-opt analytics-theme-opt-hit relative z-10 flex min-h-[34px] w-full items-center justify-center gap-1 whitespace-nowrap rounded-full px-1.5 text-xs font-medium leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon
                    key={active ? `${value}-on` : value}
                    size={12.5}
                    strokeWidth={1.7}
                    aria-hidden="true"
                    className={activeIconClass(value, active)}
                  />
                  <span>{labels[labelKey]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "account") {
    return (
      <div
        className={cn("rounded-[8px] border px-4 py-3.5", className)}
        style={{borderColor: HAIR}}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span
            id={groupId}
            className="text-[11px] uppercase tracking-[0.16em]"
            style={{color: MUTED}}
          >
            {labels.heading}
          </span>
          {statusText && (
            <span className="text-[11px]" style={{color: MUTED}}>
              {statusText}
            </span>
          )}
        </div>
        <div
          ref={groupRef}
          role="radiogroup"
          aria-labelledby={groupId}
          className="analytics-theme-capsule mt-3 p-1"
        >
          <div
            ref={trackRef as RefObject<HTMLDivElement>}
            onPointerDown={trackHandlers.onPointerDown}
            onClickCapture={trackHandlers.onClickCapture}
            className={cn(
              "relative grid grid-cols-3 items-center",
              isDragging && "cursor-grabbing",
            )}
          >
            <span
              ref={thumbRef}
              aria-hidden="true"
              className="analytics-theme-thumb pointer-events-none z-20 overflow-hidden"
              style={thumbStyle}
            >
              <span data-glass-rim="true" className="analytics-glass-rim" />
            </span>
            {OPTIONS.map(({value, labelKey, titleKey, Icon}, index) => {
              const active = index === activeIndex;
              return (
                <button
                  key={value}
                  ref={registerItem(value)}
                  type="button"
                  role="radio"
                  data-theme-option={value}
                  data-glass-key={value}
                  aria-checked={active}
                  title={labels[titleKey]}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onClick={(e) => selectOption(value, e.currentTarget)}
                  className="analytics-theme-opt wv-theme-opt-hit relative z-10 flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11.5px] font-medium leading-none sm:text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wv-ink)]"
                >
                  <Icon
                    key={active ? `${value}-on` : value}
                    size={13.5}
                    strokeWidth={1.7}
                    aria-hidden="true"
                    className={activeIconClass(value, active)}
                  />
                  <span>{labels[labelKey]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={labels.label}
      className={cn(
        "analytics-theme-capsule inline-flex items-center p-1",
        className,
      )}
    >
      <div
        ref={trackRef as RefObject<HTMLDivElement>}
        onPointerDown={trackHandlers.onPointerDown}
        onClickCapture={trackHandlers.onClickCapture}
        className={cn(
          "relative grid h-7 w-[132px] grid-cols-3 items-center",
          isDragging && "cursor-grabbing",
        )}
      >
        <span
          ref={thumbRef}
          aria-hidden="true"
          className="analytics-theme-thumb pointer-events-none z-20 overflow-hidden"
          style={thumbStyle}
        >
          <span data-glass-rim="true" className="analytics-glass-rim" />
        </span>
        {OPTIONS.map(({value, labelKey, titleKey, Icon}, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={value}
              ref={registerItem(value)}
              type="button"
              role="radio"
              data-theme-option={value}
              data-glass-key={value}
              aria-checked={active}
              aria-label={labels[labelKey]}
              title={labels[titleKey]}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => onKeyDown(e, index)}
              onClick={(e) => selectOption(value, e.currentTarget)}
              className="analytics-theme-opt wv-theme-opt-hit relative z-10 flex h-7 w-full items-center justify-center rounded-full font-medium leading-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wv-ink)]"
            >
              <Icon
                key={active ? `${value}-on` : value}
                size={13.5}
                strokeWidth={1.75}
                aria-hidden="true"
                className={activeIconClass(value, active)}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WhiteThemeSwitchIntl({
  variant,
  className,
  navId,
}: {
  variant: "footer" | "account";
  className?: string;
  navId?: string;
}) {
  const t = useTranslations("white.theme");
  const labels: WhiteThemeLabels = {
    label: t("label"),
    heading: t("heading"),
    light: t("light"),
    auto: t("auto"),
    dark: t("dark"),
    titleLight: t("titleLight"),
    titleAuto: t("titleAuto"),
    titleDark: t("titleDark"),
    hintLight: t("hintLight"),
    hintDark: t("hintDark"),
    hintSystemLight: t("hintSystemLight"),
    hintSystemDark: t("hintSystemDark"),
    hintTimeLight: t("hintTimeLight"),
    hintTimeDark: t("hintTimeDark"),
  };

  return (
    <WhiteThemeSwitchView
      variant={variant}
      className={className}
      navId={navId}
      labels={labels}
    />
  );
}

export default function WhiteThemeSwitch({
  variant = "footer",
  className,
  navId,
}: WhiteThemeSwitchProps) {
  if (variant === "menu") {
    return (
      <WhiteThemeSwitchView
        variant="menu"
        className={className}
        navId={navId}
        labels={MENU_RU_LABELS}
      />
    );
  }

  return (
    <WhiteThemeSwitchIntl
      variant={variant}
      className={className}
      navId={navId}
    />
  );
}
