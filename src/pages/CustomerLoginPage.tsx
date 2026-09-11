import { useState } from 'react';
import { getErrorMessage } from "@/lib/errors";
import { useNavigate } from 'react-router-dom';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { toast } from 'sonner';
import { Loader2, Mail, Lock, User, Phone, KeyRound, ShieldCheck, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';

type View = 'login' | 'signup' | 'forgot' | 'forgot_code' | 'forgot_newpass' | 'forgot_done';

const API = '/api/customer-auth.php';

export default function CustomerLoginPage() {
  const [view, setView] = useState<View>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const { login, signup } = useCustomerAuth();
  const navigate = useNavigate();

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [forgotMessage, setForgotMessage] = useState('');
  const [forgotError, setForgotError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (view === 'signup') {
        await signup(name, email, password, phone || undefined);
        toast.success('একাউন্ট তৈরি হয়েছে!');
      } else {
        await login(email, password);
        toast.success('লগইন সফল!');
      }
      navigate('/');
    } catch (err) {
      toast.error(getErrorMessage(err) || 'কিছু একটা সমস্যা হয়েছে');
    }
    setLoading(false);
  };

  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(''); setLoading(true);
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_reset_code', email: forgotEmail }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'কোড পাঠাতে সমস্যা হয়েছে');
      setForgotMessage(json.message || 'রিসেট কোড পাঠানো হয়েছে!');
      setView('forgot_code');
    } catch (err) {
      setForgotError(getErrorMessage(err));
    }
    setLoading(false);
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(''); setLoading(true);
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_reset_code', email: forgotEmail, code: resetCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'কোডটি ভুল');
      if (json.resetToken) {
        setResetToken(json.resetToken);
        setView('forgot_newpass');
      } else {
        setForgotError('কোড ভেরিফাই ব্যর্থ');
      }
    } catch (err) {
      setForgotError(getErrorMessage(err));
    }
    setLoading(false);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setForgotError('পাসওয়ার্ড মিলছে না'); return;
    }
    if (newPassword.length < 6) {
      setForgotError('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে'); return;
    }
    setForgotError(''); setLoading(true);
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_password', resetToken, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'পাসওয়ার্ড রিসেট ব্যর্থ');
      setView('forgot_done');
    } catch (err) {
      setForgotError(getErrorMessage(err));
    }
    setLoading(false);
  };

  const resetForgotState = () => {
    setForgotEmail(''); setResetCode(''); setResetToken('');
    setNewPassword(''); setConfirmPassword('');
    setForgotMessage(''); setForgotError('');
    setView('login');
  };

  const inputClass = "w-full pl-12 pr-5 py-3.5 text-sm border border-border/20 rounded-full bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/15 transition-all duration-500 placeholder:text-muted-foreground/40";
  const passInputClass = "w-full pl-12 pr-12 py-3.5 text-sm border border-border/20 rounded-full bg-secondary/20 focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary/15 transition-all duration-500 placeholder:text-muted-foreground/40";

  // ─── Forgot Password Views ───
  if (view === 'forgot' || view === 'forgot_code' || view === 'forgot_newpass' || view === 'forgot_done') {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-md">
          <div className="bg-card rounded-[2rem] p-8 md:p-10 shadow-[0_8px_40px_-12px_hsl(0_0%_0%/0.06)]">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-full bg-primary/6 flex items-center justify-center mx-auto mb-5">
                <KeyRound className="w-7 h-7 text-primary" />
              </div>
              <h1 className="text-2xl font-heading font-bold tracking-tight mb-1">পাসওয়ার্ড রিসেট</h1>
              <p className="text-sm text-muted-foreground/60">
                {view === 'forgot' && 'আপনার ইমেইল দিন, রিসেট কোড পাঠানো হবে'}
                {view === 'forgot_code' && 'ইমেইলে পাঠানো ৬ সংখ্যার কোড দিন'}
                {view === 'forgot_newpass' && 'নতুন পাসওয়ার্ড সেট করুন'}
                {view === 'forgot_done' && 'পাসওয়ার্ড সফলভাবে রিসেট হয়েছে!'}
              </p>
            </div>

            {view === 'forgot' && (
              <form onSubmit={handleSendCode} className="space-y-4">
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type="email" required value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} className={inputClass} placeholder="আপনার ইমেইল" />
                </div>
                {forgotError && <p className="text-xs text-destructive text-center">{forgotError}</p>}
                <Button type="submit" className="w-full h-12 text-sm rounded-full" size="lg" disabled={loading}>
                  {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  কোড পাঠান
                </Button>
              </form>
            )}

            {view === 'forgot_code' && (
              <form onSubmit={handleVerifyCode} className="space-y-4">
                {forgotMessage && <p className="text-xs text-primary bg-primary/10 p-3 rounded-xl text-center">{forgotMessage}</p>}
                <p className="text-xs text-muted-foreground/60 text-center">
                  <strong>{forgotEmail}</strong> ইমেইলে কোড পাঠানো হয়েছে। স্প্যাম ফোল্ডারও চেক করুন।
                </p>
                <div className="relative">
                  <ShieldCheck className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type="text" value={resetCode} onChange={e => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className={`${inputClass} tracking-[0.3em] text-center font-mono text-lg`}
                    placeholder="000000" maxLength={6} required />
                </div>
                {forgotError && <p className="text-xs text-destructive text-center">{forgotError}</p>}
                <Button type="submit" className="w-full h-12 text-sm rounded-full" size="lg" disabled={loading || resetCode.length !== 6}>
                  {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  কোড ভেরিফাই
                </Button>
                <button type="button" onClick={() => { setView('forgot'); setForgotError(''); setResetCode(''); }}
                  className="text-xs text-muted-foreground/60 hover:text-primary w-full text-center transition-colors duration-500">
                  কোড পাননি? আবার পাঠান
                </button>
              </form>
            )}

            {view === 'forgot_newpass' && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type={showNewPass ? 'text' : 'password'} required value={newPassword} onChange={e => setNewPassword(e.target.value)}
                    className={passInputClass} placeholder="নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)" minLength={6} />
                  <button type="button" onClick={() => setShowNewPass(!showNewPass)} tabIndex={-1}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground/40 hover:text-foreground">
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type={showConfirmPass ? 'text' : 'password'} required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                    className={passInputClass} placeholder="পাসওয়ার্ড নিশ্চিত করুন" minLength={6} />
                  <button type="button" onClick={() => setShowConfirmPass(!showConfirmPass)} tabIndex={-1}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground/40 hover:text-foreground">
                    {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {forgotError && <p className="text-xs text-destructive text-center">{forgotError}</p>}
                <Button type="submit" className="w-full h-12 text-sm rounded-full" size="lg" disabled={loading}>
                  {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  পাসওয়ার্ড রিসেট করুন
                </Button>
              </form>
            )}

            {view === 'forgot_done' && (
              <div className="text-center space-y-5">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
                  <ShieldCheck className="w-8 h-8 text-primary" />
                </div>
                <p className="text-sm text-muted-foreground/60">আপনার পাসওয়ার্ড রিসেট হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।</p>
                <Button onClick={resetForgotState} className="w-full h-12 text-sm rounded-full" size="lg">
                  লগইনে যান
                </Button>
              </div>
            )}

            {view !== 'forgot_done' && (
              <button onClick={resetForgotState}
                className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground/60 hover:text-primary w-full mt-6 transition-colors duration-500">
                <ArrowLeft className="w-3 h-3" /> লগইনে ফিরে যান
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ─── Login / Signup View ───
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md">
        <div className="bg-card rounded-[2rem] p-8 md:p-10 shadow-[0_8px_40px_-12px_hsl(0_0%_0%/0.06)]">
          <div className="text-center mb-8">
            <div className="w-16 h-16 rounded-full bg-primary/6 flex items-center justify-center mx-auto mb-5">
              <User className="w-7 h-7 text-primary" />
            </div>
            <h1 className="text-2xl font-heading font-bold tracking-tight mb-1">
              {view === 'signup' ? 'একাউন্ট তৈরি করুন' : 'লগইন করুন'}
            </h1>
            <p className="text-sm text-muted-foreground/60">
              {view === 'signup' ? 'নতুন একাউন্ট তৈরি করুন' : 'আপনার একাউন্টে লগইন করুন'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {view === 'signup' && (
              <>
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type="text" required value={name} onChange={e => setName(e.target.value)} className={inputClass} placeholder="আপনার নাম" />
                </div>
                <div className="relative">
                  <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
                  <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={inputClass} placeholder="01XXXXXXXXX" />
                </div>
              </>
            )}

            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
              <input type="email" required value={email} onChange={e => setEmail(e.target.value)} className={inputClass} placeholder="email@example.com" />
            </div>

            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/40" />
              <input type={showPassword ? 'text' : 'password'} required value={password} onChange={e => setPassword(e.target.value)} minLength={6}
                className={passInputClass} placeholder={view === 'signup' ? 'কমপক্ষে ৬ অক্ষর' : 'আপনার পাসওয়ার্ড'} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} tabIndex={-1}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground/40 hover:text-foreground">
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {view === 'login' && (
              <div className="text-right">
                <button type="button" onClick={() => setView('forgot')}
                  className="text-xs text-muted-foreground/60 hover:text-primary transition-colors duration-500">
                  পাসওয়ার্ড ভুলে গেছেন?
                </button>
              </div>
            )}

            <Button type="submit" className="w-full h-12 text-sm rounded-full" size="lg" disabled={loading}>
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {view === 'signup' ? 'সাইন আপ' : 'লগইন'}
            </Button>
          </form>

          <div className="mt-8 text-center">
            <button onClick={() => setView(view === 'signup' ? 'login' : 'signup')}
              className="text-sm text-muted-foreground/60 hover:text-primary transition-colors duration-500">
              {view === 'signup' ? 'আগে থেকে একাউন্ট আছে? লগইন করুন' : 'নতুন? একাউন্ট তৈরি করুন'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
