import { useEffect, useState } from 'react';
import { renderSVG } from 'uqr';
import { Button } from '@/components/ui/button';
import { ShieldCheck, ShieldOff, Copy, Check, Download, Loader2, KeyRound } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import {
  getMfaStatus, beginMfaEnroll, confirmMfaEnroll,
  regenerateMfaRecovery, disableMfa, type MfaStatus,
} from '@/services/api';

const inputCls = 'w-full px-3 py-2 text-sm border rounded-lg bg-background tracking-[0.3em] text-center font-mono';

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
      <p className="text-sm font-bold text-amber-900">Recovery codes — একবারই দেখাবে</p>
      <p className="text-xs text-amber-800">Phone হারালে এই code দিয়ে login হবে। প্রতিটা একবারই কাজ করবে। নিরাপদ জায়গায় রেখে দাও।</p>
      <div className="grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map(c => <span key={c} className="rounded-lg bg-white px-3 py-2 text-center border">{c}</span>)}
      </div>
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" variant="outline" onClick={async () => {
          await navigator.clipboard.writeText(codes.join('\n')).catch(() => {});
          setCopied(true); setTimeout(() => setCopied(false), 2000);
        }}>{copied ? <Check className="w-4 h-4 mr-1" /> : <Copy className="w-4 h-4 mr-1" />} Copy</Button>
        <Button size="sm" variant="outline" onClick={() => {
          const blob = new Blob([`I Mega Mart admin recovery codes\n${codes.join('\n')}\n`], { type: 'text/plain' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'imm-admin-recovery-codes.txt'; a.click();
          URL.revokeObjectURL(a.href);
        }}><Download className="w-4 h-4 mr-1" /> Download</Button>
      </div>
    </div>
  );
}

export default function SecurityTab() {
  const { toast } = useToast();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [enroll, setEnroll] = useState<{ secret: string; otpauth: string } | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [actionCode, setActionCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  const load = () => getMfaStatus().then(setStatus).catch(err =>
    toast({ title: '2FA status load failed', description: getErrorMessage(err), variant: 'destructive' }));
  useEffect(() => { void load(); }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (err) {
      toast({ title: 'হয়নি', description: getErrorMessage(err), variant: 'destructive' });
    } finally { setBusy(false); }
  };

  if (!status) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  return (
    <div className="space-y-4">
      <div className="bg-background border rounded-lg p-4 space-y-4">
        <div className="flex items-center gap-2">
          {status.enrolled ? <ShieldCheck className="w-5 h-5 text-green-600" /> : <ShieldOff className="w-5 h-5 text-muted-foreground" />}
          <h3 className="text-sm font-heading font-bold">Two-factor authentication (Google Authenticator)</h3>
          <span className={`ml-auto rounded-full px-2.5 py-0.5 text-[11px] font-bold ${status.enrolled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
            {status.enrolled ? 'ON' : 'OFF'}
          </span>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          ON থাকলে login-এ password-এর পর Authenticator app-এর 6-digit code লাগবে।
          একবার login করলে <b>টানা সর্বোচ্চ ৫ ঘণ্টা</b> আর code লাগবে না — ৫ ঘণ্টা পার
          হলেই auto logout হয়ে যাবে, আবার login + code লাগবে। Cloudflare Access OTP আলাদা স্তর, এটা তার বদলি না।
        </p>

        {!status.enrolled && !enroll && (
          <Button disabled={busy} onClick={() => run(async () => setEnroll(await beginMfaEnroll()))}>
            {busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} <KeyRound className="w-4 h-4 mr-1" /> 2FA চালু করো
          </Button>
        )}

        {!status.enrolled && enroll && (
          <div className="space-y-4">
            <ol className="text-sm space-y-1 list-decimal list-inside">
              <li>Phone-এ <b>Google Authenticator</b> app খোলো</li>
              <li><b>+</b> চেপে <b>Scan a QR code</b> দিয়ে নিচের QR scan করো</li>
              <li>App-এ দেখানো 6-digit code এখানে দাও</li>
            </ol>
            <div className="flex justify-center">
              <div className="rounded-2xl border bg-white p-3 [&_svg]:h-52 [&_svg]:w-52"
                dangerouslySetInnerHTML={{ __html: renderSVG(enroll.otpauth, { ecc: 'M', border: 2 }) }} />
            </div>
            <div className="text-center space-y-1">
              <p className="text-[11px] text-muted-foreground">Scan না হলে এই secret app-এ manually দাও:</p>
              <button type="button" className="font-mono text-sm font-bold tracking-wider break-all"
                onClick={async () => { await navigator.clipboard.writeText(enroll.secret).catch(() => {}); setCopiedSecret(true); setTimeout(() => setCopiedSecret(false), 2000); }}>
                {enroll.secret.replace(/(.{4})/g, '$1 ').trim()} {copiedSecret ? '✓' : ''}
              </button>
            </div>
            <input aria-label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              placeholder="000000" value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={inputCls} />
            <div className="flex gap-2">
              <Button disabled={busy || code.length !== 6} onClick={() => run(async () => {
                const r = await confirmMfaEnroll(code);
                setRecoveryCodes(r.recoveryCodes); setEnroll(null); setCode('');
                toast({ title: '✅ 2FA চালু হয়েছে' }); await load();
              })}>{busy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Confirm</Button>
              <Button variant="outline" disabled={busy} onClick={() => { setEnroll(null); setCode(''); }}>Cancel</Button>
            </div>
          </div>
        )}

        {status.enrolled && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">Recovery codes বাকি: <b>{status.recoveryRemaining}</b>টা{status.locked ? ' · এখন code lock আছে (15 min)' : ''}</p>
            <input aria-label="Authenticator code for security action" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              placeholder="000000" value={actionCode}
              onChange={e => setActionCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={inputCls} />
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" disabled={busy || actionCode.length !== 6} onClick={() => run(async () => {
                const r = await regenerateMfaRecovery(actionCode);
                setRecoveryCodes(r.recoveryCodes); setActionCode(''); await load();
                toast({ title: 'নতুন recovery codes তৈরি — আগেরগুলো বাতিল' });
              })}>নতুন recovery codes</Button>
              <Button variant="destructive" disabled={busy || actionCode.length !== 6} onClick={() => run(async () => {
                await disableMfa(actionCode);
                setActionCode(''); setRecoveryCodes([]); await load();
                toast({ title: '2FA বন্ধ করা হয়েছে' });
              })}>2FA বন্ধ করো</Button>
            </div>
            <p className="text-[11px] text-muted-foreground">দুটো কাজেই live code লাগবে — শুধু login থাকলেই হবে না।</p>
          </div>
        )}
      </div>

      {recoveryCodes.length > 0 && <RecoveryCodes codes={recoveryCodes} />}
    </div>
  );
}
