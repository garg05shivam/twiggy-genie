import { getSessionUser } from "@/lib/auth";
import { trackOrder } from "@/domain/service";

export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        // Send initial snapshot immediately
        let current = await trackOrder(user, id);
        send("status", current);

        const interval = setInterval(async () => {
          if (closed || req.signal.aborted) {
            clearInterval(interval);
            return;
          }
          try {
            const next = await trackOrder(user, id);
            if (next.status !== current.status || next.cancelled_at !== current.cancelled_at) {
              current = next;
              send("status", current);
            } else {
              send("heartbeat", { status: current.status, ts: Date.now() });
            }
            if (current.status === "DELIVERED" || current.status === "CANCELLED") {
              clearInterval(interval);
              closed = true;
              controller.close();
            }
          } catch {
            clearInterval(interval);
            closed = true;
            controller.close();
          }
        }, 3000);

        req.signal.addEventListener("abort", () => {
          clearInterval(interval);
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "Order not found",
        });
        closed = true;
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
