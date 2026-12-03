import { NextResponse, type NextRequest } from 'next/server';

function redirectOnCurrentOrigin(path: '/login' | '/Dashboard') {
  // Keep the public origin even when the reverse proxy supplies an internal URL.
  return new NextResponse(null, { status: 307, headers: { Location: path } });
}

export function middleware(req: NextRequest) {
  const token = req.cookies.get('token')?.value;
  const { pathname } = req.nextUrl;

  // إذا فتح المستخدم المسار الأساسي "/" نعيد توجيهه إلى "/login"
  if (pathname === '/') {
    return redirectOnCurrentOrigin('/login');
  }

  if (!token && pathname !== '/login') {
    return redirectOnCurrentOrigin('/login');
  }

  if (token && pathname === '/login') {
    return redirectOnCurrentOrigin('/Dashboard');
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/login', '/(client)/Dashboard'],
};
