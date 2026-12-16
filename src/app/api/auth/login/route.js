import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSession,
  validateCredentials,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const body = await request.json();
    const user = validateCredentials(body?.email, body?.password);

    if (!user) {
      return NextResponse.json(
        { ok: false, error: 'Correo o contraseña incorrectos' },
        { status: 401 }
      );
    }

    const token = await signSession(user);
    const res = NextResponse.json({ ok: true, user });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });

    return res;
  } catch (err) {
    console.error('[NODIA OPS] /api/auth/login error:', err);
    return NextResponse.json({ ok: false, error: 'Error de autenticación' }, { status: 500 });
  }
}
