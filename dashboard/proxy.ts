import { NextResponse, NextRequest } from "next/server";
import { AuthEdge } from "./app/services/auth-edge";
import Translate from "@/app/services/translate";

export async function proxy(request: NextRequest) {
  await Translate.init();
  const headers = new Headers(request.headers);
  headers.set("x-sweetq-pathname", request.nextUrl.pathname);

  // If the request is for the admin dashboard, check if the user is authenticated
  if (request.nextUrl.pathname.startsWith("/admin")) {
    const token = request.cookies.get("auth-token");
    const user = request.cookies.get("user");

    // Basic validation (Edge-compatible, no external calls)
    const isAuthenticated = AuthEdge.isAuthBasic({
      token: token?.value || null,
      user: user?.value || null,
    });

    // If the user is authenticated, continue as normal
    if (isAuthenticated) {
      return NextResponse.next({ request: { headers } });
    }

    // Redirect to login page if not authenticated
    return NextResponse.redirect(new URL("/admin/login", request.url));
  } else {
    return NextResponse.next({ request: { headers } });
  }
}

export const config = {
  matcher: ["/((?!api(?:/|$)|admin(?:/|$)|_next(?:/|$)|\\.well-known(?:/|$)|jwks$|fonts(?:/|$)|imgs(?:/|$)|icons(?:/|$)|video(?:/|$)|favicons(?:/|$)|s(?:/|$)|favicon\\.ico$|site\\.webmanifest$|logo(?:-alt)?\\.svg$|loader\\.gif$|login\\.css$).*)"],
};
