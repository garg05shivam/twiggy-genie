"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Minus,
  Moon,
  Plus,
  Receipt,
  Send,
  Star,
  Sun,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { DietaryMark, SpiceIndicator } from "./FoodSymbols";
import { InlineMarkdown } from "./InlineMarkdown";
import { extractPendingPreview } from "@/lib/bill-preview";
import {
  combineVoiceInput,
  createVoiceSessionState,
  isActiveVoiceSession,
  mapVoiceErrorMessage,
  processRecognitionResults,
  type RecognitionResultLike,
} from "@/lib/voice";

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

interface CartItemRow {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type?: string;
}

interface CartData {
  restaurant: { id: string; name: string; cuisine: string } | null;
  items: CartItemRow[];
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
  items: Array<{ dishId: string; name: string; quantity: number; price: number; vegType?: string }>;
}

interface CompactDishRow {
  id: string;
  name: string;
  restaurantName: string;
  vegType: string;
  price: number;
  etaMinutes: number;
  rating: number;
  spiceLevel: number;
}

const EXAMPLE_ORDERS = [
  "Spicy veg khana ₹300 ke andar, 30 min mein chahiye",
  "Order something spicy under ₹300 in 30 mins, no peanuts",
  "Get me a light Jain lunch",
  "Show me my usual order",
];

const ORDER_STEPS = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "On the way" },
  { key: "DELIVERED", label: "Delivered" },
] as const;

function formatToolStepLabel(trace: ToolTrace): string {
  const sec = ((trace.durationMs ?? 0) / 1000).toFixed(1);
  const verbMap: Record<string, string> = {
    search_restaurants: "Searched dishes",
    get_menu: "Checked menu",
    add_to_cart: "Updated bill",
    view_cart: "Checked bill",
    preview_order: "Prepared bill preview",
    place_order: "Placed order",
    track_order: "Checked order status",
    cancel_order: "Cancelled order",
  };
  const label = verbMap[trace.name] || trace.name;
  return trace.isError ? `${label} (blocked), ${sec} s` : `${label}, ${sec} s`;
}

function extractCompactDishes(traces: ToolTrace[]): CompactDishRow[] {
  const rows: CompactDishRow[] = [];
  const seen = new Set<string>();

  for (const t of traces) {
    if (t.isError || !t.result || typeof t.result !== "object") continue;
    const res = t.result as Record<string, unknown>;

    if (t.name === "search_restaurants" && Array.isArray(res.restaurants)) {
      for (const r of res.restaurants as Array<Record<string, unknown>>) {
        const rName = String(r.name ?? "");
        const dishes = Array.isArray(r.matching_dishes)
          ? (r.matching_dishes as Array<Record<string, unknown>>)
          : [];
        for (const d of dishes.slice(0, 2)) {
          const id = String(d.id ?? "");
          if (!id || seen.has(id)) continue;
          seen.add(id);
          rows.push({
            id,
            name: String(d.name ?? ""),
            restaurantName: rName,
            vegType: String(d.veg_type ?? "veg"),
            price: Number(d.price ?? 0),
            etaMinutes: Number(d.eta_minutes ?? 0),
            rating: Number(d.rating ?? 0),
            spiceLevel: Number(d.spice_level ?? 1),
          });
        }
      }
    } else if (t.name === "get_menu" && Array.isArray(res.dishes)) {
      const rName = String((res.restaurant as Record<string, unknown> | undefined)?.name ?? "");
      for (const d of (res.dishes as Array<Record<string, unknown>>).slice(0, 6)) {
        const id = String(d.id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        rows.push({
          id,
          name: String(d.name ?? ""),
          restaurantName: rName,
          vegType: String(d.veg_type ?? "veg"),
          price: Number(d.price ?? 0),
          etaMinutes: Number(d.eta_minutes ?? 0),
          rating: Number(d.rating ?? 0),
          spiceLevel: Number(d.spice_level ?? 1),
        });
      }
    }
  }

  return rows.slice(0, 6);
}

function OrderProgressLine({ status }: { status: string }) {
  if (status === "CANCELLED") {
    return (
      <div className="mt-2 rounded border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--danger)]">
        Order cancelled
      </div>
    );
  }

  const activeIdx = ORDER_STEPS.findIndex((s) => s.key === status);
  const currentIdx = activeIdx === -1 ? 0 : activeIdx;

  return (
    <div className="mt-3" aria-label={`Order status: ${ORDER_STEPS[currentIdx].label}`}>
      <div className="flex items-center">
        {ORDER_STEPS.map((step, idx) => {
          const done = idx <= currentIdx;
          const isLast = idx === ORDER_STEPS.length - 1;
          return (
            <div key={step.key} className={`flex items-center ${isLast ? "" : "flex-1"}`}>
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full border-2 ${
                  done
                    ? "border-[var(--leaf)] bg-[var(--leaf)]"
                    : "border-[var(--border)] bg-[var(--surface)]"
                }`}
              />
              {!isLast && (
                <span
                  className={`h-0.5 flex-1 ${
                    idx < currentIdx ? "bg-[var(--leaf)]" : "bg-[var(--border)]"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-[var(--ink-muted)]">
        {ORDER_STEPS.map((step, idx) => (
          <span
            key={step.key}
            className={idx === currentIdx ? "font-semibold text-[var(--ink)]" : ""}
          >
            {step.label}
          </span>
        ))}
      </div>
    </div>
  );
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
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cartBusyDish, setCartBusyDish] = useState<string | null>(null);
  const [billPreview, setBillPreview] = useState<{
    confirmationId: string;
    totalAmount: number;
    etaMinutes: number;
    requiresExtraConfirmation: boolean;
    highValueWarned: boolean;
    warnings: string[];
  } | null>(null);
  const [billBusy, setBillBusy] = useState(false);
  const [previewInvalidated, setPreviewInvalidated] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);

  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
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
  const recognitionRef = useRef<{ stop: () => void; abort?: () => void } | null>(null);
  const voiceSessionIdRef = useRef(0);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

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
    setMobileNavOpen(false);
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

  async function updateCartQuantity(dishId: string, nextQuantity: number) {
    setCartBusyDish(dishId);
    setBillPreview(null);
    setPreviewInvalidated(true);
    setBillError(null);
    setError(null);
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dish_id: dishId,
          quantity: Math.max(0, nextQuantity),
          mode: nextQuantity <= 0 ? "remove" : "set",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error?.message || "Could not update bill. Kept your last valid cart.";
        setBillError(msg);
        setError(msg);
      } else {
        setCart(data.cart);
      }
    } finally {
      setCartBusyDish(null);
    }
  }

  async function handleBillPreview() {
    setBillBusy(true);
    setPreviewInvalidated(false);
    setBillError(null);
    setError(null);
    try {
      const res = await fetch("/api/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Could not preview order.");
        return;
      }
      setBillPreview({
        confirmationId: data.confirmation_id,
        totalAmount: data.total_amount,
        etaMinutes: data.eta_minutes,
        requiresExtraConfirmation: Boolean(data.requires_extra_confirmation),
        highValueWarned: false,
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
      });
    } finally {
      setBillBusy(false);
    }
  }

  async function handleBillConfirm() {
    if (!billPreview) return;
    if (billPreview.requiresExtraConfirmation && !billPreview.highValueWarned) {
      setBillPreview({
        ...billPreview,
        highValueWarned: true,
        warnings: [
          ...billPreview.warnings,
          "Order exceeds ₹2,000. Click Confirm again to place your order.",
        ],
      });
      return;
    }

    setBillBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/orders/place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation_id: billPreview.confirmationId,
          acknowledge_high_value: billPreview.requiresExtraConfirmation,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Could not place order.");
        if (data.error?.code === "CONFIRMATION_EXPIRED" || data.error?.code === "CONFIRMATION_MISMATCH") {
          setBillPreview(null);
        }
        return;
      }
      setBillPreview(null);
      setMobileSheetOpen(false);
      await refreshSideData();
    } finally {
      setBillBusy(false);
    }
  }

  async function sendMessage(
    textToSend: string,
    explicitButtonConfirm?: { confirmationId: string; acknowledgeHighValue?: boolean }
  ) {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) return;

    stopVoiceInput(true);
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

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 50000);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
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
      let receivedDoneOrError = false;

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
            if (payload.trace?.name === "preview_order" && !payload.trace?.isError) {
              setPreviewInvalidated(false);
              setBillError(null);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, toolTraces: [...m.toolTraces, payload.trace] }
                  : m
              )
            );
          } else if (eventType === "done") {
            receivedDoneOrError = true;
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
            receivedDoneOrError = true;
            const msg = payload.message || "Error generating response";
            setError(msg);
            if (replyChunks.length === 0) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: msg } : m
                )
              );
            }
          }
        }
      }

      if (!receivedDoneOrError && replyChunks.length === 0) {
        const timeoutMsg = "Response timed out or was interrupted. Please try again.";
        setError(timeoutMsg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.content ? { ...m, content: timeoutMsg } : m
          )
        );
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
      if (err instanceof Error && err.name === "AbortError") {
        setError("Request stopped or timed out. You can send another message.");
      } else {
        setError(err instanceof Error ? err.message : "Failed to send message");
      }
    } finally {
      clearTimeout(timeoutId);
      abortControllerRef.current = null;
      setStreaming(false);
    }
  }

  const stopVoiceInput = useCallback((useAbort = false) => {
    voiceSessionIdRef.current += 1;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        if (useAbort && recognitionRef.current.abort) {
          recognitionRef.current.abort();
        } else {
          recognitionRef.current.stop();
        }
      } catch {
        // ignore if already stopped
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }, []);

  useEffect(() => {
    const onPageHide = () => stopVoiceInput();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      stopVoiceInput();
    };
  }, [stopVoiceInput]);

  function toggleVoiceInput() {
    setVoiceError(null);

    if (listening || recognitionRef.current) {
      stopVoiceInput();
      return;
    }

    if (!speechSupported) {
      setVoiceError("Voice input is not supported in this browser. You can still type your order.");
      return;
    }

    // Stop any spoken reply before starting the microphone
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<RecognitionResultLike> }) => void;
        onerror: (e: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
        abort?: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<RecognitionResultLike> }) => void;
        onerror: (e: { error?: string }) => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
        abort?: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError("Voice input is not supported in this browser. You can still type your order.");
      return;
    }

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.continuous = true;
    rec.interimResults = true;

    const sessionId = voiceSessionIdRef.current + 1;
    voiceSessionIdRef.current = sessionId;
    const baseInput = input;
    const voiceState = createVoiceSessionState();

    const resetSilenceTimer = () => {
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = setTimeout(() => {
        if (isActiveVoiceSession(voiceSessionIdRef.current, sessionId)) {
          stopVoiceInput();
        }
      }, 4500);
    };

    rec.onresult = (e) => {
      if (!isActiveVoiceSession(voiceSessionIdRef.current, sessionId)) return;
      resetSilenceTimer();
      const { committedText, interimText } = processRecognitionResults(
        e.results,
        voiceState
      );
      setInput(combineVoiceInput(baseInput, committedText, interimText));
    };

    rec.onerror = (e) => {
      if (!isActiveVoiceSession(voiceSessionIdRef.current, sessionId)) return;
      const msg = mapVoiceErrorMessage(e?.error || "unknown");
      if (msg) setVoiceError(msg);
      stopVoiceInput();
    };

    rec.onend = () => {
      if (!isActiveVoiceSession(voiceSessionIdRef.current, sessionId)) return;
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      recognitionRef.current = null;
      setListening(false);
    };

    recognitionRef.current = rec;
    setListening(true);
    resetSilenceTimer();
    try {
      rec.start();
    } catch {
      setVoiceError("Could not start microphone. Please try again or type your order.");
      stopVoiceInput();
    }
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

  const pendingPreview = extractPendingPreview(messages, cart, previewInvalidated);
  const overBudget = Boolean(cart?.max_total && cart.subtotal > cart.max_total);
  const totalCartItems = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;

  const billAndOrdersPanel = (
    <div className="flex flex-col gap-5">
      {/* Signature Restaurant Bill Cart */}
      <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div className="bill-edge-top" />
        <div className="border-b border-dashed border-[var(--border)] px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[var(--beetroot)]" />
              <h2 className="font-heading text-base font-semibold text-[var(--ink)]">
                Your bill
              </h2>
            </div>
            {cart?.eta_minutes && (
              <span className="inline-flex items-center gap-1 rounded bg-[var(--marigold-soft)] px-2 py-0.5 text-xs font-medium text-[var(--ink)]">
                <Clock className="h-3 w-3 text-[var(--marigold)]" />
                {cart.eta_minutes} min
              </span>
            )}
          </div>
          {cart?.restaurant && (
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              {cart.restaurant.name} · {cart.restaurant.cuisine}
            </p>
          )}
        </div>

        <div className="px-4 py-3">
          {!cart || cart.items.length === 0 ? (
            <p className="py-4 text-center text-sm text-[var(--ink-muted)]">
              Your bill is empty. Ask Twiggy Genie to add dishes.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-dashed divide-[var(--border)]">
                {cart.items.map((item) => (
                  <div
                    key={item.dish_id}
                    className="flex items-center justify-between gap-2 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <DietaryMark vegType={item.veg_type ?? "veg"} size={13} />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--ink)]">
                          {item.name}
                        </div>
                        <div className="text-xs text-[var(--ink-muted)]">
                          ₹{item.unit_price} each
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface-muted)]">
                        <button
                          type="button"
                          disabled={cartBusyDish === item.dish_id}
                          onClick={() => updateCartQuantity(item.dish_id, item.quantity - 1)}
                          aria-label={`Decrease ${item.name} quantity`}
                          className="p-1 text-[var(--ink)] hover:bg-[var(--border)]/50 disabled:opacity-40"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="min-w-[1.5rem] text-center text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={cartBusyDish === item.dish_id}
                          onClick={() => updateCartQuantity(item.dish_id, item.quantity + 1)}
                          aria-label={`Increase ${item.name} quantity`}
                          className="p-1 text-[var(--ink)] hover:bg-[var(--border)]/50 disabled:opacity-40"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="w-12 text-right font-semibold tabular-nums text-[var(--ink)]">
                        ₹{item.line_total}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t border-dashed border-[var(--border)] pt-3 text-sm">
                <div className="flex justify-between text-xs text-[var(--ink-muted)]">
                  <span>Deliver to</span>
                  <span className="max-w-[170px] truncate text-right">
                    {cart.delivery_address}
                  </span>
                </div>
                {cart.max_total && (
                  <div className="mt-1 flex justify-between text-xs text-[var(--ink-muted)]">
                    <span>Budget cap</span>
                    <span>₹{cart.max_total}</span>
                  </div>
                )}
                <div className="mt-2 flex items-baseline justify-between font-heading text-base font-bold text-[var(--ink)]">
                  <span>Total</span>
                  <span className="tabular-nums">₹{cart.subtotal}</span>
                </div>
              </div>

              {billError && (
                <div className="rounded border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-1.5 text-xs text-[var(--danger)]">
                  {billError}
                </div>
              )}

              {overBudget ? (
                <div className="rounded border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-2.5 py-2 text-xs text-[var(--danger)]">
                  Cart total ₹{cart.subtotal} exceeds your ₹{cart.max_total} budget cap. Reduce quantity or remove items to confirm.
                </div>
              ) : pendingPreview && !streaming ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSheetOpen(false);
                    const isSecondStep =
                      pendingPreview.requiresExtraConfirmation &&
                      pendingPreview.highValueWarningShown;
                    sendMessage(
                      isSecondStep
                        ? "Yes, I confirm this high-value order"
                        : "Yes, confirm order",
                      {
                        confirmationId: pendingPreview.confirmationId,
                        acknowledgeHighValue: isSecondStep,
                      }
                    );
                  }}
                  className="w-full rounded-md bg-[var(--beetroot)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--beetroot-hover)]"
                >
                  {pendingPreview.requiresExtraConfirmation &&
                  pendingPreview.highValueWarningShown
                    ? `Confirm high-value order (> ₹2,000) · ₹${pendingPreview.totalAmount}`
                    : `Confirm order · ₹${pendingPreview.totalAmount}`}
                </button>
              ) : billPreview ? (
                <div className="space-y-2">
                  {billPreview.warnings.length > 0 && (
                    <div className="rounded border border-[var(--marigold)] bg-[var(--marigold-soft)] px-2.5 py-1.5 text-xs text-[var(--ink)]">
                      {billPreview.warnings.join(" ")}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={billBusy}
                    onClick={handleBillConfirm}
                    className="w-full rounded-md bg-[var(--beetroot)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--beetroot-hover)] disabled:opacity-50"
                  >
                    {billBusy
                      ? "Placing order..."
                      : billPreview.requiresExtraConfirmation && billPreview.highValueWarned
                        ? `Confirm high-value order (> ₹2,000) · ₹${billPreview.totalAmount}`
                        : `Confirm order · ₹${billPreview.totalAmount}`}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={billBusy || streaming}
                  onClick={handleBillPreview}
                  className="w-full rounded-md border border-[var(--beetroot)] bg-[var(--beetroot-soft)] px-4 py-2 text-sm font-semibold text-[var(--beetroot)] transition hover:bg-[var(--beetroot)] hover:text-white disabled:opacity-50"
                >
                  {billBusy ? "Preparing preview..." : `Preview order · ₹${cart.subtotal}`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live Orders with 5-Step Progress Line */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-heading text-base font-semibold text-[var(--ink)]">
          Recent orders
        </h2>

        {orders.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ink-muted)]">No orders placed yet.</p>
        ) : (
          <div className="mt-3 space-y-4">
            {orders.slice(0, 4).map((o) => (
              <div
                key={o.order_id}
                className="border-t border-[var(--border)] pt-3 first:border-t-0 first:pt-0"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-sm text-[var(--ink)]">
                    {o.restaurant_name}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-[var(--ink)]">
                    ₹{o.total_amount}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                </p>

                <OrderProgressLine status={o.status} />

                {o.can_cancel && (
                  <button
                    type="button"
                    onClick={() => handleCancelOrder(o.order_id)}
                    className="mt-2.5 rounded border border-[var(--danger)]/40 px-2.5 py-1 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    Cancel order
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label="Toggle chat history"
            className="rounded p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-sm bg-[var(--beetroot)]" />
            <span className="font-heading text-lg font-bold tracking-tight text-[var(--ink)]">
              Twiggy Genie
            </span>
          </Link>
          <div className="hidden items-center gap-2 text-xs sm:flex">
            <span className="rounded bg-[var(--surface-muted)] px-2 py-0.5 text-[var(--ink-muted)]">
              {initialUser.city}
            </span>
            <span className="rounded bg-[var(--leaf-soft)] px-2 py-0.5 font-medium text-[var(--leaf)]">
              {initialUser.diet}
            </span>
            {initialUser.allergens.length > 0 && (
              <span className="rounded bg-[var(--danger-soft)] px-2 py-0.5 font-medium text-[var(--danger)]">
                No {initialUser.allergens.join(", ")}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="rounded-md border border-[var(--border)] p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSpeakReplies((s) => !s)}
            aria-label={speakReplies ? "Mute spoken replies" : "Speak replies aloud"}
            className={`rounded-md border p-1.5 ${
              speakReplies
                ? "border-[var(--beetroot)] bg-[var(--beetroot-soft)] text-[var(--beetroot)]"
                : "border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
            }`}
          >
            {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <Link
            href="/profile"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)]"
          >
            <User className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="rounded-md border border-[var(--border)] p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main layout */}
      <div className="relative flex min-h-0 flex-1">
        {/* Conversations sidebar (desktop + mobile drawer) */}
        <aside
          className={`${
            mobileNavOpen ? "absolute inset-y-0 left-0 z-30 flex" : "hidden"
          } w-60 flex-col border-r border-[var(--border)] bg-[var(--surface)] p-3 md:static md:flex`}
        >
          <button
            type="button"
            onClick={() => {
              setActiveConvId(null);
              setMessages([]);
              setError(null);
              setMobileNavOpen(false);
            }}
            className="flex items-center justify-center gap-2 rounded-md bg-[var(--beetroot)] px-3 py-2 text-sm font-medium text-white hover:bg-[var(--beetroot-hover)]"
          >
            <MessageSquarePlus className="h-4 w-4" /> New order chat
          </button>

          <div className="mt-4 flex-1 space-y-1 overflow-y-auto">
            {conversations.length === 0 ? (
              <p className="px-2 py-4 text-xs text-[var(--ink-muted)]">No past chats yet.</p>
            ) : (
              conversations.map((c) => (
                <div
                  key={c.id}
                  className={`group flex items-center justify-between rounded-md px-2.5 py-2 text-xs ${
                    activeConvId === c.id
                      ? "bg-[var(--beetroot-soft)] font-semibold text-[var(--beetroot)]"
                      : "text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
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
                    aria-label={`Delete ${c.title}`}
                    className="ml-1 hidden text-[var(--ink-muted)] hover:text-[var(--danger)] group-hover:block"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Chat column */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-4 py-5 pb-24 sm:px-6 lg:pb-6">
            {messages.length === 0 && (
              <div className="mx-auto mt-6 max-w-xl">
                <h1 className="font-heading text-2xl font-bold text-[var(--ink)]">
                  What would you like to eat, {initialUser.name}?
                </h1>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Searching {initialUser.city} with your {initialUser.diet} preferences
                  {initialUser.allergens.length > 0
                    ? ` (excluding ${initialUser.allergens.join(", ")})`
                    : ""}
                  .
                </p>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {EXAMPLE_ORDERS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => sendMessage(prompt)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 text-left text-sm text-[var(--ink)] transition hover:border-[var(--beetroot)] hover:bg-[var(--beetroot-soft)]/40"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const dishRows =
                m.role === "assistant" ? extractCompactDishes(m.toolTraces) : [];

              return (
                <div
                  key={m.id}
                  className={`mx-auto flex max-w-2xl flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === "user"
                        ? "max-w-[85%] bg-[var(--beetroot)] text-white"
                        : "w-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    }`}
                  >
                    {m.role === "assistant" ? (
                      m.content ? (
                        <InlineMarkdown text={m.content} />
                      ) : streaming ? (
                        "Checking kitchens..."
                      ) : (
                        "No reply was saved for this turn."
                      )
                    ) : (
                      m.content
                    )}

                    {/* Compact Dish Rows from search/menu tool calls */}
                    {dishRows.length > 0 && (
                      <div className="mt-3 divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg)]">
                        {dishRows.map((dish) => (
                          <div
                            key={dish.id}
                            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <DietaryMark vegType={dish.vegType} size={13} />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[var(--ink)]">
                                  {dish.name}
                                </div>
                                <div className="truncate text-[var(--ink-muted)]">
                                  {dish.restaurantName}
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-3 text-[var(--ink-muted)]">
                              <SpiceIndicator level={dish.spiceLevel} />
                              <span className="inline-flex items-center gap-0.5">
                                <Star className="h-3 w-3 fill-[var(--marigold)] text-[var(--marigold)]" />
                                {dish.rating.toFixed(1)}
                              </span>
                              <span>{dish.etaMinutes} min</span>
                              <span className="font-semibold tabular-nums text-[var(--ink)]">
                                ₹{dish.price}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Readable Tool Steps */}
                  {m.role === "assistant" && m.toolTraces.length > 0 && (
                    <div className="mt-1.5 w-full space-y-1">
                      {m.toolTraces.map((t, idx) => {
                        const traceKey = `${m.id}-${t.toolCallId}-${idx}`;
                        const open = Boolean(expandedTraces[traceKey]);
                        return (
                          <div key={traceKey} className="text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTraces((prev) => ({
                                  ...prev,
                                  [traceKey]: !prev[traceKey],
                                }))
                              }
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${
                                t.isError
                                  ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                                  : "text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
                              }`}
                            >
                              {open ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                              <span>{formatToolStepLabel(t)}</span>
                            </button>
                            {open && (
                              <div className="mt-1 rounded border border-[var(--border)] bg-[var(--surface)] p-2 font-mono text-[11px] text-[var(--ink-muted)]">
                                <div className="overflow-x-auto">
                                  Args: {JSON.stringify(t.args)}
                                </div>
                                <div className="mt-1 max-h-28 overflow-auto">
                                  Result: {JSON.stringify(t.result)}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {error && (
              <div className="mx-auto max-w-2xl rounded-md border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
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
            className="border-t border-[var(--border)] bg-[var(--surface)] p-3 sm:px-6"
          >
            {(listening || voiceError) && (
              <div className="mx-auto mb-2 flex max-w-2xl items-center justify-between text-xs">
                {listening ? (
                  <span className="inline-flex items-center gap-1.5 rounded bg-[var(--beetroot-soft)] px-2.5 py-1 font-medium text-[var(--beetroot)]">
                    <span className="h-2 w-2 rounded-full bg-[var(--beetroot)]" />
                    Listening... speak your order, then press Send
                  </span>
                ) : (
                  <span className="rounded bg-[var(--danger-soft)] px-2.5 py-1 text-[var(--danger)]">
                    {voiceError}
                  </span>
                )}
              </div>
            )}
            <div className="mx-auto flex max-w-2xl items-center gap-2">
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-pressed={listening}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                title={
                  speechSupported
                    ? listening
                      ? "Stop listening"
                      : "Speak your order"
                    : "Voice input not supported in this browser"
                }
                className={`rounded-md border p-2.5 ${
                  listening
                    ? "border-[var(--beetroot)] bg-[var(--beetroot)] text-white"
                    : "border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Tell Genie what you want (English or Hinglish)..."
                className="flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3 py-2.5 text-xs font-semibold text-[var(--danger)]"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--beetroot)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--beetroot-hover)] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </form>
        </main>

        {/* Desktop Right Sidebar: Restaurant Bill + Order Progress */}
        <aside className="hidden w-88 shrink-0 overflow-y-auto border-l border-[var(--border)] bg-[var(--bg)] p-4 lg:block">
          {billAndOrdersPanel}
        </aside>
      </div>

      {/* Mobile (360px+) Sticky Bill Bar & Bottom Sheet */}
      <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSheetOpen(true)}
          className="flex w-full items-center justify-between rounded-md bg-[var(--beetroot)] px-4 py-2 text-sm font-medium text-white"
        >
          <span className="inline-flex items-center gap-2">
            <Receipt className="h-4 w-4" />
            {totalCartItems > 0
              ? `${totalCartItems} item${totalCartItems > 1 ? "s" : ""} · ₹${cart?.subtotal ?? 0}`
              : "View bill & orders"}
          </span>
          <span className="text-xs underline">
            {pendingPreview ? "Confirm ready" : "Open"}
          </span>
        </button>
      </div>

      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-40 flex flex-col justify-end bg-black/50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Your bill and orders"
        >
          <div className="max-h-[85vh] overflow-y-auto rounded-t-2xl bg-[var(--bg)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-heading text-base font-bold text-[var(--ink)]">
                Bill &amp; Orders
              </span>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close bill"
                className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {billAndOrdersPanel}
          </div>
        </div>
      )}
    </div>
  );
}
