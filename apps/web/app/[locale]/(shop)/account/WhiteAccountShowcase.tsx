"use client";

import Link from "@/components/loading/LoadingLink";
import {useState, useId} from "react";
import Image from "next/image";
import {ArrowRight, Eye, EyeOff, Heart, LogOut, MailCheck, ShoppingBag} from "lucide-react";
import {PageSkeleton} from "@/components/loading/PageSkeleton";
import {usePageLoading} from "@/components/loading/PageLoadingProvider";
import {useTranslations} from "next-intl";
import {useWhiteBag} from "../../../../hooks/useWhiteBag";
import {useWhiteFavourites} from "../../../../hooks/useWhiteFavourites";
import {
  useWhiteAuth,
  whiteLogin,
  whiteSendCode,
  whiteRegister,
  whiteLogout,
  whiteRetryAuth,
  WHITE_PASSWORD_RE,
} from "../../../../hooks/useWhiteAuth";
import {trackSiteEvent} from "../../../../lib/siteEvents";
import {safeNextPath} from "../../../../lib/safeNext";
import {Button} from "../../../../components/ui/button";
import OwnerTools from "../../../../components/editor/OwnerTools";
import WhiteTelegramLink from "../../../../components/account/WhiteTelegramLink";
import AccountAnalyticsAccess from "../../../../components/account/AccountAnalyticsAccess";
import WhiteTelegramLogin from "../../WhiteTelegramLogin";
import WhiteFloatingPaths from "../../WhiteFloatingPaths";
import WhiteThemeSwitch from "../../WhiteThemeSwitch";
import {WhiteAtGlyph} from "../../wv-icons";
import {INK, MUTED, HAIR, SIGNAL, FOOT} from "../../wv-palette";
import authFields from "./WhiteAccountAuthFields.module.css";

const FIELD = authFields.field;
const CTA = "w-full min-h-[48px] rounded-[6px] text-[12px] uppercase tracking-[0.16em]";

function userMonogram(name: string | undefined, email: string | undefined): string {
  const source = (name || email || "R").trim();
  return Array.from(source)[0]?.toUpperCase() ?? "R";
}

export default function WhiteAccountShowcase({locale}: {locale: string}) {
  const {count} = useWhiteBag();
  const {count: favCount} = useWhiteFavourites();
  const {user, ready, authError, logoutError, isLoggingOut} = useWhiteAuth();
  usePageLoading(!ready || isLoggingOut);
  const t = useTranslations("white.account");
  const ta = useTranslations("auth");
  const tf = useTranslations("white.footer");

  const [tab, setTab] = useState<"in" | "up">("in");
  const tabsId = useId();
  const passwordHintId = useId();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [firstName, setFirstName] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);

  const submitSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await whiteLogin(email, password);
    if (!r.ok) {
      setError(t("errCredentials"));
      setBusy(false);
      return;
    }
    const next = safeNextPath(
      new URLSearchParams(window.location.search).get("next"),
      window.location.origin,
    );
    const pathname = next ? new URL(next, window.location.origin).pathname : null;
    if (next && pathname !== "/analytics" && !pathname?.startsWith("/analytics/")) {
      window.location.assign(next);
      return;
    }
    setBusy(false);
  };

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    const r = await whiteSendCode(email);
    if (r.ok) setCodeSent(true);
    else setError(t("errCode"));
    setBusy(false);
  };

  const submitSignUpStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !email) return;
    await sendCode();
  };

  const submitSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const name = firstName.trim();
    if (name.length < 2 || name.length > 40) {
      setError(t("errName"));
      return;
    }
    if (!WHITE_PASSWORD_RE.test(password)) {
      setError(t("errPassword"));
      return;
    }
    setBusy(true);
    const r = await whiteRegister({email, code, firstName: name, password});
    if (r.ok) trackSiteEvent("signup");
    else setError(t("errRegister"));
    setBusy(false);
  };

  const emailField = (
    <label className="block">
      <span className="block text-[13px] font-medium" style={{color: INK}}>
        {t("email")}
      </span>
      <span className={authFields.inputRow}>
        <span style={{color: MUTED}}><WhiteAtGlyph /></span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          spellCheck={false}
          enterKeyHint={tab === "up" && !codeSent ? "send" : "next"}
          required
          placeholder={t("emailPlaceholder")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={authFields.innerInput}
        />
      </span>
    </label>
  );

  const passwordField = (autoComplete: "current-password" | "new-password", withHint: boolean) => {
    const inputId = `${tabsId}-${autoComplete}`;
    return (
      <div>
        <label htmlFor={inputId} className="block text-[13px] font-medium" style={{color: INK}}>
          {t("password")}
        </label>
        <div className={authFields.inputRow}>
          <input
            id={inputId}
            type={showPassword ? "text" : "password"}
            name={autoComplete === "new-password" ? "new-password" : "password"}
            autoComplete={autoComplete}
            enterKeyHint="done"
            required
            aria-describedby={withHint ? passwordHintId : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={authFields.innerInput}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-pressed={showPassword}
            aria-label={showPassword ? t("hidePassword") : t("showPassword")}
            className={authFields.eyeBtn}
          >
            {showPassword ? (
              <EyeOff size={16} strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Eye size={16} strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
        </div>
        {withHint && (
          <p id={passwordHintId} className="mt-1.5 text-[12px] leading-snug" style={{color: MUTED}}>
            {t("passwordHint")}
          </p>
        )}
      </div>
    );
  };

  return (
    <main id="wv-main" tabIndex={-1} style={{outline: "none"}} className="relative flex-1 lg:grid lg:min-h-[680px] lg:grid-cols-2">
      {/* Decorative left column — intentionally stays out of tab order and a11y tree */}
      <aside
        data-wv-decor
        aria-hidden="true"
        className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between"
        style={{background: FOOT, borderRight: `1px solid ${HAIR}`, contain: "layout paint", isolation: "isolate"}}
      >
        <div className="absolute inset-0">
          <WhiteFloatingPaths position={1} />
        </div>
        <div
          className="absolute inset-0"
          style={{background: `linear-gradient(to bottom, transparent 0%, transparent 72%, ${FOOT} 100%)`}}
        />
        <div className="relative p-12">
          <Image src="/logos/name-black.svg" alt="" width={1026} height={162} className="wv-logo-light h-[15px] w-auto" />
          <Image src="/logos/name-white.svg" alt="" width={1026} height={162} className="wv-logo-dark h-[15px] w-auto" />
        </div>
        <div className="relative p-12">
          <p className="font-display text-[clamp(26px,2vw_+_16px,38px)] font-light leading-[1.15] tracking-[-0.01em]" style={{color: INK}}>
            {tf("tagline")}
          </p>
        </div>
      </aside>

      <div className={`relative flex flex-col justify-center px-4 py-10 sm:px-10 sm:py-16 lg:px-14 ${authFields.shell}`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="absolute -right-24 -top-56 h-[560px] w-[460px] rounded-full"
            style={{background: "radial-gradient(50% 50% at 50% 50%, var(--wv-glow-1) 0%, var(--wv-glow-2) 60%, transparent 100%)"}}
          />
          <div
            className="absolute -right-10 -top-72 h-[620px] w-[240px] rounded-full"
            style={{background: "radial-gradient(50% 50% at 50% 50%, var(--wv-glow-1) 0%, var(--wv-glow-2) 70%, transparent 100%)"}}
          />
        </div>

        <div className="relative mx-auto w-full max-w-[448px]">
          {!ready ? (
            <div className={`${authFields.card} min-h-[560px]`}>
              <p className="mb-3 text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{t("eyebrow")}</p>
              <h1 className="font-display text-[clamp(28px,2vw_+_16px,34px)] font-normal leading-[1.1] tracking-[-0.02em]">{t("title")}</h1>
              <p role="status" className="mt-4 text-[14px] leading-relaxed" style={{color: MUTED}}>{ta("checkingSession")}</p>
              <div aria-hidden="true" className="mt-6"><PageSkeleton kind="account" embedded /></div>
            </div>
          ) : isLoggingOut ? (
            <div className={`${authFields.card} min-h-[260px]`}>
              <p role="status" className="text-[14px]" style={{color: MUTED}}>{ta("loggingOut")}</p>
            </div>
          ) : logoutError || authError ? (
            <div className={`${authFields.card} wv-account-enter`}>
              <p className="mb-3 text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{t("eyebrow")}</p>
              <h1 className="font-display text-[clamp(28px,2vw_+_16px,34px)] font-normal leading-[1.1] tracking-[-0.02em]">{t("title")}</h1>
              <p role="alert" className="mt-4 text-[14px] leading-relaxed" style={{color: MUTED}}>
                {ta(logoutError ? "errors.logoutFailed" : "errors.verificationUnavailable")}
              </p>
              <Button type="button" variant="white" className={`${CTA} mt-6`} disabled={busy} onClick={async () => {
                setBusy(true);
                if (logoutError) await whiteLogout();
                else await whiteRetryAuth();
                setBusy(false);
              }}>
                {ta(logoutError ? "retryLogout" : "retryVerification")}
              </Button>
            </div>
          ) : user ? (
            <div className="wv-account-enter">
              <div className={authFields.card}>
                <div className="flex items-center gap-3.5">
                  <div
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-[15px] font-medium"
                    style={{
                      borderColor: HAIR,
                      background: "var(--wv-surface, #faf8f4)",
                      color: INK,
                    }}
                  >
                    {userMonogram(user.name, user.email)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] uppercase tracking-[0.18em]" style={{color: MUTED}}>
                      {t("eyebrow")}
                    </p>
                    <h1 className="mt-0.5 truncate font-display text-[clamp(24px,1.5vw_+_16px,30px)] font-normal leading-[1.15] tracking-[-0.02em]">
                      {t("hello")} {user.name}
                    </h1>
                  </div>
                </div>

                <p className="mt-4 border-t pt-3.5 text-[13px]" style={{borderColor: HAIR, color: MUTED}}>
                  {t("loggedInAs")} <span className="font-medium" style={{color: INK}}>{user.email}</span>
                </p>

                <div className="mt-6">
                  <p className="mb-2.5 text-[11px] uppercase tracking-[0.18em]" style={{color: MUTED}}>
                    {t("links")}
                  </p>
                  <div className="divide-y overflow-hidden rounded-[6px] border" style={{borderColor: HAIR}}>
                    <Link
                      href={`/${locale}/favourites`}
                      className="flex min-h-[52px] items-center justify-between gap-3 px-4 transition-colors hover:bg-[var(--wv-surface-hover)]"
                      style={{color: INK}}
                    >
                      <span className="flex items-center gap-3 text-[14px]">
                        <Heart size={16} strokeWidth={1.6} aria-hidden="true" style={{color: MUTED}} />
                        <span>{t("favourites")}</span>
                      </span>
                      <span className="flex items-center gap-2 text-[12px] tabular-nums" style={{color: MUTED}}>
                        {favCount > 0 && (
                          <span
                            className="rounded-full border px-2 py-0.5 text-[11px]"
                            style={{borderColor: HAIR, color: INK, background: "var(--wv-surface, #faf8f4)"}}
                          >
                            {favCount}
                          </span>
                        )}
                        <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                    </Link>
                    <Link
                      href={`/${locale}/bag`}
                      className="flex min-h-[52px] items-center justify-between gap-3 px-4 transition-colors hover:bg-[var(--wv-surface-hover)]"
                      style={{color: INK}}
                    >
                      <span className="flex items-center gap-3 text-[14px]">
                        <ShoppingBag size={16} strokeWidth={1.6} aria-hidden="true" style={{color: MUTED}} />
                        <span>{t("bag")}</span>
                      </span>
                      <span className="flex items-center gap-2 text-[12px] tabular-nums" style={{color: MUTED}}>
                        {count > 0 && (
                          <span
                            className="rounded-full border px-2 py-0.5 text-[11px]"
                            style={{borderColor: HAIR, color: INK, background: "var(--wv-surface, #faf8f4)"}}
                          >
                            {count}
                          </span>
                        )}
                        <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                      </span>
                    </Link>
                  </div>
                </div>

                <div className="mt-5">
                  <WhiteThemeSwitch variant="account" />
                </div>

                <OwnerTools locale={locale} />
                <AccountAnalyticsAccess userId={user.id} locale={locale} refreshKey={analyticsRefreshKey} />
                <WhiteTelegramLink
                  userId={user.id}
                  role={user.role}
                  onSignInAgain={() => {void whiteLogout();}}
                  onVerified={() => {setAnalyticsRefreshKey((value) => value + 1); void whiteRetryAuth();}}
                />

                <button
                  type="button"
                  onClick={() => {void whiteLogout();}}
                  className="wv-btn-secondary mt-7 min-h-11 w-full rounded-[6px] px-5"
                >
                  <LogOut size={15} strokeWidth={1.6} aria-hidden="true" />
                  <span>{t("signOut")}</span>
                </button>
              </div>

              {/* 152-ФЗ / GDPR Art. 17 & 20 notice — kept explicit, 13px and matching muted tone */}
              <p className="mt-10 max-w-[42ch] px-1 text-[13px] leading-relaxed" style={{color: MUTED}}>
                {t("dataRights")}{" "}
                <Link href={`/${locale}/contact`} className="wv-link">
                  <span className="wv-link-ink" style={{color: INK}}>{t("dataRightsCta")}</span>
                </Link>
              </p>
            </div>
          ) : (
            <div className={`${authFields.card} wv-account-enter ${authFields.entry}`}>
              <p className="mb-2 text-[11px] uppercase tracking-[0.2em]" style={{color: MUTED}}>{t("eyebrow")}</p>
              <h1 className="font-display text-[clamp(26px,1.8vw_+_16px,32px)] font-normal leading-[1.1] tracking-[-0.02em]">
                {t("title")}
              </h1>
              <p className="mt-2.5 text-[14px] leading-relaxed" style={{color: MUTED}}>
                {t("intro")}
              </p>

              <div role="tablist" aria-label={t("title")} className={`${authFields.tablist} mt-6`}>
                {(["in", "up"] as const).map((k) => {
                  const selected = tab === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      id={`${tabsId}-${k}`}
                      aria-controls={`${tabsId}-panel`}
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={(e) => {
                        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
                        e.preventDefault();
                        const next = e.key === "Home" ? "in" : e.key === "End" ? "up" : k === "in" ? "up" : "in";
                        setTab(next);
                        setError(null);
                        setShowPassword(false);
                        document.getElementById(`${tabsId}-${next}`)?.focus();
                      }}
                      onClick={() => {
                        setTab(k);
                        setError(null);
                        setShowPassword(false);
                      }}
                      className={`${authFields.tab} ${selected ? authFields.tabActive : ""}`}
                    >
                      {k === "in" ? t("signIn") : t("signUp")}
                    </button>
                  );
                })}
              </div>

              <div key={tab} id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`} className="wv-tabpanel">
                {tab === "in" ? (
                  <form onSubmit={submitSignIn} className="mt-6 flex flex-col gap-4">
                    {emailField}
                    {passwordField("current-password", false)}
                    <Button type="submit" disabled={busy} variant="white" size="white" className={`${CTA} mt-2`}>
                      {t("signInCta")}
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={codeSent ? submitSignUp : submitSignUpStep1} className="mt-6 flex flex-col gap-4">
                    <p className="text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>
                      {codeSent ? t("stepComplete") : t("stepEmail")}
                    </p>
                    {!codeSent ? (
                      <>
                        {emailField}
                        <Button type="submit" disabled={busy || !email} variant="white" size="white" className={`${CTA} mt-1`}>
                          {t("sendCode")}
                        </Button>
                      </>
                    ) : (
                      <>
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3.5 py-2.5 text-[12.5px]"
                          style={{borderColor: HAIR, background: "var(--wv-surface, #faf8f4)", color: INK}}
                        >
                          <p aria-live="polite" className="flex items-center gap-2" style={{color: MUTED}}>
                            <MailCheck size={15} strokeWidth={1.6} aria-hidden="true" style={{color: INK}} />
                            <span>{t("codeSent")}</span>
                          </p>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {setCodeSent(false); setError(null);}}
                              className="inline-flex min-h-11 -my-1.5 items-center px-1.5 text-[12px] underline underline-offset-4 transition-opacity hover:opacity-70"
                              style={{color: INK}}
                            >
                              {t("changeEmail")}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {void sendCode();}}
                              className="inline-flex min-h-11 -my-1.5 items-center px-1.5 text-[12px] underline underline-offset-4 transition-opacity hover:opacity-70 disabled:opacity-45"
                              style={{color: MUTED}}
                            >
                              {t("resendCode")}
                            </button>
                          </div>
                        </div>

                        {emailField}

                        <label className="block">
                          <span className="block text-[13px] font-medium" style={{color: INK}}>{t("code")}</span>
                          <input
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            enterKeyHint="next"
                            required
                            placeholder={t("codePlaceholder")}
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            className={FIELD}
                          />
                        </label>
                        <label className="block">
                          <span className="block text-[13px] font-medium" style={{color: INK}}>{t("firstName")}</span>
                          <input
                            autoComplete="given-name"
                            enterKeyHint="next"
                            required
                            placeholder={t("firstNamePlaceholder")}
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            className={FIELD}
                          />
                        </label>
                        {passwordField("new-password", true)}
                        {/* 152-ФЗ ст.9: согласие фиксируется действием — required-чекбокс */}
                        <label
                          className="flex items-start gap-3 rounded-[6px] border p-3 text-[12px] leading-relaxed"
                          style={{borderColor: HAIR, background: "var(--wv-surface, #faf8f4)", color: MUTED}}
                        >
                          <input
                            type="checkbox"
                            required
                            checked={consented}
                            onChange={(e) => setConsented(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{accentColor: INK}}
                          />
                          <span>
                            {t.rich("consent", {
                              policy: (chunks) => (
                                <Link href={`/${locale}/privacy`} className="wv-link-inline" style={{color: INK}}>{chunks}</Link>
                              ),
                              offer: (chunks) => (
                                <Link href={`/${locale}/offer`} className="wv-link-inline" style={{color: INK}}>{chunks}</Link>
                              ),
                            })}
                          </span>
                        </label>
                        <Button type="submit" disabled={busy} variant="white" size="white" className={`${CTA} mt-1`}>
                          {t("signUpCta")}
                        </Button>
                      </>
                    )}
                  </form>
                )}
              </div>

              <p aria-live="polite" className="mt-4 min-h-5 text-[13px]" style={{color: SIGNAL}}>
                {error ?? ""}
              </p>

              <div className={authFields.telegram}><WhiteTelegramLogin /></div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
