import { cookies } from "next/headers";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { authenticateMcpBearer, createMcpTokenForUser, getSessionUser } from "@/lib/auth";
import { getPreferenceMemory } from "@/domain/service";
import { runGenieTurn } from "@/agent/genie";

export const maxDuration = 60;

const chatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().min(1).max(2000),
  explicitButtonConfirm: z
    .object({
      confirmationId: z.string().min(1),
      acknowledgeHighValue: z.boolean().optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return new Response(JSON.stringify({ error: "UNAUTHORIZED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const body = await req.json().catch(() => null);
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "VALIDATION_ERROR", details: parsed.error.flatten() }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Resolve or create a valid MCP bearer token for this user so Genie talks to /mcp over HTTP
  const cookieStore = await cookies();
  let mcpToken = cookieStore.get("twiggy_mcp_token")?.value ?? "";
  let needSetCookie = false;
  if (mcpToken) {
    const verified = await authenticateMcpBearer(`Bearer ${mcpToken}`);
    if (!verified || verified.id !== user.id) {
      mcpToken = "";
    }
  }
  if (!mcpToken) {
    const created = await createMcpTokenForUser(user.id, "Genie Web Session");
    mcpToken = created.token;
    needSetCookie = true;
  }

  // Resolve or create conversation
  let conversationId = parsed.data.conversationId;
  if (conversationId) {
    const [existing] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, user.id)))
      .limit(1);
    if (!existing) {
      return new Response(JSON.stringify({ error: "NOT_FOUND" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
  } else {
    const title = parsed.data.message.trim().slice(0, 50) || "New Chat";
    const [created] = await db
      .insert(conversations)
      .values({ userId: user.id, title })
      .returning();
    conversationId = created.id;
  }

  const priorMessages = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt));

  // Save user message
  await db.insert(messages).values({
    conversationId,
    role: "user",
    content: parsed.data.message,
    toolTraces: [],
  });

  // Load preference memory (G2: "your usual from <restaurant>")
  const pref = await getPreferenceMemory(user);
  const preferenceSummary = pref.has_history
    ? pref.usual_by_restaurant
        .slice(0, 5)
        .map(
          (r) =>
            `- ${r.restaurant_name} (${r.restaurant_id}, ${r.order_count} orders): last ordered ${r.last_items.map((i) => `${i.quantity}x ${i.name} (${i.dish_id})`).join(", ")}`
        )
        .join("\n")
    : undefined;

  const requestOrigin = new URL(req.url).origin;
  const mcpUrl = `${requestOrigin}/mcp`;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      send("meta", { conversationId });

      try {
        const result = await runGenieTurn({
          mcpUrl,
          mcpToken,
          userContext: {
            city: user.city,
            addressLabel: user.addressLabel,
            diet: user.diet,
            allergens: user.allergens,
            defaultBudget: user.defaultBudget,
          },
          history: priorMessages.map((m) => ({
            role: m.role,
            content: m.content,
            toolTraces: m.toolTraces,
          })),
          latestUserMessage: parsed.data.message,
          explicitButtonConfirm: parsed.data.explicitButtonConfirm,
          preferenceSummary,
          onTextDelta: (delta) => {
            send("text-delta", { delta });
          },
          onToolTrace: (trace) => {
            send("tool-trace", { trace });
          },
        });

        await db.insert(messages).values({
          conversationId,
          role: "assistant",
          content: result.text,
          toolTraces: result.toolTraces,
        });

        await db
          .update(conversations)
          .set({ updatedAt: new Date() })
          .where(eq(conversations.id, conversationId));

        send("done", {
          conversationId,
          text: result.text,
          toolTraces: result.toolTraces,
          usage: result.usage,
          provider: result.provider,
          model: result.model,
        });
      } catch (err) {
        const errMessage =
          err instanceof Error ? err.message : "Genie failed to respond.";
        await db
          .insert(messages)
          .values({
            conversationId,
            role: "assistant",
            content: errMessage,
            toolTraces: [],
          })
          .catch(() => {});
        await db
          .update(conversations)
          .set({ updatedAt: new Date() })
          .where(eq(conversations.id, conversationId))
          .catch(() => {});
        send("error", {
          message: errMessage,
        });
      } finally {
        controller.close();
      }
    },
  });

  const headers: Record<string, string> = {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  };
  if (needSetCookie) {
    headers["Set-Cookie"] = `twiggy_mcp_token=${mcpToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`;
  }

  return new Response(stream, { headers });
}
