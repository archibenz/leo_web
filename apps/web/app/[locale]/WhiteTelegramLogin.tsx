"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {useTranslations} from "next-intl";
import {apiFetch} from "../../lib/api";
import {useWhiteAuth, whiteAdoptToken, whiteRetryAuth} from "../../hooks/useWhiteAuth";
import {MUTED, SIGNAL, HAIR} from "./wv-palette";

const TG_TOKEN_KEY = "tg_init_token";
const TG_LINK_KEY = "tg_init_deep_link";
const POLL_MS = 2500;
const MAX_ATTEMPTS = 120; // ~5 minutes

type TgStatus = "idle" | "starting" | "waiting" | "confirmed" | "expired" | "error";
type TgFlow = {token: string; deepLink: string | null};

function safeDeepLink(value: string | null, token: string): string | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && url.host === "t.me" && !url.username && !url.password
      && /^\/[A-Za-z0-9_]+$/.test(url.pathname) && url.searchParams.get("start") === `auth_${token}`
      ? url.href : null;
  } catch {return null;}
}

function readSaved(): TgFlow | null {
  try {
    const token = localStorage.getItem(TG_TOKEN_KEY);
    return token ? {token, deepLink: safeDeepLink(localStorage.getItem(TG_LINK_KEY), token)} : null;
  } catch {
    return null;
  }
}

function writeSaved(flow: TgFlow): void {
  try {
    localStorage.setItem(TG_TOKEN_KEY, flow.token);
    if (flow.deepLink) localStorage.setItem(TG_LINK_KEY, flow.deepLink);
    else localStorage.removeItem(TG_LINK_KEY);
  } catch {
    /* storage unavailable — the in-memory flow still works */
  }
}

function clearSaved(token: string): void {
  try {
    if (localStorage.getItem(TG_TOKEN_KEY) !== token) return;
    localStorage.removeItem(TG_TOKEN_KEY);
    localStorage.removeItem(TG_LINK_KEY);
  } catch { /* storage unavailable */ }
}

export default function WhiteTelegramLogin() {
  const t = useTranslations("white.account");
  const auth = useWhiteAuth();
  const authRef = useRef(auth);
  authRef.current = auth;
  const [status, setStatus] = useState<TgStatus>("idle");
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const generation = useRef(0);
  const flowRef = useRef<TgFlow | null>(null);
  const starting = useRef(false);
  const confirmed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controller = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    generation.current++;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    controller.current?.abort();
    controller.current = null;
    flowRef.current = null;
    starting.current = false;
  }, []);

  const startPolling = useCallback((flow: TgFlow, resume = false) => {
    cancel();
    const version = generation.current;
    flowRef.current = flow;
    setDeepLink(flow.deepLink);
    setStatus("waiting");
    const deadline = Date.now() + POLL_MS * MAX_ATTEMPTS;
    const current = () => generation.current === version && !authRef.current.user
      && !authRef.current.isLoggingOut && !authRef.current.logoutError;
    const expire = () => {
      if (!current()) return;
      cancel();
      clearSaved(flow.token);
      setDeepLink(null);
      setStatus("expired");
    };
    const poll = async () => {
      timer.current = null;
      if (!current()) return;
      if (Date.now() >= deadline) {
        expire();
        return;
      }
      const request = new AbortController();
      controller.current = request;
      const timeout = setTimeout(() => request.abort(), Math.min(15_000, deadline - Date.now()));
      try {
        const data = await apiFetch<{status: "pending" | "ready"; token?: string}>(
          "/api/auth/telegram/poll",
          {headers: {Authorization: `Bearer ${flow.token}`}, skipAuthHandler: true, signal: request.signal},
        );
        if (!current()) return;
        if (data.status === "ready" && data.token) {
          cancel();
          clearSaved(flow.token);
          confirmed.current = true;
          setDeepLink(null);
          setStatus("confirmed");
          void whiteAdoptToken(data.token).catch(() => {});
          return;
        }
      } catch (err: unknown) {
        if (!current()) return;
        const code = (err as {status?: number} | null)?.status;
        if (code === 404 || code === 410) {
          expire();
          return;
        }
      } finally {
        clearTimeout(timeout);
        if (controller.current === request) controller.current = null;
      }
      if (current()) timer.current = setTimeout(() => {void poll();}, POLL_MS);
    };
    timer.current = setTimeout(() => {void poll();}, resume ? 0 : POLL_MS);
  }, [cancel]);

  useEffect(() => cancel, [cancel]);

  useEffect(() => {
    if (auth.user || auth.isLoggingOut || auth.logoutError) {
      const saved = flowRef.current ?? readSaved();
      cancel();
      if (saved) clearSaved(saved.token);
      setDeepLink(null);
      return;
    }
    if (!auth.ready || auth.authError || starting.current || flowRef.current || confirmed.current) return;
    const saved = readSaved();
    if (saved) startPolling(saved, true);
  }, [auth.ready, auth.authError, auth.user, auth.isLoggingOut, auth.logoutError, cancel, startPolling]);

  const begin = async () => {
    const session = authRef.current;
    if (starting.current || !session.ready || session.authError || session.user || session.isLoggingOut || session.logoutError) return;
    const previous = flowRef.current ?? readSaved();
    cancel();
    if (previous) clearSaved(previous.token);
    const version = generation.current;
    const request = new AbortController();
    controller.current = request;
    starting.current = true;
    confirmed.current = false;
    setDeepLink(null);
    setStatus("starting");
    const current = () => generation.current === version && !authRef.current.user
      && !authRef.current.isLoggingOut && !authRef.current.logoutError;
    try {
      const data = await apiFetch<{token: string; deepLink: string}>(
        "/api/auth/telegram/init",
        {method: "POST", skipAuthHandler: true, signal: request.signal},
      );
      if (!current()) return;
      const link = safeDeepLink(data.deepLink, data.token);
      if (!link) throw new Error("Invalid Telegram handoff");
      const flow = {token: data.token, deepLink: link};
      writeSaved(flow);
      startPolling(flow);
      try {window.open(link, "_blank", "noopener,noreferrer");} catch { /* manual handoff */ }
    } catch {
      if (current()) {
        starting.current = false;
        controller.current = null;
        setStatus("error");
      }
    }
  };

  const sessionBlocked = !auth.ready || !!auth.user || auth.isLoggingOut || auth.logoutError;
  const actionClass = "wv-btn-secondary mt-4 min-h-[48px] w-full rounded-[6px] px-5 disabled:opacity-60";

  return (
    <div className="mt-5">
      <div className="flex items-center gap-3.5" aria-hidden="true">
        <span className="h-px flex-1" style={{background: HAIR}} />
        <span className="text-[11px] uppercase tracking-[0.16em]" style={{color: MUTED}}>{t("orDivider")}</span>
        <span className="h-px flex-1" style={{background: HAIR}} />
      </div>
      {status === "waiting" && deepLink ? (
        <a href={deepLink} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          className={actionClass}>
          <span className="relative z-[1]">{t("tgOpenTelegram")}</span>
        </a>
      ) : (
      <button
        type="button"
        onClick={status === "confirmed" ? () => {void whiteRetryAuth().catch(() => {});} : begin}
        disabled={sessionBlocked || status === "starting" || (status !== "confirmed" && auth.authError)}
        className={actionClass}
      >
        <span className="relative z-[1] inline-flex items-center gap-2.5">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M21.9 4.6 18.9 19c-.2 1-.8 1.2-1.6.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-.9.5l.3-4.6 8.4-7.6c.4-.3-.1-.5-.6-.2L7.4 13.1 2.9 11.7c-1-.3-1-1 .2-1.4l17.5-6.8c.8-.3 1.5.2 1.3 1.1z" />
          </svg>
          {status === "confirmed" ? t("tgCheckSession") : status === "waiting" ? t("tgRestart") : t("tgSignIn")}
        </span>
      </button>
      )}
      {(status === "waiting" || status === "confirmed") && (
        <p className="mt-2.5 text-[12px] leading-relaxed" style={{color: MUTED}} aria-live="polite">
          {status === "confirmed" ? t("tgConfirmed") : t("tgHint")}
        </p>
      )}
      {(status === "expired" || status === "error") && (
        <p className="mt-2.5 text-[12px] leading-relaxed" role="alert" style={{color: SIGNAL}}>
          {status === "expired" ? t("tgExpired") : t("tgError")}
        </p>
      )}
    </div>
  );
}
