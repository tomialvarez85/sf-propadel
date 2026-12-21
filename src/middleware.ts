import { NextResponse, type NextRequest } from "next/server";

import {
  MAINTENANCE_ACCESS_KEY,
  MAINTENANCE_COOKIE,
  SITIO_EN_MANTENIMIENTO,
} from "@/lib/maintenance";
import { updateSession } from "@/lib/supabase/middleware";

const MAINTENANCE_PATH = "/mantenimiento";

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (pathname.startsWith("/admin")) {
    return updateSession(request);
  }

  if (!SITIO_EN_MANTENIMIENTO) {
    // Con el sitio abierto, /mantenimiento no tiene sentido: al home.
    if (pathname === MAINTENANCE_PATH) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  // ?acceso=<clave>: guarda la cookie de acceso y limpia la URL.
  if (searchParams.get("acceso") === MAINTENANCE_ACCESS_KEY) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("acceso");
    const response = NextResponse.redirect(url);
    response.cookies.set(MAINTENANCE_COOKIE, MAINTENANCE_ACCESS_KEY, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 60,
    });
    return response;
  }

  if (
    request.cookies.get(MAINTENANCE_COOKIE)?.value === MAINTENANCE_ACCESS_KEY ||
    pathname === MAINTENANCE_PATH
  ) {
    return NextResponse.next();
  }

  const response = NextResponse.rewrite(
    new URL(MAINTENANCE_PATH, request.url),
    {
      status: 503,
    },
  );
  response.headers.set("Retry-After", "86400");
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  // Todo menos archivos internos de Next, la API y archivos estáticos
  // (logo, imágenes, robots.txt, sitemap.xml...).
  matcher: ["/((?!_next/|api/|.*\\.[a-zA-Z0-9]+$).*)"],
};
