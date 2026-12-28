import { handler } from "@/server/app";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
