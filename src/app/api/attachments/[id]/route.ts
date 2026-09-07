import { headers } from "next/headers";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { attachments } from "@/db/schema";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  const { id } = await params;
  const attachment = await db.query.attachments.findFirst({ where: eq(attachments.id, id) });
  if (!attachment) {
    return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
  }

  const baseDir = path.resolve(process.env.ATTACHMENTS_DIR ?? "./attachments");
  const fullPath = path.resolve(baseDir, attachment.storagePath);
  if (!fullPath.startsWith(baseDir + path.sep)) {
    return new Response(JSON.stringify({ error: "invalid_path" }), { status: 400 });
  }

  const buffer = await readFile(fullPath);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${attachment.filename.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
