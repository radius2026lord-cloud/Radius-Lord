import { NextResponse, type NextRequest } from 'next/server';

function redirectOnCurrentOrigin(req: NextRequest, path: '/login' | '/Dashboard') {
  const origin = process.env.RADIUS_PUBLIC_ORIGIN ||
    (process.env.NODE_ENV === 'production' ? 'https://radius.lord-homs.com' : req.nextUrl.origin);
  return NextResponse.redirect(new URL(path, origin));
}

export function middleware(req: NextRequest) {
  const token = req.cookies.get('token')?.value;
  const { pathname } = req.nextUrl;

  // إذا فتح المستخدم المسار الأساسي "/" نعيد توجيهه إلى "/login"
  if (pathname === '/') {
    return redirectOnCurrentOrigin(req, '/login');
  }

  if (!token && pathname !== '/login') {
    return redirectOnCurrentOrigin(req, '/login');
  }

  if (token && pathname === '/login') {
    return redirectOnCurrentOrigin(req, '/Dashboard');
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/login', '/(client)/Dashboard'],
};
