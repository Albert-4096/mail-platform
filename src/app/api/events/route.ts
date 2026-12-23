import { requireVerifiedSession } from "@/lib/require-session";
import { mailEvents, type MailEvent } from "@/lib/events";

export async function GET(req: Request): Promise<Response> {
  let userId: string;
  try {
    userId = (await requireVerifiedSession()).user.id;
  } catch {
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
        if (event.userId !== userId) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      mailEvents.on("event", listener);

      // Reverse proxies (e.g. nginx) time out and drop an idle upstream
      // connection after ~60s by default. A periodic comment line keeps
      // traffic flowing so the proxy never sees the stream go quiet, without
      // ever reaching the client's onmessage handler.
      const heartbeat = setInterval(() => {
        controller.enqueue(encoder.encode(": heartbeat\n\n"));
      }, 25000);

      req.signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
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
      // Tells nginx (and nginx-based proxies, e.g. Nginx Proxy Manager) not to
      // buffer this response — without it, SSE data can sit in the proxy's
      // buffer instead of reaching the browser in real time.
      "X-Accel-Buffering": "no",
    },
  });
}
