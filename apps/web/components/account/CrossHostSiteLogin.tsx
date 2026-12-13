'use client';
import {useEffect, useRef, useState} from 'react';
import {apiFetch} from '../../lib/api';
import {oncePerVisit, peerRedirect} from '../../lib/crosshost-sso';
import {Button} from '../ui/button';

export default function CrossHostSiteLogin() {
  const started = useRef(false);
  const [busy, setBusy] = useState(false), [recognized, setRecognized] = useState(false), [failed, setFailed] = useState(false);
  async function start(interactive: boolean) {
    if (window.location.origin !== 'https://reinasleo.com') { setFailed(true); return; }
    setBusy(true);setFailed(false);
    try {
      const q = await apiFetch('/api/auth/sso/start', {method: 'POST', body: JSON.stringify({interactive}), skipBearer: true, skipAuthHandler: true, referrerPolicy: 'no-referrer'});
      const url = peerRedirect(q, 'site');
      if (url) window.location.assign(url); else window.location.reload();
    } catch { setFailed(true); setBusy(false); }
  }
  useEffect(() => {
    if (started.current || window.location.origin !== 'https://reinasleo.com') return;
    started.current = true;
    void apiFetch<{recognized: boolean}>('/api/auth/sso/status', {skipBearer: true, skipAuthHandler: true})
      .then((q) => {
        if (q.recognized === true) setRecognized(true);
        else if (q.recognized === false && oncePerVisit('site_sso_auto_at')) void start(false);
      }).catch(() => setFailed(true));
  }, []);
  async function forget() {
    setBusy(true);setFailed(false);
    try {
      await apiFetch('/api/auth/logout', {method: 'POST', skipBearer: true, skipAuthHandler: true});
      setRecognized(false);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  if (recognized) return <div className="mt-4 space-y-2">
    <p role="status" className="text-sm">Вход через Telegram аналитики распознан. Профиль покупателя можно создать отдельно, когда он понадобится; для аналитики он не нужен.</p>
    <Button type="button" variant="white" disabled={busy} onClick={() => void forget()}>Не использовать этот вход на сайте</Button>
    {failed ? <p role="alert">Выход на этом сайте не подтверждён.</p> : null}
  </div>;
  return <div className="mt-4 space-y-2">
    <Button type="button" variant="white" disabled={busy} onClick={() => void start(true)}>{busy ? 'Проверяем существующий вход…' : 'Продолжить со входом в аналитику'}</Button>
    {failed ? <p role="status" className="text-sm">Существующий вход не подтверждён. Доступны обычные способы входа ниже.</p> : null}
  </div>;
}
