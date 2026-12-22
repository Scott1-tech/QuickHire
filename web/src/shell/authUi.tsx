/* Small, dependency-free pieces for the screens shown before the app loads. */
import React from 'react';

const CSS = `
.qh-auth{min-height:100%;display:flex;align-items:center;justify-content:center;padding:32px 16px;background:#F5F5F7}
.qh-auth-card{width:100%;max-width:400px;background:#fff;border:1px solid rgba(0,0,0,.07);border-radius:20px;padding:32px 28px;box-shadow:0 12px 40px rgba(0,0,0,.06);animation:qhSlideUp .25s ease}
.qh-auth-card h1{margin:18px 0 6px;font-size:24px;letter-spacing:-.02em;text-wrap:balance}
.qh-auth-card>p{margin:0 0 22px;font-size:14px;line-height:1.5;color:#6E6E73}
.qh-auth label{display:block;margin-bottom:14px;font-size:13px;font-weight:600}
.qh-auth input:not([type=hidden]){display:block;width:100%;height:44px;margin-top:6px;padding:0 13px;border:1px solid #D2D2D7;border-radius:11px;font:inherit;font-size:16px;font-weight:400;background:#fff;color:#1D1D1F}
.qh-auth input:focus{outline:none;border-color:#007AFF;box-shadow:0 0 0 3px rgba(0,122,255,.16)}
.qh-auth small{display:block;margin-top:6px;font-size:12px;font-weight:400;color:#6E6E73;line-height:1.4}
.qh-auth-go{width:100%;height:46px;margin-top:6px;border:0;border-radius:12px;background:#007AFF;color:#fff;font:inherit;font-size:15px;font-weight:600;cursor:pointer}
.qh-auth-go:hover{background:#0066D6}.qh-auth-go:disabled{opacity:.45;cursor:default}
.qh-auth-link{display:block;margin:16px auto 0;border:0;background:none;color:#0066CC;font:inherit;font-size:13.5px;cursor:pointer}
.qh-auth-bad{margin:0 0 14px;padding:10px 13px;border-radius:11px;background:#FFF1F0;color:#B3261E;font-size:13px;line-height:1.45}
.qh-auth-option{display:block;width:100%;text-align:left;margin-bottom:10px;padding:15px 16px;border:1px solid #D2D2D7;border-radius:14px;background:#fff;font:inherit;cursor:pointer}
.qh-auth-option:hover{border-color:#007AFF;background:#F7FBFF}.qh-auth-option:disabled{opacity:.6;cursor:default}
.qh-auth-option b{display:block;font-size:14.5px}.qh-auth-option span{display:block;margin-top:3px;font-size:13px;color:#6E6E73;line-height:1.4}
.qh-auth-mark{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,#007AFF,#4DA2FF);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px}
.qh-auth-spin{width:26px;height:26px;border-radius:50%;border:3px solid rgba(0,122,255,.18);border-top-color:#007AFF;animation:qhSpin .8s linear infinite}
@keyframes qhSpin{to{transform:rotate(360deg)}}`;

export function AuthCard({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return <main className="qh-auth"><style>{CSS}</style><div className="qh-auth-card"><div className="qh-auth-mark" aria-hidden>QH</div><h1>{title}</h1>{sub && <p>{sub}</p>}{children}</div></main>;
}
export function Splash({ text }: { text?: string }) {
  return <main className="qh-auth" role="status" aria-label={text || 'Loading'}><style>{CSS}</style><div className="qh-auth-spin" /></main>;
}
export function Field({ label, hint, value, onChange, ...rest }: { label: string; hint?: string; value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return <label>{label}<input {...rest} value={value} onChange={(e) => onChange(e.target.value)} />{hint && <small>{hint}</small>}</label>;
}
export function Notice({ text }: { text: string }) { return text ? <div className="qh-auth-bad" role="alert">{text}</div> : null; }
export function PrimaryButton({ busy, children, ...rest }: { busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className="qh-auth-go" {...rest} disabled={busy || rest.disabled}>{busy ? 'One moment…' : children}</button>;
}
export function TextButton(p: React.ButtonHTMLAttributes<HTMLButtonElement>) { return <button type="button" className="qh-auth-link" {...p} />; }
