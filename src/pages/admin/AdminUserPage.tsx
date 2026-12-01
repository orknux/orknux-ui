import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { fetchRoles } from '../../api/roles';
import type { Role } from '../../api/roles';
import type { SessionUser } from '../../api/session';
import {
  createUser,
  fetchUser,
  initialsOf,
  setUserEmail,
  setUserPassword,
  updateUser,
} from '../../api/users';
import { AdminSidebar } from '../../components/AdminSidebar';
import { AccessTokens } from '../../components/AccessTokens';
import { AppShell } from '../../components/AppShell';
import { DiscardButton, SaveBar } from '../../components/SaveBar';
import { useDirty } from '../../components/useDirty';
import { BackLink } from '../../components/BackLink';
import { FieldHint } from '../../components/FieldHint';
import { Loader } from '../../components/Loader';
import { shellUser } from '../../session/user';
import styles from './AdminUserPage.module.css';
import { t, tf } from '../../i18n';

export interface AdminUserPageProps {
  session: SessionUser;
  onSignOut?: () => void;
}

/**
 * One internal user: edited here, or written here for the first time.
 *
 * The same page for both, deliberately - a creation form that says less than
 * the edit page is a form somebody has to leave to finish, which is the lesson
 * the function editor already taught. No id in the path means the user does
 * not exist yet; the first save makes them.
 *
 * What is absent is a password. An internal user is an identity - somebody to
 * assign an issue to, a name to show - not a login; signing in stays with the
 * identity provider.
 *
 * An external user opens here too. Their name and username are the provider's
 * and are read-only; their address and their roles are this installation's.
 *
 * The roles were locked until they counted for something. Access was read from
 * the provider's groups alone, so the box would have saved a role, drawn it
 * under the name, and granted nothing - and the honest thing was to refuse it.
 * Now it is the answer to what a directory cannot answer for: the first
 * administrator of a new installation, somebody who needs one workspace for a
 * fortnight, anybody nobody is going to make a group for.
 */
function AdminUserView({ session, onSignOut, onDiscard }: AdminUserPageProps & { onDiscard: () => void }) {
  const { userId = '' } = useParams();
  const navigate = useNavigate();
  const creating = userId === '';

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  /**
   * Whether the provider owns this row.
   *
   * Loaded rather than refused, unlike before: an address is the one thing on
   * an external user this installation may change, so the page opens for them
   * with everything else read-only instead of turning them away at the door.
   */
  const [external, setExternal] = useState(false);
  const [email, setEmail] = useState('');
  /** What the server last said, so the button knows whether anything has changed. */
  const [savedEmail, setSavedEmail] = useState('');
  const [emailSaid, setEmailSaid] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  /** Bumped when the fields are filled from the server - on load and after each save - so what they say is the baseline again. */
  const [stores, setStores] = useState(0);
  const [roles, setRoles] = useState<Role[]>([]);
  /** The roles their directory groups give them, drawn ticked and locked: not this page's to take away. */
  const [fromProvider, setFromProvider] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The last save landed and nothing has changed since; the note beside the button. */
  const [saved, setSaved] = useState(false);
  /** Whether they can sign in at all, which is not the same as existing. */
  const [hasPassword, setHasPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordSaid, setPasswordSaid] = useState<string | null>(null);

  useEffect(() => {
    fetchRoles()
      .then(setRoles)
      .catch(() => setRoles([]));
  }, []);

  useEffect(() => {
    if (creating) return;
    let current = true;
    fetchUser(userId)
      .then((found) => {
        if (!current) return;
        if (found === null) {
          setLoadError(t('That user no longer exists.'));
        } else {
          setUsername(found.username);
          setDisplayName(found.displayName);
          setEmail(found.email ?? '');
          setSavedEmail(found.email ?? '');
          setExternal(!found.editable);
          setHasPassword(found.hasPassword);
          setChosen(new Set(found.roles.map((role) => role.id)));
          setFromProvider(new Set(found.providerRoles.map((role) => role.id)));
          setStores((held) => held + 1);
        }
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(cause instanceof Error ? cause.message : t('Could not load the user.'));
      });
    return () => {
      current = false;
    };
  }, [creating, userId]);

  // Edited again, the note goes, so it never claims a change that has not been saved.
  useEffect(() => setSaved(false), [displayName, chosen]);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (creating) {
        const made = await createUser({
          username: username.trim(),
          displayName: displayName.trim() || undefined,
          roleIds: [...chosen],
        });
        navigate(`/admin/users/${made.id}`, { replace: true });
      } else {
        /*
         * A name this installation does not own is not sent back. The provider
         * gives an external user their display name, so echoing it here would
         * be this screen claiming a value it only read.
         */
        await updateUser(userId, {
          displayName: external ? undefined : displayName.trim() || undefined,
          roleIds: [...chosen],
        });
        // The page stays: a second change - a role after a name - is made from
        // here, not from the row found again in the list.
        setSaved(true);
      setStores((held) => held + 1);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the user.'));
    } finally {
      setSaving(false);
    }
  }

  async function savePassword() {
    if (saving || password.length < 12) return;
    setSaving(true);
    setError(null);
    try {
      const held = await setUserPassword(userId, password);
      setHasPassword(held.hasPassword);
      setPassword('');
      setPasswordSaid(t('Set. They can sign in with it now.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not set the password.'));
    } finally {
      setSaving(false);
    }
  }

  async function saveEmail() {
    if (saving) return;
    setSaving(true);
    setError(null);
    setEmailSaid(null);
    try {
      const held = await setUserEmail(email.trim(), userId);
      setEmail(held.email ?? '');
      setSavedEmail(held.email ?? '');
      setEmailSaid(
        held.email === null
          ? t('Cleared. The provider fills it in again at their next sign-in.')
          : t('Saved. Signing in no longer overwrites it.'),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not save the address.'));
    } finally {
      setSaving(false);
    }
  }

  const called = displayName.trim() || username.trim() || t('New user');

  /*
   * Whether there is anything to save: what the fields would send, against
   * what the page last agreed with the server. Save and Discard are off while
   * there is not.
   */
  const changed = useDirty({ username, displayName, roles: [...chosen].sort() }, [stores]);

  return (
    <AppShell
      scrollContent
      title={displayName.trim() || username.trim() || (creating ? t('New user') : undefined)}
      user={shellUser(session)}
      showAdmin={session.admin}
      onSignOut={onSignOut}
      sidebar={<AdminSidebar active="users" />}
    >
      {loadError !== null ? (
        <section className={styles.card}>
          <p className={styles.error} role="alert">
            {loadError}
          </p>
          <Link className={styles.back} to="/admin/users">{t('Back to Users')}</Link>
        </section>
      ) : !creating && username === '' ? (
        <section className={styles.card}>
          <Loader />
        </section>
      ) : (
        <section className={styles.card}>
          <header className={styles.header}>
            <div className={styles.headRow}>
              <BackLink to="/admin/users" label={t('Users')} />
              <span className={styles.avatar} aria-hidden="true">
                {initialsOf(called)}
              </span>
              <div className={styles.titleGroup}>
                <h1 className={styles.title}>{called}</h1>
                <p className={styles.subtitle}>
                  {creating
                    ? t('A new internal user.')
                    : external
                      ? t('External — the identity provider’s, apart from the roles and address below.')
                      : t('Internal — managed here.')}
                </p>
              </div>
            </div>
          </header>

          {error !== null && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          <div className={styles.fields}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-username">{t('Username')}</label>
              <input
                id="user-username"
                className={styles.input}
                type="text"
                value={username}
                // Who somebody is, not a field to edit: renames break every
                // reference by name, so the username is fixed at creation.
                disabled={!creating}
                /*
                 * Somebody else's name, never the signed-in person's: without
                 * this a password manager reads this field and the password
                 * below as a sign-in form and fills in the administrator's own
                 * saved login - so pressing Set gave this account their password.
                 */
                autoComplete="off"
                name="managed-username"
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor="user-display-name">
                {t('Display Name')}
              </label>
              <input
                id="user-display-name"
                className={styles.input}
                type="text"
                value={displayName}
                placeholder={username.trim() || t('How they are shown')}
                // The provider says what an external user is called, and would
                // say it again at their next sign-in.
                disabled={external}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </div>

            {/*
              The address, once the user exists. Its own button rather than the
              form's, because it is the one field an external user has here and
              a Save Changes that only saved one field would be a lie on their
              page.
            */}
            {!creating && (
              <div className={styles.field}>
                <span className={styles.labelWithHint}>
                  <label className={styles.label} htmlFor="user-email">{t('Email')}</label>
                  <FieldHint label={t('Email')}>
                    {external
                      ? t('Taken from their directory entry, and refreshed from it at every sign-in until one is set here. Emptying it hands it back.')
                      : t('Where to write to them. Internal users have no directory entry to inherit one from.')}
                  </FieldHint>
                </span>
                <div className={styles.row}>
                  <input
                    id="user-email"
                    className={styles.input}
                    type="email"
                    value={email}
                    placeholder="nobody@example.com"
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setEmailSaid(null);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.save}
                    onClick={() => void saveEmail()}
                    disabled={saving || email.trim() === savedEmail}
                  >{t('Save')}</button>
                </div>
                {emailSaid !== null && <p className={styles.done}>{emailSaid}</p>}
              </div>
            )}

            {/*
              Editable for everybody, including people the directory vouches for.

              It was locked for them, because a role given here decided nothing:
              access was read from the provider's groups alone, so the box would
              have saved a role, drawn it under the name, and granted nothing.
              Now it counts, and it is the answer to what a directory cannot
              answer for — the first administrator of a new installation,
              somebody who needs one workspace for a fortnight, anybody nobody
              is going to make a group for.

              What their groups give them is not shown here and cannot be taken
              away here. This is only what this installation gave them on top.
            */}
            <fieldset className={styles.rolesBox}>
              <legend className={styles.label}>
                {t('Roles')}
                {external && (
                  <FieldHint label={t('Roles')}>
                    {t('Tick a role to give it here, on top of what their directory groups give them. Those are ticked and locked: they come from the directory at each sign-in and are changed there.')}
                  </FieldHint>
                )}
              </legend>
              {roles.length === 0 ? (
                <p className={styles.fieldNote}>{t('No roles are defined yet.')}</p>
              ) : (
                roles.map((role) => {
                  const given = fromProvider.has(role.id);
                  return (
                  <label key={role.id} className={styles.role} data-from-provider={given ? '' : undefined}>
                    <input
                      type="checkbox"
                      checked={given || chosen.has(role.id)}
                      disabled={given}
                      onChange={(event) => {
                        const next = new Set(chosen);
                        if (event.target.checked) next.add(role.id);
                        else next.delete(role.id);
                        setChosen(next);
                      }}
                    />
                    <span className={styles.roleName}>{role.name}</span>
                    {given && <span className={styles.roleSource}>{t('from their directory groups')}</span>}
                    {role.description !== null && role.description !== '' && (
                      <span className={styles.roleHint}>{role.description}</span>
                    )}
                  </label>
                  );
                })
              )}
            </fieldset>

            {/*
              Credentials, once the user exists. Made first and given a way in
              second: most never need one, since an identity that only ever
              receives work does not sign in.
            */}
            {!creating && !external && (
              <>
                <div className={styles.field}>
                  <span className={styles.label}>{t('Password')}</span>
                  {/*
                    Whether this account can be signed into at all, which is a
                    reading of the user and not an explanation of the box: it
                    stays on screen rather than going behind a (?), because
                    somebody looking at the page to find out came for this.
                  */}
                  <p className={styles.fieldNote}>
                    {hasPassword
                      ? t('They can sign in with a password. Setting a new one replaces it.')
                      : t('They cannot sign in. Setting a password lets them.')}
                  </p>
                  <div className={styles.row}>
                    <input
                      className={styles.input}
                      type="password"
                      value={password}
                      placeholder={t('At least 12 characters')}
                      aria-label={t('New password')}
                      autoComplete="new-password"
                      name="managed-new-password"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setPasswordSaid(null);
                      }}
                    />
                    <button
                      type="button"
                      className={styles.save}
                      onClick={() => void savePassword()}
                      disabled={saving || password.length < 12}
                    >
                      {hasPassword ? 'Replace' : 'Set'}
                    </button>
                  </div>
                  {/*
                    The rule said where it cannot be covered: the placeholder is
                    the only other place, and a browser filling the box in hides it
                    while leaving Set switched off, which then explains nothing.
                  */}
                  {passwordSaid === null && (
                    <p className={styles.fieldNote} data-testid="password-rule">
                      {password.length > 0 && password.length < 12
                        ? tf('At least 12 characters - {count} more.', { count: 12 - password.length })
                        : t('At least 12 characters.')}
                    </p>
                  )}
                  {passwordSaid !== null && <p className={styles.done}>{passwordSaid}</p>}
                </div>

                <div className={styles.field}>
                  <span className={styles.labelWithHint}>
                    <span className={styles.label}>{t('Access Tokens')}</span>
                    <FieldHint label={t('Access Tokens')}>
                      {t('A token is this user by another door: it carries their roles and nothing more. Sent as an Authorization: Bearer header.')}
                    </FieldHint>
                  </span>

                  {/* An external user has none: the section is not drawn for one. */}
                  <AccessTokens userId={userId} inputClassName={styles.input} buttonClassName={styles.save} />
                </div>
              </>
            )}
          </div>
          {/*
            For an external user this saves the roles and nothing else — their
            name and username are the provider's, and the address has its own
            button beside it. Floating at the foot of the window, in view
            wherever the reader has scrolled to.
          */}
          <SaveBar>
            {saved && error === null && <span className={styles.savedInline}>{t('Saved.')}</span>}
            <DiscardButton onDiscard={onDiscard} disabled={saving || !changed} />
            <button
              type="button"
              className={styles.save}
              onClick={() => void save()}
              disabled={saving || username.trim() === '' || !changed}
            >
              {saving ? t('Saving…') : creating ? t('Create User') : t('Save Changes')}
            </button>
          </SaveBar>
        </section>
      )}
    </AppShell>
  );
}

/**
 * The page, started over by Discard.
 *
 * Discard puts every field back to what the server holds. This page keeps
 * its drafts across many fields and sections, so rather than a second copy
 * of the code that fills them, the page is drawn again from the start and
 * fills them the one way it always does - a round trip, which is the price
 * of there being one way.
 */
export function AdminUserPage(props: AdminUserPageProps) {
  const [discards, setDiscards] = useState(0);
  return <AdminUserView key={discards} {...props} onDiscard={() => setDiscards((held) => held + 1)} />;
}
