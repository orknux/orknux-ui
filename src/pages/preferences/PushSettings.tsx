import { useCallback, useEffect, useState } from 'react';

import { fetchMyPushDevices, removePushDevice, testPush } from '../../api/push';
import type { PushDevice } from '../../api/push';
import { FieldHint } from '../../components/FieldHint';
import { t, tf } from '../../i18n';
import { currentSubscription, pushSupported, switchOffPushHere, switchOnPush } from '../../session/push';
import styles from './PreferencesPage.module.css';

/**
 * Preferences -> Notifications -> On your devices: this browser switched on for
 * push, and the others already on. A phone's browser is the point - what the
 * bell rings for, an agent's reminder among it, then arrives in a pocket.
 * Acts at once rather than with the page's Save: switching a device on is a
 * permission the browser asks for there and then.
 */
export function PushSettings() {
  const supported = pushSupported();
  const [here, setHere] = useState<string | null>(null);
  const [devices, setDevices] = useState<PushDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setDevices(await fetchMyPushDevices().catch(() => []));
    setHere((await currentSubscription().catch(() => null))?.endpoint ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(work: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setSaid(null);
    try {
      setSaid(await work());
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not work.'));
    } finally {
      setBusy(false);
    }
  }

  const iPhone = /iPhone|iPad/.test(navigator.userAgent);
  const on = here !== null;

  return (
    <div className={styles.setting} data-testid="push-settings">
      <span className={styles.labelWithHint}>
        <span className={styles.settingLabel} id="push-notifications">{t('On your devices')}</span>
        <FieldHint label={t('On your devices')}>
          {t('Shows what the bell rings for - an agent’s reminder, an issue assigned to you, a task waiting for you - as a notification of this phone or computer, even with Orknux closed. Switch it on in each browser you want them in; open Orknux on your phone to add the phone. On an iPhone, add Orknux to the home screen first (Share, then Add to Home Screen) and open it from there.')}
        </FieldHint>
      </span>
      {!supported ? (
        <p className={styles.hint} data-testid="push-unsupported">
          {iPhone
            ? t('This browser tab cannot show notifications. Add Orknux to the home screen (Share, then Add to Home Screen), open it from there, and switch it on here.')
            : t('This browser cannot show notifications.')}
        </p>
      ) : (
        <div className={styles.options}>
          {on ? (
            <>
              <button type="button" className={styles.option} disabled={busy} data-testid="push-test"
                onClick={() => void act(async () => {
                  const took = await testPush();
                  return took === 0 ? t('No device took it - try switching it off and on again.') : tf('Sent to {count} device(s).', { count: String(took) });
                })}
              >{t('Send a test')}</button>
              <button type="button" className={styles.option} disabled={busy} data-testid="push-off"
                onClick={() => void act(async () => {
                  const mine = devices.find((one) => one.endpoint === here);
                  await switchOffPushHere();
                  if (mine !== undefined) await removePushDevice(mine.id).catch(() => false);
                  return t('Switched off in this browser.');
                })}
              >{t('Switch off here')}</button>
            </>
          ) : (
            <button type="button" className={styles.optionCurrent} disabled={busy} data-testid="push-on"
              onClick={() => void act(async () => {
                await switchOnPush();
                return t('Switched on in this browser.');
              })}
            >{t('Switch on in this browser')}</button>
          )}
        </div>
      )}
      {devices.length > 0 && (
        <ul className={styles.deviceList} data-testid="push-devices">
          {devices.map((device) => (
            <li key={device.id} className={styles.deviceRow}>
              <span>
                {device.label ?? t('A browser')}
                {device.endpoint === here && <span className={styles.hint}> · {t('this browser')}</span>}
              </span>
              <span className={styles.hint}>
                {device.lastSentAt === null ? t('nothing sent yet') : tf('last sent {when}', { when: new Date(device.lastSentAt).toLocaleString() })}
              </span>
              <button type="button" className={styles.linkButton} disabled={busy}
                onClick={() => void act(async () => {
                  await removePushDevice(device.id);
                  return t('Removed.');
                })}
              >{t('Remove')}</button>
            </li>
          ))}
        </ul>
      )}
      {said !== null && <p className={styles.hint} role="status">{said}</p>}
      {error !== null && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
