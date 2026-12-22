"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LogOut,
  MessageSquarePlus,
  Mic,
  MicOff,
  Package,
  Send,
  ShoppingBag,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wrench,
  XCircle,
} from "lucide-react";

interface UserSummary {
  id: string;
  name: string;
  email: string | null;
  city: string;
  addressLabel: string;
  diet: string;
  allergens: string[];
  defaultBudget: number | null;
}

interface ToolTrace {
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  durationMs?: number;
  isError?: boolean;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces: ToolTrace[];
}

interface ConversationRow {
  id: string;
  title: string;
  updatedAt: string;
}

interface CartData {
  restaurant: { id: string; name: string; cuisine: string } | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal: number;
  eta_minutes: number | null;
  effective_allergens: string[];
  max_total: number | null;
  delivery_address: string;
}

interface OrderRow {
  order_id: string;
  status: string;
  can_cancel: boolean;
  restaurant_name: string;
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  items: Array<{ dishId: string; name: string; quantity: number; price: number }>;
}

const QUICK_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Get me a light Jain lunch",
  "Show me my usual order",
  "Chicken biryani for two",
];

function extractPendingPreview(messages: ChatMessage[]) {
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  if (!lastAssistant) return null;
  const previewTrace = [...lastAssistant.toolTraces]
    .reverse()
    .find((t) => t.name === "preview_order" && !t.isError);
  if (!previewTrace || !previewTrace.result || typeof previewTrace.result !== "object") {
    return null;
  }
  const r = previewTrace.result as Record<string, unknown>;
  if (typeof r.confirmation_id !== "string") return null;

  // Check if already placed in the same or later trace
  const alreadyPlaced = lastAssistant.toolTraces.some(
    (t) => t.name === "place_order" && !t.isError
  );
  if (alreadyPlaced) return null;

  return {
    confirmationId: r.confirmation_id,
    requiresExtraConfirmation: Boolean(r.requires_extra_confirmation),
    totalAmount: Number(r.total_amount ?? 0),
  };
}

export default function GenieWorkspace({ initialUser }: { initialUser: UserSummary }) {
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartData | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [mobileTab, setMobileTab] = useState<"chat" | "side">("chat");

  // Voice input & TTS (Phase 10 bonus, works gracefully if supported)
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const speechSupported = useSyncExternalStore(
    () => () => {},
    () => {
      const win = window as unknown as {
        SpeechRecognition?: unknown;
        webkitSpeechRecognition?: unknown;
      };
      return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
    },
    () => false
  );
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const refreshSideData = useCallback(async () => {
    const [cRes, oRes, convRes] = await Promise.all([
      fetch("/api/cart"),
      fetch("/api/orders"),
      fetch("/api/conversations"),
    ]);
    if (cRes.ok) {
      const cData = await cRes.json();
      setCart(cData.cart);
    }
    if (oRes.ok) {
      const oData = await oRes.json();
      setOrders(oData.orders || []);
    }
    if (convRes.ok) {
      const convData = await convRes.json();
      setConversations(convData.conversations || []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/cart"),
      fetch("/api/orders"),
      fetch("/api/conversations"),
    ]).then(async ([cRes, oRes, convRes]) => {
      if (!active) return;
      if (cRes.ok) {
        const cData = await cRes.json();
        setCart(cData.cart);
      }
      if (oRes.ok) {
        const oData = await oRes.json();
        setOrders(oData.orders || []);
      }
      if (convRes.ok) {
        const convData = await convRes.json();
        setConversations(convData.conversations || []);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  // SSE live order tracking with reconnect for active orders
  const activeOrderIds = useMemo(
    () =>
      orders
        .filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED")
        .map((o) => o.order_id),
    [orders]
  );

  useEffect(() => {
    if (activeOrderIds.length === 0) return;
    const sources: EventSource[] = [];
    for (const orderId of activeOrderIds.slice(0, 3)) {
      const es = new EventSource(`/api/orders/${orderId}/stream`);
      es.addEventListener("status", (ev) => {
        try {
          const updated = JSON.parse((ev as MessageEvent).data) as OrderRow;
          setOrders((prev) =>
            prev.map((o) => (o.order_id === updated.order_id ? updated : o))
          );
        } catch {
          // ignore
        }
      });
      sources.push(es);
    }
    return () => {
      for (const es of sources) es.close();
    };
  }, [activeOrderIds]);

  async function loadConversation(id: string) {
    setActiveConvId(id);
    setError(null);
    const res = await fetch(`/api/conversations/${id}`);
    if (res.ok) {
      const data = await res.json();
      setMessages(data.messages || []);
    }
  }

  async function deleteConversation(id: string) {
    await fetch("/api/conversations", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    refreshSideData();
  }

  async function sendMessage(
    textToSend: string,
    explicitButtonConfirm?: { confirmationId: string; acknowledgeHighValue?: boolean }
  ) {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) return;

    setError(null);
    setStreaming(true);
    if (!explicitButtonConfirm) setInput("");

    const userMsgId = `u-${crypto.randomUUID()}`;
    const assistantMsgId = `a-${crypto.randomUUID()}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: trimmed, toolTraces: [] },
      { id: assistantMsgId, role: "assistant", content: "", toolTraces: [] },
    ]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: activeConvId ?? undefined,
          message: trimmed,
          explicitButtonConfirm,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Chat request failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const replyChunks: string[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const lines = chunk.split("\n");
          const eventLine = lines.find((l) => l.startsWith("event: "));
          const dataLine = lines.find((l) => l.startsWith("data: "));
          if (!eventLine || !dataLine) continue;

          const eventType = eventLine.slice(7).trim();
          const payload = JSON.parse(dataLine.slice(6));

          if (eventType === "meta" && payload.conversationId) {
            setActiveConvId(payload.conversationId);
          } else if (eventType === "text-delta") {
            replyChunks.push(payload.delta);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: m.content + payload.delta } : m
              )
            );
          } else if (eventType === "tool-trace") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, toolTraces: [...m.toolTraces, payload.trace] }
                  : m
              )
            );
          } else if (eventType === "done") {
            const doneText = payload.text || replyChunks.join("");
            if (payload.text) {
              replyChunks.length = 0;
              replyChunks.push(payload.text);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content: doneText, toolTraces: payload.toolTraces || m.toolTraces }
                  : m
              )
            );
          } else if (eventType === "error") {
            setError(payload.message || "Error generating response");
          }
        }
      }

      const finalReply = replyChunks.join("");
      if (speakReplies && finalReply && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(finalReply);
        utter.lang = "en-IN";
        window.speechSynthesis.speak(utter);
      }

      await refreshSideData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setStreaming(false);
    }
  }

  function toggleVoiceInput() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript || "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  async function handleCancelOrder(orderId: string) {
    const res = await fetch(`/api/orders/${orderId}/cancel`, { method: "POST" });
    if (res.ok) {
      refreshSideData();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error?.message || "Could not cancel order.");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const pendingPreview = extractPendingPreview(messages);

  return (
    <div className="flex h-screen flex-col bg-neutral-50">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-neutral-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-orange-600 px-2.5 py-1 text-sm font-bold text-white">
            Twiggy Genie
          </span>
          <div className="hidden items-center gap-2 text-xs text-neutral-600 sm:flex">
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-medium">
              {initialUser.city}
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
              {initialUser.diet}
            </span>
            {initialUser.allergens.length > 0 && (
              <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-medium text-red-700">
                No {initialUser.allergens.join(", ")}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileTab(mobileTab === "chat" ? "side" : "chat")}
            className="rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium lg:hidden"
          >
            {mobileTab === "chat"
              ? `Cart (${cart?.items.length ?? 0}) & Orders`
              : "Back to Chat"}
          </button>
          <button
            type="button"
            onClick={() => setSpeakReplies((s) => !s)}
            title="Toggle spoken replies"
            className={`rounded-lg border p-2 text-xs ${
              speakReplies
                ? "border-orange-300 bg-orange-50 text-orange-700"
                : "border-neutral-200 text-neutral-600"
            }`}
          >
            {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <Link
            href="/profile"
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
          >
            <User className="h-3.5 w-3.5" /> Profile
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main 3-column body */}
      <div className="flex min-h-0 flex-1">
        {/* Conversations sidebar */}
        <aside className="hidden w-60 flex-col border-r border-neutral-200 bg-white p-3 md:flex">
          <button
            type="button"
            onClick={() => {
              setActiveConvId(null);
              setMessages([]);
              setError(null);
            }}
            className="flex items-center justify-center gap-2 rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
          >
            <MessageSquarePlus className="h-4 w-4" /> New Chat
          </button>

          <div className="mt-4 flex-1 space-y-1 overflow-y-auto">
            {conversations.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs ${
                  activeConvId === c.id
                    ? "bg-orange-50 font-semibold text-orange-800"
                    : "text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                <button
                  type="button"
                  onClick={() => loadConversation(c.id)}
                  className="flex-1 truncate text-left"
                >
                  {c.title}
                </button>
                <button
                  type="button"
                  onClick={() => deleteConversation(c.id)}
                  className="ml-1 hidden text-neutral-400 hover:text-red-600 group-hover:block"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </aside>

        {/* Chat area */}
        <section
          className={`flex min-w-0 flex-1 flex-col ${
            mobileTab === "chat" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
            {messages.length === 0 && (
              <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-neutral-200 bg-white p-6 text-center shadow-sm">
                <h2 className="text-lg font-bold text-neutral-900">
                  Hi {initialUser.name}, what are you craving?
                </h2>
                <p className="mt-1 text-sm text-neutral-600">
                  I search safe dishes in {initialUser.city} for your{" "}
                  <span className="font-medium">{initialUser.diet}</span> profile and always
                  preview before ordering.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendMessage(q)}
                      className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-left text-xs font-medium text-neutral-700 transition hover:border-orange-300 hover:bg-orange-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${
                  m.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-2xl rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-orange-600 text-white"
                      : "border border-neutral-200 bg-white text-neutral-900 shadow-xs"
                  }`}
                >
                  {m.content || (streaming && m.role === "assistant" ? "Thinking..." : "")}
                </div>

                {m.role === "assistant" && m.toolTraces.length > 0 && (
                  <div className="mt-1.5 w-full max-w-2xl">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTraces((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-neutral-100 px-2.5 py-1 text-[11px] font-medium text-neutral-600 hover:bg-neutral-200"
                    >
                      <Wrench className="h-3 w-3" />
                      {m.toolTraces.length} MCP tool call{m.toolTraces.length > 1 ? "s" : ""}
                      {expandedTraces[m.id] ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </button>

                    {expandedTraces[m.id] && (
                      <div className="mt-1.5 space-y-1.5 rounded-xl border border-neutral-200 bg-neutral-50 p-2.5 text-xs">
                        {m.toolTraces.map((t, idx) => (
                          <div
                            key={`${t.toolCallId}-${idx}`}
                            className="rounded-lg border border-neutral-200 bg-white p-2"
                          >
                            <div className="flex items-center justify-between font-mono text-[11px]">
                              <span
                                className={`font-semibold ${
                                  t.isError ? "text-red-600" : "text-emerald-700"
                                }`}
                              >
                                {t.name}
                              </span>
                              <span className="text-neutral-400">{t.durationMs ?? 0}ms</span>
                            </div>
                            <pre className="mt-1 max-h-24 overflow-auto text-[11px] text-neutral-600">
                              Args: {JSON.stringify(t.args)}
                            </pre>
                            <pre className="mt-1 max-h-28 overflow-auto text-[11px] text-neutral-500">
                              Result: {JSON.stringify(t.result)}
                            </pre>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {pendingPreview && !streaming && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    sendMessage(
                      pendingPreview.requiresExtraConfirmation
                        ? "Yes, I confirm this high-value order"
                        : "Yes, confirm order",
                      {
                        confirmationId: pendingPreview.confirmationId,
                        acknowledgeHighValue: pendingPreview.requiresExtraConfirmation,
                      }
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {pendingPreview.requiresExtraConfirmation
                    ? `Confirm High-Value Order (₹${pendingPreview.totalAmount})`
                    : `Confirm Order (₹${pendingPreview.totalAmount})`}
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="border-t border-neutral-200 bg-white p-3 sm:p-4"
          >
            <div className="mx-auto flex max-w-3xl items-center gap-2">
              {speechSupported && (
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  title="Voice input"
                  className={`rounded-xl border p-2.5 transition ${
                    listening
                      ? "border-red-500 bg-red-50 text-red-600"
                      : "border-neutral-300 text-neutral-600 hover:bg-neutral-50"
                  }`}
                >
                  {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              )}
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={streaming}
                placeholder="Ask Genie (English or Hinglish)..."
                className="flex-1 rounded-xl border border-neutral-300 px-4 py-2.5 text-sm focus:border-orange-500 focus:outline-none disabled:bg-neutral-100"
              />
              <button
                type="submit"
                disabled={streaming || !input.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </section>

        {/* Right Panel: Live Cart + Live SSE Order Tracker */}
        <aside
          className={`w-full flex-col gap-4 overflow-y-auto border-l border-neutral-200 bg-white p-4 lg:flex lg:w-88 ${
            mobileTab === "side" ? "flex" : "hidden"
          }`}
        >
          {/* Live Cart */}
          <div className="rounded-xl border border-neutral-200 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-neutral-900">
                <ShoppingBag className="h-4 w-4 text-orange-600" /> Live Cart
              </div>
              {cart?.eta_minutes && (
                <span className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">
                  ~{cart.eta_minutes} min
                </span>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="mt-3 text-xs text-neutral-500">Your cart is empty.</p>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                <div className="font-medium text-neutral-800">{cart.restaurant?.name}</div>
                <div className="divide-y divide-neutral-100">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between py-1.5">
                      <span>
                        {item.quantity}x {item.name}
                      </span>
                      <span className="font-medium">₹{item.line_total}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-neutral-200 pt-2 font-bold text-neutral-900">
                  <span>Subtotal</span>
                  <span>₹{cart.subtotal}</span>
                </div>
              </div>
            )}
          </div>

          {/* Live Orders */}
          <div className="rounded-xl border border-neutral-200 p-4">
            <div className="flex items-center gap-2 font-semibold text-neutral-900">
              <Package className="h-4 w-4 text-orange-600" /> Orders
            </div>

            {orders.length === 0 ? (
              <p className="mt-3 text-xs text-neutral-500">No orders placed yet.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {orders.slice(0, 6).map((o) => (
                  <div
                    key={o.order_id}
                    className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-900">{o.restaurant_name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          o.status === "CANCELLED"
                            ? "bg-red-100 text-red-700"
                            : o.status === "DELIVERED"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {o.status}
                      </span>
                    </div>
                    <div className="mt-1 text-neutral-600">
                      ₹{o.total_amount} • ETA {o.eta_minutes} min
                    </div>
                    <div className="mt-1 text-[11px] text-neutral-500">
                      {o.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                    </div>
                    {o.can_cancel && (
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(o.order_id)}
                        className="mt-2 inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                      >
                        <XCircle className="h-3 w-3" /> Cancel Order
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
