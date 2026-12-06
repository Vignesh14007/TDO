import React, { useEffect, useRef, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { PasswordInput } from '../components/common/PasswordInput';
import { SegmentedControl, SegmentOption } from '../components/common/SegmentedControl';
import { DayArc } from '../components/today/DayArc';
import { getErrorMessage } from '../utils/errors';

type Mode = 'login' | 'register';

const MODE_OPTIONS: SegmentOption<Mode>[] = [
  { value: 'login', label: 'Log in' },
  { value: 'register', label: 'Create account' },
];

/** Render's free tier sleeps; after this long, say so. */
const SLOW_REQUEST_MS = 4000;

const TAGLINE = 'Plan today’s tasks and see how much of the day is left.';

export const AuthPage: React.FC = () => {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [slow, setSlow] = useState(false);
  const slowTimer = useRef<ReturnType<typeof setTimeout>>();

  const { login, register } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isRegister = mode === 'register';

  useEffect(() => () => clearTimeout(slowTimer.current), []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isRegister && !name.trim()) {
      setError('Enter your name.');
      return;
    }
    if (isRegister && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    setSlow(false);
    slowTimer.current = setTimeout(() => setSlow(true), SLOW_REQUEST_MS);
    try {
      if (isRegister) {
        await register(email.trim(), name.trim(), password);
      } else {
        await login(email.trim(), password);
      }
      // On success the app swaps this page out; nothing else to do.
    } catch (err: unknown) {
      setError(getErrorMessage(err, isRegister ? 'Could not create your account.' : 'Could not log you in.'));
    } finally {
      clearTimeout(slowTimer.current);
      setSlow(false);
      setSubmitting(false);
    }
  };

  const submitLabel = submitting
    ? isRegister
      ? 'Creating account…'
      : 'Logging in…'
    : isRegister
      ? 'Create account'
      : 'Log in';

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-day-surface lg:bg-day-ground text-day-ink">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        className="fixed top-4 right-4 z-10 w-10 h-10 inline-flex items-center justify-center rounded-control border border-day-line bg-day-surface text-day-muted hover:text-day-ink transition-colors"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
      </button>

      {/* Story: wordmark, one line, and the day arc as a live preview (arc on desktop only) */}
      <section className="flex flex-col justify-center px-6 pt-16 pb-6 sm:px-10 lg:px-16 lg:py-16">
        <div className="w-full max-w-xl lg:mx-auto">
          <p className="font-display text-day-3xl font-semibold text-day-ink">TDO</p>
          <p className="mt-3 text-day-lg text-day-ink max-w-[40ch]">{TAGLINE}</p>
          <div className="hidden lg:block mt-12">
            <DayArc done={2} total={5} demo />
            <p className="mt-4 text-day-sm text-day-muted">Your day, as TDO shows it.</p>
          </div>
        </div>
      </section>

      {/* Form */}
      <main className="flex items-start lg:items-center justify-center px-6 pb-12 sm:px-10 lg:py-16 lg:bg-day-surface lg:border-l lg:border-day-line">
        <div className="w-full max-w-[400px]">
          <h1 className="sr-only">{isRegister ? 'Create an account' : 'Log in to TDO'}</h1>
          <SegmentedControl label="Account" options={MODE_OPTIONS} value={mode} onChange={switchMode} className="w-full" />

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            {isRegister && (
              <Input
                label="Name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            )}
            <Input
              label="Email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <PasswordInput
              label="Password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              helperText={isRegister ? 'At least 8 characters' : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            {error && (
              <div
                role="alert"
                className="p-3 rounded-control border border-day-danger/40 bg-day-danger/10 text-day-sm text-day-danger"
              >
                {error}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting} aria-busy={submitting || undefined}>
              {submitLabel}
            </Button>

            {slow && (
              <p role="status" className="text-day-sm text-day-muted">
                Waking up the server, this can take up to a minute.
              </p>
            )}
          </form>
        </div>
      </main>
    </div>
  );
};
