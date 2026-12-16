"use client";
import { useState } from 'react';
import { useData } from '@/context/DataContext';

export default function LoginScreen() {
  const { login } = useData();
  const [email, setEmail] = useState('contacto@avipetapp.com');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await login(email, password);
      if (!res.ok) {
        setError(res.error || 'Credenciales incorrectas');
        setPassword('');
      }
    } catch {
      setError('Error de red al iniciar sesión');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md relative z-10">
        <div className="flex flex-col items-center mb-8 text-center">
          <div className="w-16 h-16 bg-[#14B8A6] rounded-2xl flex items-center justify-center mb-5 shadow-[0_0_30px_rgba(20,184,166,0.3)]">
            <span className="material-symbols-outlined text-slate-950 text-4xl font-bold">dataset</span>
          </div>
          <h1 className="font-display-lg text-3xl font-bold text-white tracking-tighter mb-1">
            NODIA OPS<span className="text-[#14B8A6]">™</span>
          </h1>
          <p className="text-slate-400 text-xs">
            Centro de Control E-commerce · SalvaOrden IA · CRM Kanban
          </p>
        </div>

        <div className="bg-slate-900/90 backdrop-blur-md p-7 rounded-2xl border border-slate-800 shadow-2xl space-y-5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[#14B8A6] text-xl">verified_user</span>
              <span className="text-sm font-bold text-white">Acceso Seguro</span>
            </div>
            <span className="text-[10px] font-mono uppercase text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              Sesión HttpOnly
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setEmail('contacto@avipetapp.com'); setError(''); }}
              className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                email === 'contacto@avipetapp.com'
                  ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              👑 Dirección / CEO
            </button>
            <button
              type="button"
              onClick={() => { setEmail('operaciones@avipetapp.com'); setError(''); }}
              className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                email === 'operaciones@avipetapp.com'
                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              🎧 Operaciones
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                Correo o Usuario
              </label>
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                className="w-full bg-slate-950 border border-slate-700 focus:border-[#14B8A6] text-white rounded-xl px-4 py-3 text-sm focus:outline-none transition"
                placeholder="contacto@avipetapp.com"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono uppercase text-slate-400 mb-1.5">
                Contraseña
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoFocus
                autoComplete="current-password"
                className="w-full bg-slate-950 border border-slate-700 focus:border-[#14B8A6] text-white rounded-xl px-4 py-3 text-sm focus:outline-none transition"
                placeholder="••••••••••••"
              />
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-semibold px-3 py-2.5 rounded-xl text-center">
                ⚠️ {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-[#14B8A6] hover:bg-[#0D9488] text-slate-950 hover:text-white font-extrabold py-3 px-4 rounded-xl transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-lg">{submitting ? 'sync' : 'login'}</span>
              {submitting ? 'Verificando...' : 'Ingresar a NODIA OPS™'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 text-center pt-1">
            Protegido en servidor (Google Cloud Run · Secret Manager).
          </p>
        </div>
      </div>
    </div>
  );
}
