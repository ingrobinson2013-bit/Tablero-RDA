"use client";
import { useData } from '@/context/DataContext';
import LoginScreen from './LoginScreen';

export default function AuthGuard({ children }) {
  const { role, authChecked } = useData();

  if (!authChecked) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center gap-3">
        <div className="w-9 h-9 border-4 border-[#14B8A6] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-xs font-mono text-slate-400">Verificando sesión segura...</p>
      </div>
    );
  }

  if (!role) {
    return <LoginScreen />;
  }

  return <>{children}</>;
}
