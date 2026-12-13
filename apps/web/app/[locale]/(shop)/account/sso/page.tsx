'use client';
import {useEffect, useRef, useState} from 'react';
import {apiFetch} from '../../../../../lib/api';
import {callbackCode} from '../../../../../lib/crosshost-sso';

export default function SsoCallback() {
  const started = useRef(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const value = callbackCode(new URLSearchParams(window.location.search));
    window.history.replaceState(null, '', window.location.pathname);
    if (!value || window.location.origin !== 'https://reinasleo.com' || window.location.pathname !== '/ru/account/sso') { setFailed(true); return; }
    void apiFetch<{status: string}>('/api/auth/sso/complete', {method: 'POST', body: JSON.stringify(value), skipBearer: true, skipAuthHandler: true, referrerPolicy: 'no-referrer'})
      .then((q) => {
        if (!['signed_in', 'already_signed_in', 'recognized'].includes(q.status)) throw new Error('sso_invalid_response');
        window.location.replace('/ru/account');
      }).catch(() => setFailed(true));
  }, []);
  return <main className="p-8"><p role="status">{failed ? 'Существующий вход не подтверждён.' : 'Подтверждаем существующий вход…'}</p>
    {failed ? <a href="/ru/account">Вернуться ко входу на сайте</a> : null}</main>;
}
