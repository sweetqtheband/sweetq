import type { NextRequest } from "next/server";
import { authSvc } from "@/app/services/api/auth";
import { userSvc } from "@/app/services/api/user";
import { TOKENS, USER_PROFILES } from "@/app/constants";

export async function authorizeAdmin(request: NextRequest) {
  if (!(await authSvc.isAuth(request, TOKENS.ACCESS))) return false;
  const token = await authSvc.getTokenByAuth(request, TOKENS.ACCESS);
  if (!token?._uid) return false;
  const user = await userSvc.getById(String(token._uid));
  if (!user) return false;
  const parsedUser = await userSvc.parseUser(user);
  return parsedUser.profile === USER_PROFILES.ADMIN;
}
