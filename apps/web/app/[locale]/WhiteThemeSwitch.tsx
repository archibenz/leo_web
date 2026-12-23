"use client";

import {useId, useRef} from "react";
import {useTranslations} from "next-intl";
import {Moon, Sun, SunMoon} from "lucide-react";
import {useSiteTheme} from "../../components/theme/SiteThemeProvider";
import type {
  SiteThemePreference,
  ThemeTransitionOrigin,
} from "../../lib/theme/siteTheme";
import {HAIR, MUTED} from "./wv-palette";

function originFromElement(
  el: HTMLElement | null,
): ThemeTransitionOrigin | undefined {
  if (!el) return undefined;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return undefined;
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

const OPTIONS: ReadonlyArray<{
  value: SiteThemePreference;
  labelKey: "light" | "auto" | "dark";
  titleKey: "titleLight" | "titleAuto" | "titleDark";
  Icon: typeof Sun;
}> = [
  {value: "light", labelKey: "light", titleKey: "titleLight", Icon: Sun},
  {value: "auto", labelKey: "auto", titleKey: "titleAuto", Icon: SunMoon},
  {value: "dark", labelKey: "dark", titleKey: "titleDark", Icon: Moon},
];

export default function WhiteThemeSwitch({
  variant = "footer",
}: {
  variant?: "footer" | "account";
}) {
  const {preference, setPreference, resolved, source} = useSiteTheme();
  const t = useTranslations("white.theme");
  const groupId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  const activeIndex = Math.max(
    0,
    OPTIONS.findIndex((o) => o.value === preference),
  );

  const onKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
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
    const target = OPTIONS[nextIndex]!;
    const targetBtn =
      groupRef.current?.querySelector<HTMLButtonElement>(
        `button[data-theme-option="${target.value}"]`,
      ) ?? null;
    setPreference(target.value, originFromElement(targetBtn));
    targetBtn?.focus();
  };

  const statusText =
    source === null || resolved === null
      ? null
      : source === "manual"
        ? t(resolved === "dark" ? "hintDark" : "hintLight")
        : source === "time"
          ? t(resolved === "dark" ? "hintTimeDark" : "hintTimeLight")
          : t(resolved === "dark" ? "hintSystemDark" : "hintSystemLight");

  if (variant === "account") {
    return (
      <div className="rounded-[8px] border px-4 py-3.5" style={{borderColor: HAIR}}>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span
            id={groupId}
            className="text-[11px] uppercase tracking-[0.16em]"
            style={{color: MUTED}}
          >
            {t("heading")}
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
          className="wv-theme-capsule mt-3"
        >
          <div className="relative grid grid-cols-3 items-center">
            <span
              aria-hidden="true"
              className="wv-theme-thumb"
              style={{transform: `translateX(${activeIndex * 100}%)`}}
            />
            {OPTIONS.map(({value, labelKey, titleKey, Icon}, index) => {
              const active = preference === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  data-theme-option={value}
                  aria-checked={active}
                  title={t(titleKey)}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(e) => onKeyDown(e, index)}
                  onClick={(e) => setPreference(value, originFromElement(e.currentTarget))}
                  className="wv-theme-opt wv-theme-opt-hit flex min-h-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 text-[11.5px] font-medium sm:text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wv-ink)]"
                >
                  <Icon size={13.5} strokeWidth={1.7} aria-hidden="true" />
                  <span>{t(labelKey)}</span>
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
      aria-label={t("label")}
      className="wv-theme-capsule inline-flex items-center"
    >
      <div className="relative grid h-7 w-[132px] grid-cols-3 items-center">
        <span
          aria-hidden="true"
          className="wv-theme-thumb"
          style={{transform: `translateX(${activeIndex * 100}%)`}}
        />
        {OPTIONS.map(({value, labelKey, titleKey, Icon}, index) => {
          const active = preference === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              data-theme-option={value}
              aria-checked={active}
              aria-label={t(labelKey)}
              title={t(titleKey)}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => onKeyDown(e, index)}
              onClick={(e) => setPreference(value, originFromElement(e.currentTarget))}
              className="wv-theme-opt wv-theme-opt-hit flex h-7 w-full items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wv-ink)]"
            >
              <Icon size={13.5} strokeWidth={1.75} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
