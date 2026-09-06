import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { mailEvents, type MailEvent } from "@/lib/events";

export async function GET(req: Request): Promise<Response> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response("Unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      if (req.signal.aborted) {
        // The client disconnected while the session lookup above was still
        // pending. req.signal has already fired its (one-shot) "abort" event,
        // so a listener attached now via addEventListener("abort", ...) below
        // would never fire — leaving the mailEvents subscription orphaned
        // forever. Bail out before subscribing at all.
        controller.close();
        return;
      }
      const listener = (event: MailEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      mailEvents.on("event", listener);
      req.signal.addEventListener("abort", () => {
        mailEvents.off("event", listener);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
