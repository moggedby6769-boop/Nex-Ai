import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Upload,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle2,
  Crown,
  X,
  Lock,
} from 'lucide-react';
import { apiFetch, setInMemoryToken, uploadFileWithProgress } from '../lib/api';
import { t } from '../i18n/translations';
import type { AppLanguage, SelfUser, VaultAccount } from '../types';

interface AuthScreenProps {
  onAuthenticated: (user: SelfUser, accounts: VaultAccount[]) => void;
  isAddAccountMode?: boolean;
  onCancelAddAccount?: () => void;
  initialLang?: AppLanguage;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  isAddAccountMode = false,
  onCancelAddAccount,
  initialLang = 'en',
}) => {
  const [lang, setLang] = useState<AppLanguage>(initialLang);
  const [mode, setMode] = useState<'login' | 'register' | 'admin' | 'forgot'>('login');
  const [bootstrap, setBootstrap] = useState<{ needsClaim: boolean; superAdminPhone: string; devCodeEnabled: boolean } | null>(null);

  // Super-admin first-run claim
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirm, setClaimConfirm] = useState('');
  const [showClaimPass, setShowClaimPass] = useState(false);

  // Regular Login
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Dedicated Admin Login
  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [showAdminCode, setShowAdminCode] = useState(false);

  // Register
  const [regPhone, setRegPhone] = useState('+998');
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regStep, setRegStep] = useState(1);
  const [showRegPass, setShowRegPass] = useState(false);
  const [regAvatar, setRegAvatar] = useState('');
  const [avatarProgress, setAvatarProgress] = useState<number | null>(null);
  const [pendingMessage, setPendingMessage] = useState('');

  // Forgot password
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetReason, setResetReason] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);
  const [resetDone, setResetDone] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/auth/admin-bootstrap-status')
      .then((d) => setBootstrap(d))
      .catch(() => {});
  }, []);

  const switchMode = (next: 'login' | 'register' | 'admin' | 'forgot') => {
    setMode(next);
    if (next === 'register') setRegStep(1);
    setError('');
    setPendingMessage('');
    setResetDone('');
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (claimPassword.length < 8) {
      setError('Super-administrator password must be at least 8 characters.');
      return;
    }
    if (claimPassword !== claimConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/claim-super-admin', {
        method: 'POST',
        body: JSON.stringify({ password: claimPassword }),
      });
      if (data.token) setInMemoryToken(data.token);
      onAuthenticated(data.user, data.accounts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      if (data.token) setInMemoryToken(data.token);
      onAuthenticated(data.user, data.accounts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!adminCode.trim()) {
      setError('Please enter your administrator access code.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: adminIdentifier.trim() || undefined,
          accessCode: adminCode.trim(),
        }),
      });
      if (data.token) setInMemoryToken(data.token);
      onAuthenticated(data.user, data.accounts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setAvatarProgress(0);
    try {
      const res = await uploadFileWithProgress('/api/upload-avatar', file, file.name, (p) => setAvatarProgress(p));
      setRegAvatar(res.url);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAvatarProgress(null);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (regPassword !== regConfirmPassword) {
      setError('Пароли не совпадают.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          phone: regPhone.trim(),
          fullName: regName.trim(),
          username: regUsername.trim(),
          password: regPassword,
          avatarUrl: regAvatar,
        }),
      });
      setPendingMessage(data.message);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/request-password-reset', {
        method: 'POST',
        body: JSON.stringify({
          identifier: resetIdentifier.trim(),
          reason: resetReason.trim(),
          newPassword: resetNewPass,
        }),
      });
      setResetDone(data.message);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#080A0F] text-slate-100 flex flex-col justify-between px-4 py-5 sm:px-8 pb-safe relative overflow-y-auto">
      {/* Subtle Cosmic Backdrop */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 20% 18%, rgba(124,58,237,0.16), transparent 44%), radial-gradient(circle at 82% 82%, rgba(6,182,212,0.12), transparent 46%)',
        }}
      />

      {/* Top Bar */}
      <header className="relative z-10 max-w-5xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isAddAccountMode && onCancelAddAccount && (
            <button
              type="button"
              onClick={onCancelAddAccount}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <img
            src="/src/assets/images/nex_brand_icon_1796191767035.jpg"
            alt="NEX"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover border border-white/15 shadow-lg"
          />
          <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">NEX</span>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
          {(['en', 'ru', 'uz'] as AppLanguage[]).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg uppercase transition-colors ${
                lang === l ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="relative z-10 max-w-md w-full mx-auto my-auto py-6 space-y-5">
        {bootstrap?.needsClaim && !isAddAccountMode && mode !== 'admin' && (
          <div className="rounded-2xl nex-glass border border-violet-500/30 p-5 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-white">First-Run Super-Admin Setup</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Set a personal password for Super Admin (<span className="font-mono-nums text-slate-200">{bootstrap.superAdminPhone}</span>), or use the dedicated Admin Login option below.
                </p>
              </div>
            </div>
            <form onSubmit={handleClaimAdmin} className="space-y-3">
              <div className="relative">
                <input
                  type={showClaimPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  placeholder="New Super-Admin Password (8+ chars)"
                  className="w-full h-12 pl-4 pr-20 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                  required
                />
                <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                  {claimPassword && (
                    <button
                      type="button"
                      onClick={() => setClaimPassword('')}
                      aria-label="Clear"
                      className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowClaimPass(!showClaimPass)}
                    aria-label="Toggle visibility"
                    className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                  >
                    {showClaimPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <input
                type={showClaimPass ? 'text' : 'password'}
                autoComplete="new-password"
                value={claimConfirm}
                onChange={(e) => setClaimConfirm(e.target.value)}
                placeholder="Confirm Password"
                className="w-full h-12 px-4 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                required
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {loading ? 'Securing...' : 'Claim Super-Admin Account'}
              </button>
            </form>
          </div>
        )}

        <div className="rounded-3xl nex-glass-floating p-5 sm:p-7 space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
                {mode === 'admin' && <Crown className="w-5 h-5 text-amber-400" />}
                <span>
                  {isAddAccountMode && mode !== 'admin'
                    ? t(lang, 'addAccount')
                    : mode === 'login'
                    ? t(lang, 'signIn')
                    : mode === 'register'
                    ? t(lang, 'register')
                    : mode === 'admin'
                    ? t(lang, 'adminLogin')
                    : 'Password Recovery'}
                </span>
              </h1>
              <p className="text-sm text-slate-400 mt-1">
                {mode === 'admin'
                  ? t(lang, 'adminPortalSubtitle')
                  : isAddAccountMode
                  ? 'Sign into another NEX account on this device.'
                  : 'Private messaging, 3D collectibles, stories & communities.'}
              </p>
            </div>
          </div>

          {/* 3 Primary Auth Mode Controls */}
          {mode !== 'forgot' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#0B0D12]/90 border border-white/10">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                    mode === 'login' ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/20' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t(lang, 'signIn')}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                    mode === 'register' ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/20' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t(lang, 'register')}
                </button>
              </div>

              <button
                type="button"
                onClick={() => switchMode(mode === 'admin' ? 'login' : 'admin')}
                className={`w-full min-h-[46px] rounded-2xl px-4 text-sm font-semibold flex items-center justify-center gap-2 border transition-all ${
                  mode === 'admin'
                    ? 'bg-gradient-to-r from-amber-500/25 via-violet-500/20 to-amber-500/25 border-amber-400/50 text-amber-200 shadow-lg shadow-amber-500/10'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-amber-400/25 text-amber-300'
                }`}
              >
                <Crown className="w-4 h-4 text-amber-400" />
                <span>{t(lang, 'adminLogin')}</span>
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-4 py-3 text-xs text-rose-200 leading-relaxed">
              {error}
            </div>
          )}

          {pendingMessage ? (
            <div className="space-y-4 py-2">
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-emerald-300">{t(lang, 'pendingApproval')}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{pendingMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors"
              >
                Back to Sign In
              </button>
            </div>
          ) : mode === 'admin' ? (
            /* Dedicated Administrator Authentication Form */
            <form onSubmit={handleAdminLogin} className="space-y-4">
              <div className="rounded-2xl bg-amber-500/8 border border-amber-400/20 p-3.5 text-xs text-amber-100/90 leading-relaxed flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Backend-verified administrator entry. Ordinary user accounts cannot elevate permissions here even with an access code.
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'adminIdentifierOptional')}</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={adminIdentifier}
                    onChange={(e) => setAdminIdentifier(e.target.value)}
                    placeholder="+998... or @username"
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                  />
                  {adminIdentifier && (
                    <button
                      type="button"
                      onClick={() => setAdminIdentifier('')}
                      aria-label="Clear admin identifier"
                      className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'accessCode')}</label>
                <div className="relative">
                  <input
                    type={showAdminCode ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="one-time-code"
                    value={adminCode}
                    onChange={(e) => setAdminCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="••••"
                    className="w-full h-12 pl-4 pr-20 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-base font-mono-nums tracking-[0.28em] text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                    required
                  />
                  <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                    {adminCode && (
                      <button
                        type="button"
                        onClick={() => setAdminCode('')}
                        aria-label="Clear code"
                        className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAdminCode(!showAdminCode)}
                      aria-label="Toggle code visibility"
                      className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      {showAdminCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="flex-1 h-12 rounded-xl bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-300 transition-colors"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-[1.6] h-12 rounded-xl bg-gradient-to-r from-amber-500 to-violet-600 hover:brightness-110 text-white text-sm font-semibold shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50"
                >
                  {loading ? 'Verifying...' : t(lang, 'adminLogin')}
                </button>
              </div>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Phone (+998) or @username</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="+998901234567 or @username"
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  {identifier && (
                    <button
                      type="button"
                      onClick={() => setIdentifier('')}
                      aria-label="Clear identifier"
                      className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'password')}</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-12 pl-4 pr-20 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                    {password && (
                      <button
                        type="button"
                        onClick={() => setPassword('')}
                        aria-label="Clear password"
                        className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowPass(!showPass)}
                      className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="min-h-[36px] text-xs text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold shadow-lg shadow-violet-600/25 transition-colors disabled:opacity-50"
              >
                {loading ? 'Signing in...' : t(lang, 'signIn')}
              </button>
            </form>
          ) : mode === 'register' ? (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-violet-200">Шаг {regStep} из 2</span><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-300 ${regStep === 1 ? 'w-1/2' : 'w-full'}`} /></div></div>
              {regStep === 2 && <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-full bg-[#0B0D12] border border-white/15 overflow-hidden flex items-center justify-center shrink-0">
                  {regAvatar ? (
                    <img src={regAvatar} alt="Avatar" className="w-full h-full object-cover" />
                  ) : (
                    <Upload className="w-5 h-5 text-slate-500" />
                  )}
                </div>
                <label className="flex-1 cursor-pointer">
                  <span className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 transition-colors">
                    {avatarProgress !== null ? `Uploading ${avatarProgress}%` : 'Optional Profile Photo'}
                  </span>
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              </div>}

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'phoneLabel')}</label>
                <div className="relative">
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+998901234567"
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white font-mono-nums focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  {regPhone && regPhone !== '+998' && (
                    <button
                      type="button"
                      onClick={() => setRegPhone('+998')}
                      aria-label="Reset phone"
                      className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {regStep === 1 ? (
                <button type="button" onClick={() => { if (/^\\+998\\d{9}$/.test(regPhone.trim())) { setError(''); setRegStep(2); } else setError('Введите номер в формате +998XXXXXXXXX.'); }} className="w-full h-12 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-500 text-white text-sm font-semibold shadow-lg shadow-violet-600/20">Продолжить</button>
              ) : <>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'fullName')}</label>
                <div className="relative">
                  <input
                    type="text"
                    autoComplete="name"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Azizbek Karimov"
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  {regName && (
                    <button
                      type="button"
                      onClick={() => setRegName('')}
                      aria-label="Clear full name"
                      className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'username')}</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="username"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value.replace(/\s+/g, ''))}
                    placeholder="azizbek_uz"
                    className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  {regUsername && (
                    <button
                      type="button"
                      onClick={() => setRegUsername('')}
                      aria-label="Clear username"
                      className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-300">{t(lang, 'password')}</label>
                <div className="relative">
                  <input
                    type={showRegPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full h-12 pl-4 pr-20 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                    required
                  />
                  <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                    {regPassword && (
                      <button
                        type="button"
                        onClick={() => setRegPassword('')}
                        aria-label="Clear password"
                        className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRegPass(!showRegPass)}
                      aria-label="Toggle password visibility"
                      className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                    >
                      {showRegPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1"><label className="block text-xs font-medium text-slate-300">Подтвердите пароль</label><input type="password" autoComplete="new-password" value={regConfirmPassword} onChange={(e) => setRegConfirmPassword(e.target.value)} placeholder="Повторите пароль" className="w-full h-12 px-4 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500" required /></div>
              <div className="flex gap-2"><button type="button" onClick={() => setRegStep(1)} className="h-12 flex-1 rounded-xl bg-white/5 text-sm font-medium text-slate-300">Назад</button><button type="submit" disabled={loading || regPassword !== regConfirmPassword} className="h-12 flex-[1.5] rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold shadow-lg shadow-violet-600/25 transition-colors disabled:opacity-50">{loading ? 'Submitting...' : t(lang, 'register')}</button></div>
              </>}
            </form>
          ) : (
            <form onSubmit={handleForgot} className="space-y-4">
              {resetDone ? (
                <div className="space-y-4">
                  <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-4 text-xs text-cyan-200 leading-relaxed">
                    {resetDone}
                  </div>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="w-full h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
                  >
                    Return to Sign In
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <KeyRound className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Submit a recovery request with your desired new password for admin verification.</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="Phone (+998...) or @username"
                      className="w-full h-12 pl-4 pr-11 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                      required
                    />
                    {resetIdentifier && (
                      <button
                        type="button"
                        onClick={() => setResetIdentifier('')}
                        aria-label="Clear"
                        className="absolute right-1.5 top-1.5 w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showResetPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={resetNewPass}
                      onChange={(e) => setResetNewPass(e.target.value)}
                      placeholder="Desired new password (6+ chars)"
                      className="w-full h-12 pl-4 pr-20 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                      required
                    />
                    <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5">
                      {resetNewPass && (
                        <button
                          type="button"
                          onClick={() => setResetNewPass('')}
                          aria-label="Clear"
                          className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowResetPass(!showResetPass)}
                        aria-label="Toggle visibility"
                        className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-white"
                      >
                        {showResetPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    placeholder="Verification note (optional)"
                    className="w-full h-12 px-4 rounded-xl bg-[#0B0D12]/90 border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="flex-1 h-12 rounded-xl bg-white/5 hover:bg-white/10 text-sm font-medium text-slate-300"
                    >
                      {t(lang, 'cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 h-12 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold"
                    >
                      {loading ? 'Sending...' : 'Request Reset'}
                    </button>
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      </main>

      <footer className="relative z-10 max-w-5xl w-full mx-auto text-center text-xs text-slate-500 pt-2">
        NEX Messaging Platform · Tashkent, Uzbekistan
      </footer>
    </div>
  );
};
