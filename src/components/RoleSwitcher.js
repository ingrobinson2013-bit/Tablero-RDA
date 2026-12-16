"use client";
import { useData } from '@/context/DataContext';

export default function RoleSwitcher() {
  const { role, user, toggleRole, logout } = useData();
  const isRealCeo = user?.role === 'CEO';

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={isRealCeo ? toggleRole : undefined}
        title={isRealCeo ? 'Cambiar vista CEO / Operaciones' : 'Perfil Operaciones'}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-bold transition-all ${
          role === 'CEO'
            ? 'bg-secondary/10 border-secondary/30 text-secondary'
            : 'bg-tertiary/10 border-tertiary/30 text-tertiary'
        } ${isRealCeo ? 'cursor-pointer hover:opacity-90' : 'cursor-default'}`}
      >
        <span className="material-symbols-outlined text-[16px]">
          {role === 'CEO' ? 'admin_panel_settings' : 'support_agent'}
        </span>
        {role === 'CEO' ? 'CEO' : 'Operaciones'}
      </button>

      <button
        onClick={logout}
        title="Cerrar sesión"
        className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/5 hover:bg-red-500/20 border border-white/10 hover:border-red-500/40 text-slate-300 hover:text-red-300 text-xs font-bold transition cursor-pointer"
      >
        <span className="material-symbols-outlined text-[16px]">logout</span>
        <span className="hidden sm:inline">Salir</span>
      </button>
    </div>
  );
}
