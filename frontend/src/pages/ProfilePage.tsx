import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ThemePreference, useTheme } from '../context/ThemeContext';
import { userService } from '../services/api';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { PasswordInput } from '../components/common/PasswordInput';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { getErrorMessage } from '../utils/errors';

const THEME_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const CONFIRM_MS = 4000;

const Section: React.FC<{ id: string; title: string; children: React.ReactNode }> = ({ id, title, children }) => (
  <section aria-labelledby={id} className="bg-day-surface border border-day-line rounded-container p-5 sm:p-6">
    <h2 id={id} className="font-display text-day-lg font-semibold text-day-ink mb-5">
      {title}
    </h2>
    {children}
  </section>
);

const ErrorBanner: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div role="alert" className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger">
    {children}
  </div>
);

/** A short "done" note beside a button; fades after 4s (instantly with reduced motion). */
const useConfirmation = () => {
  const [message, setMessage] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!message) return;
    setVisible(true);
    const fade = setTimeout(() => setVisible(false), CONFIRM_MS);
    const clear = setTimeout(() => setMessage(null), CONFIRM_MS + 400);
    return () => {
      clearTimeout(fade);
      clearTimeout(clear);
    };
  }, [message]);
  const node = (
    <span role="status" className={`text-day-sm text-day-muted transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}>
      {message}
    </span>
  );
  return [node, (m: string | null) => setMessage(m)] as const;
};

export const ProfilePage: React.FC = () => {
  const { user, logout, refreshUser } = useAuth();
  const { preference, setPreference } = useTheme();

  // Account
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountNote, confirmAccount] = useConfirmation();
  const emailChanged = email.trim().toLowerCase() !== (user?.email ?? '').toLowerCase();

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNote, confirmPassword] = useConfirmation();

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountError(null);
    confirmAccount(null);
    if (!name.trim()) {
      setAccountError('Enter your name.');
      return;
    }
    if (emailChanged && !accountPassword) {
      setAccountError('Enter your current password to change your email.');
      return;
    }
    setAccountSaving(true);
    try {
      await userService.updateProfile({
        name: name.trim(),
        ...(emailChanged ? { email: email.trim(), current_password: accountPassword } : {}),
      });
      await refreshUser();
      setAccountPassword('');
      confirmAccount('Changes saved.');
    } catch (err: unknown) {
      setAccountError(getErrorMessage(err, 'Failed to save changes.'));
    } finally {
      setAccountSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    confirmPassword(null);
    if (!currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.');
      return;
    }
    setPasswordSaving(true);
    try {
      await userService.updateProfile({ password: newPassword, current_password: currentPassword });
      setCurrentPassword('');
      setNewPassword('');
      confirmPassword('Password updated.');
    } catch (err: unknown) {
      setPasswordError(getErrorMessage(err, 'Failed to update password.'));
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="space-y-6 w-full">
      <h1 className="font-display text-day-2xl font-semibold text-day-ink">Profile</h1>

      <Section id="profile-account" title="Account">
        <form onSubmit={handleSaveAccount} className="space-y-4 max-w-xl" noValidate>
          <Input label="Name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {emailChanged && (
            <PasswordInput
              label="Current password"
              autoComplete="current-password"
              helperText="Needed to change your email."
              value={accountPassword}
              onChange={(e) => setAccountPassword(e.target.value)}
            />
          )}
          {accountError && <ErrorBanner>{accountError}</ErrorBanner>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" isLoading={accountSaving}>
              Save changes
            </Button>
            {accountNote}
          </div>
        </form>
      </Section>

      <Section id="profile-password" title="Password">
        <form onSubmit={handleUpdatePassword} className="space-y-4 max-w-xl" noValidate>
          {/* Lets password managers attach the new password to the right account */}
          <input type="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <PasswordInput
            label="New password"
            autoComplete="new-password"
            helperText="At least 8 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          {passwordError && <ErrorBanner>{passwordError}</ErrorBanner>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" isLoading={passwordSaving}>
              Update password
            </Button>
            {passwordNote}
          </div>
        </form>
      </Section>

      <Section id="profile-appearance" title="Appearance">
        <SegmentedControl label="Theme" options={THEME_OPTIONS} value={preference} onChange={setPreference} />
        <p className="mt-3 text-day-sm text-day-muted">System follows your device setting.</p>
      </Section>

      <Section id="profile-session" title="Session">
        <Button variant="secondary" onClick={logout}>
          Log out
        </Button>
      </Section>
    </div>
  );
};
