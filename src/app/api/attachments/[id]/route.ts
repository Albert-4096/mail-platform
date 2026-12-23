import path from "node:path";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { attachments } from "@/db/schema";

const AttachmentIdParam = z.string().uuid();

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  let userId: string;
  try {
    userId = (await requireVerifiedSession()).user.id;
  } catch {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  const { id } = await params;
  const idResult = AttachmentIdParam.safeParse(id);
  if (!idResult.success) {
    return new Response(JSON.stringify({ error: "invalid_id" }), { status: 400 });
  }

  const attachment = await db.query.attachments.findFirst({
    where: eq(attachments.id, idResult.data),
    with: { message: { columns: {}, with: { thread: { columns: { userId: true } } } } },
  });
  if (!attachment || attachment.message.thread.userId !== userId) {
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
