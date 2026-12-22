import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Send,
  RefreshCw,
  LogOut,
  Ghost,
  MessageSquare,
  Users,
  Smile,
  Mic,
  Trash2,
  Reply,
  X,
  ShieldAlert,
} from "lucide-react";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL;
const CACHE_KEY = "monerkothakoi_messages";
const MAX_VOICE_SECONDS = 60;
const CHAT_BG_IMAGE = `url("/bg.jpg")`;

const EMOJIS = [
  "😂",
  "🤣",
  "😅",
  "😊",
  "😍",
  "🥰",
  "😎",
  "🤔",
  "🙄",
  "😭",
  "😡",
  "🤯",
  "🫡",
  "👻",
  "🔥",
  "💯",
  "👍",
  "👎",
  "🙏",
  "❤️",
  "💔",
  "🎉",
  "☕",
  "🍵",
];

function formatDuration(sec = 0) {
  const safe = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(safe / 60)).padStart(2, "0");
  const s = String(safe % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function pickAudioMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function createMessageId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const [status, setStatus] = useState("idle"); // idle | waiting | connected | disconnected
  const [onlineCount, setOnlineCount] = useState(0);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerRecording, setPartnerRecording] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [input, setInput] = useState("");
  const [mobileHeight, setMobileHeight] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null); // { id, type, text, duration, sender }
  const [privacyCurtain, setPrivacyCurtain] = useState(false);

  // Voice recording states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [micError, setMicError] = useState("");

  const [messages, setMessages] = useState(() => {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const socketRef = useRef(null);
  const mainRef = useRef(null);
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const inputRef = useRef(null);
  const statusRef = useRef(status);
  const longPressTimerRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const recordingSecRef = useRef(0);
  const actionAfterStopRef = useRef("discard"); // "send" | "discard"
  const isRecordingRef = useRef(false);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  // Tab switch / app switcher / screen capture overlay curtain (OS-level block সম্ভব নয়)
  useEffect(() => {
    const handleVisibility = () => {
      setPrivacyCurtain(document.hidden);
    };
    const handleBlur = () => {
      if (statusRef.current === "connected") {
        setPrivacyCurtain(true);
      }
    };
    const handleFocus = () => {
      setPrivacyCurtain(false);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  const emitStopVoiceRecording = () => {
    if (isRecordingRef.current) {
      socketRef.current?.emit("stop_voice_recording");
    }
  };

  const stopMediaStream = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const resetVoiceState = () => {
    emitStopVoiceRecording();
    actionAfterStopRef.current = "discard";
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore already stopped recorder
      }
    }
    stopMediaStream();
    chunksRef.current = [];
    setIsRecording(false);
    isRecordingRef.current = false;
    setRecordingSec(0);
    recordingSecRef.current = 0;
    setMicError("");
  };

  // Double-offset ছাড়া শুধু keyboard height অনুযায়ী container height sync
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const syncHeight = () => {
      if (window.innerWidth >= 640) {
        setMobileHeight(null);
        return;
      }

      const heightDiff = window.innerHeight - vv.height;
      if (heightDiff > 120) {
        setMobileHeight(`${Math.round(vv.height)}px`);
      } else {
        setMobileHeight(null);
      }

      requestAnimationFrame(() => {
        if (mainRef.current) {
          mainRef.current.scrollTop = mainRef.current.scrollHeight;
        }
      });
    };

    syncHeight();
    vv.addEventListener("resize", syncHeight);
    window.addEventListener("resize", syncHeight);

    return () => {
      vv.removeEventListener("resize", syncHeight);
      window.removeEventListener("resize", syncHeight);
    };
  }, []);

  useEffect(() => {
    try {
      const cacheable = messages.filter((m) => m.type !== "audio");
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(cacheable));
    } catch {
      // Ignore storage quota errors
    }

    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, partnerTyping, partnerRecording]);

  useEffect(() => {
    const newSocket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
    });
    socketRef.current = newSocket;

    newSocket.on("online_count", (count) => {
      setOnlineCount(count);
    });

    newSocket.on("waiting", () => {
      setStatus("waiting");
      setPartnerTyping(false);
      setPartnerRecording(false);
      setReplyTarget(null);
      resetVoiceState();
    });

    newSocket.on("matched", () => {
      setStatus("connected");
      setPartnerTyping(false);
      setPartnerRecording(false);
      setShowEmojiPicker(false);
      setReplyTarget(null);
      setMessages([]);
      resetVoiceState();
      sessionStorage.removeItem(CACHE_KEY);
    });

    newSocket.on("partner_typing", () => {
      setPartnerTyping(true);
    });

    newSocket.on("partner_stop_typing", () => {
      setPartnerTyping(false);
    });

    newSocket.on("partner_voice_recording", () => {
      setPartnerRecording(true);
    });

    newSocket.on("partner_stop_voice_recording", () => {
      setPartnerRecording(false);
    });

    newSocket.on("receive_message", (msg) => {
      setPartnerTyping(false);
      setPartnerRecording(false);
      setMessages((prev) => [
        ...prev,
        {
          ...msg,
          id: msg.id || createMessageId(),
          sender: "stranger",
        },
      ]);
    });

    newSocket.on("partner_disconnected", () => {
      setStatus("disconnected");
      setPartnerTyping(false);
      setPartnerRecording(false);
      setShowEmojiPicker(false);
      resetVoiceState();
    });

    return () => {
      clearTimeout(typingTimeoutRef.current);
      clearTimeout(longPressTimerRef.current);
      resetVoiceState();
      newSocket.close();
      socketRef.current = null;
      sessionStorage.removeItem(CACHE_KEY);
    };
  }, []);

  const emitStopTyping = () => {
    clearTimeout(typingTimeoutRef.current);
    socketRef.current?.emit("stop_typing");
  };

  const handleInputChange = (e) => {
    const value = e.target.value;
    setInput(value);

    if (statusRef.current !== "connected" || !socketRef.current) return;

    socketRef.current.emit("typing");
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit("stop_typing");
    }, 1200);
  };

  const handleInputFocus = () => {
    setShowEmojiPicker(false);
    setTimeout(() => {
      if (mainRef.current) {
        mainRef.current.scrollTop = mainRef.current.scrollHeight;
      }
    }, 150);
  };

  const handleAddEmoji = (emoji) => {
    if (statusRef.current !== "connected") return;
    setInput((prev) => prev + emoji);
    inputRef.current?.focus({ preventScroll: true });

    if (socketRef.current) {
      socketRef.current.emit("typing");
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socketRef.current?.emit("stop_typing");
      }, 1200);
    }
  };

  const handleSelectReply = (msg) => {
    if (statusRef.current !== "connected") return;
    setReplyTarget({
      id: msg.id,
      type: msg.type === "audio" ? "audio" : "text",
      text: msg.type === "audio" ? "ভয়েস নোট" : msg.text,
      duration: msg.duration || 0,
      sender: msg.sender,
    });
    inputRef.current?.focus({ preventScroll: true });
  };

  const startLongPressReply = (msg) => {
    clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      handleSelectReply(msg);
    }, 420);
  };

  const cancelLongPressReply = () => {
    clearTimeout(longPressTimerRef.current);
  };

  const handleFindPartner = () => {
    const socket = socketRef.current;
    if (!socket) return;
    emitStopTyping();
    resetVoiceState();
    setPartnerTyping(false);
    setPartnerRecording(false);
    setShowEmojiPicker(false);
    setReplyTarget(null);
    setMessages([]);
    sessionStorage.removeItem(CACHE_KEY);
    socket.emit("find_partner");
  };

  const handleLeave = () => {
    const socket = socketRef.current;
    if (!socket) return;
    emitStopTyping();
    resetVoiceState();
    socket.emit("skip_partner");
    setStatus("idle");
    setPartnerTyping(false);
    setPartnerRecording(false);
    setShowEmojiPicker(false);
    setReplyTarget(null);
    setMessages([]);
    sessionStorage.removeItem(CACHE_KEY);
  };

  const keepKeyboardOpen = () => {
    requestAnimationFrame(() => {
      if (statusRef.current === "connected") {
        inputRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const startRecording = async () => {
    if (statusRef.current !== "connected" || isRecordingRef.current) return;
    setMicError("");
    setShowEmojiPicker(false);
    emitStopTyping();

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicError("এই ব্রাউজারে ভয়েস রেকর্ডিং সাপোর্ট করছে না।");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      actionAfterStopRef.current = "send";
      recordingSecRef.current = 0;
      setRecordingSec(0);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalDuration = Math.max(1, recordingSecRef.current);
        const action = actionAfterStopRef.current;
        const blobType = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });

        stopMediaStream();
        chunksRef.current = [];
        setIsRecording(false);
        isRecordingRef.current = false;
        setRecordingSec(0);
        recordingSecRef.current = 0;
        socketRef.current?.emit("stop_voice_recording");

        if (
          action !== "send" ||
          blob.size === 0 ||
          statusRef.current !== "connected"
        ) {
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          const socket = socketRef.current;
          if (
            typeof reader.result !== "string" ||
            !socket ||
            statusRef.current !== "connected"
          ) {
            return;
          }

          const msg = {
            id: createMessageId(),
            type: "audio",
            audioUrl: reader.result,
            duration: finalDuration,
            replyTo: replyTarget || null,
            sender: "me",
            timestamp: Date.now(),
          };

          socket.emit("send_message", msg);
          setMessages((prev) => [...prev, msg]);
          setReplyTarget(null);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(200);
      setIsRecording(true);
      isRecordingRef.current = true;
      socketRef.current?.emit("voice_recording");

      recordTimerRef.current = setInterval(() => {
        recordingSecRef.current += 1;
        setRecordingSec(recordingSecRef.current);
        if (recordingSecRef.current >= MAX_VOICE_SECONDS) {
          stopAndSendRecording();
        }
      }, 1000);
    } catch {
      stopMediaStream();
      setIsRecording(false);
      isRecordingRef.current = false;
      socketRef.current?.emit("stop_voice_recording");
      setMicError("মাইক্রোফোন পারমিশন পাওয়া যায়নি।");
    }
  };

  const stopAndSendRecording = () => {
    if (
      !mediaRecorderRef.current ||
      mediaRecorderRef.current.state === "inactive"
    )
      return;
    actionAfterStopRef.current = "send";
    mediaRecorderRef.current.stop();
  };

  const cancelRecording = () => {
    resetVoiceState();
  };

  const handleSend = (e) => {
    e.preventDefault();
    if (isRecordingRef.current) {
      stopAndSendRecording();
      return;
    }

    const socket = socketRef.current;
    if (!input.trim() || statusRef.current !== "connected" || !socket) return;

    const msg = {
      id: createMessageId(),
      type: "text",
      text: input.trim(),
      replyTo: replyTarget || null,
      sender: "me",
      timestamp: Date.now(),
    };

    emitStopTyping();
    socket.emit("send_message", msg);
    setMessages((prev) => [...prev, msg]);
    setInput("");
    setReplyTarget(null);
    setShowEmojiPicker(false);
    keepKeyboardOpen();
  };

  const statusText =
    status === "idle"
      ? "বের হলেই সব হাওয়া • কোনো ডেটাবেজ নাই"
      : status === "waiting"
        ? "র‍্যান্ডম আড্ডাবাজ খুঁজছি..."
        : status === "connected"
          ? partnerRecording
            ? "ওপাশে ভয়েস রেকর্ড হচ্ছে..."
            : partnerTyping
              ? "ওপাশে কিবোর্ড গরম হচ্ছে..."
              : "একজন অচেনা মানুষের সাথে যুক্ত হয়েছেন"
          : "সঙ্গী হাওয়া হয়ে গেছে!";

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      className="h-[100dvh] w-full bg-gradient-to-br from-zinc-950 via-[#0d1020] to-zinc-950 text-zinc-100 flex flex-col items-center justify-start sm:justify-center p-0 sm:p-4 overflow-hidden select-none"
    >
      <div
        style={mobileHeight ? { height: mobileHeight } : undefined}
        className="relative w-full max-w-2xl bg-zinc-900/95 backdrop-blur-xl border-0 sm:border border-indigo-500/20 rounded-none sm:rounded-2xl shadow-2xl shadow-indigo-950/40 overflow-hidden flex flex-col h-full sm:h-[86vh]"
      >
        {/* Tab/App Switch Privacy Curtain (OS screenshot block করা সম্ভব নয়) */}
        {privacyCurtain && status === "connected" && (
          <div className="absolute inset-0 z-50 bg-zinc-950/90 backdrop-blur-xl flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="p-3.5 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 text-cyan-300">
              <ShieldAlert size={32} />
            </div>
            <p className="text-sm font-semibold text-white">
              গোপনীয়তার পর্দা সক্রিয়
            </p>
            <p className="text-xs text-zinc-400 max-w-xs">
              ওয়েব ব্রাউজারে সিস্টেম-লেভেল স্ক্রিনশট ব্লক করা যায় না; অ্যাপে
              ফিরে এলে চ্যাট দেখা যাবে।
            </p>
          </div>
        )}

        {/* Header + Live Online User Counter */}
        <header className="px-3.5 py-3 sm:px-5 sm:py-4 bg-zinc-900/95 border-b border-zinc-800/90 flex flex-col gap-2.5 sm:gap-3 shrink-0 z-10">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 bg-indigo-500/15 text-cyan-400 border border-indigo-500/25 rounded-xl shrink-0">
                <Ghost size={20} className="sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <img
                  src="/logo.webp"
                  alt="মনের কথা কই"
                  draggable={false}
                  className="h-6 sm:h-8 w-auto max-w-[150px] sm:max-w-none object-contain"
                />
                <p className="hidden sm:block text-xs text-zinc-400 truncate">
                  {statusText}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <div
                title="এখন অনলাইনে আছেন"
                className="flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[11px] sm:text-xs font-semibold rounded-full whitespace-nowrap"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <Users size={13} className="shrink-0" />
                <span>{onlineCount} জন লাইনে</span>
              </div>

              {status !== "idle" && (
                <div className="hidden sm:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFindPartner}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={15} />
                    পরেরজন
                  </button>
                  <button
                    type="button"
                    onClick={handleLeave}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-amber-600/80 text-zinc-200 text-sm font-medium rounded-lg transition cursor-pointer whitespace-nowrap"
                  >
                    <LogOut size={15} />
                    পালাই
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Status + Action Buttons */}
          <div className="flex sm:hidden items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 px-2.5 py-1 rounded-full bg-zinc-950/70 border border-zinc-800/90">
              {status === "waiting" ? (
                <span className="w-2 h-2 rounded-full border-2 border-cyan-400/40 border-t-cyan-400 animate-spin shrink-0" />
              ) : partnerRecording ? (
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
              ) : partnerTyping ? (
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    status === "connected"
                      ? "bg-emerald-400"
                      : status === "disconnected"
                        ? "bg-amber-400"
                        : "bg-zinc-500"
                  }`}
                />
              )}
              <p
                className={`text-[11px] font-medium truncate ${
                  partnerRecording
                    ? "text-rose-300"
                    : partnerTyping
                      ? "text-cyan-300"
                      : "text-zinc-300"
                }`}
              >
                {statusText}
              </p>
            </div>

            {status !== "idle" && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleFindPartner}
                  className="group flex items-center gap-1 min-h-[32px] px-2.5 py-1 bg-gradient-to-r from-indigo-600 to-cyan-600/90 hover:from-indigo-500 hover:to-cyan-500 active:scale-95 text-white text-xs font-semibold rounded-lg shadow-sm shadow-indigo-950/60 border border-indigo-400/20 transition-all duration-150 cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  <RefreshCw
                    size={13}
                    className="transition-transform duration-300 group-active:rotate-180"
                  />
                  পরেরজন
                </button>
                <button
                  type="button"
                  onClick={handleLeave}
                  className="flex items-center gap-1 min-h-[32px] px-2.5 py-1 bg-zinc-900/90 hover:bg-amber-500/15 active:scale-95 text-zinc-300 hover:text-amber-200 text-xs font-medium rounded-lg border border-zinc-700/80 hover:border-amber-500/40 transition-all duration-150 cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  <LogOut size={13} />
                  পালাই
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Chat Area with WhatsApp-style Low-Opacity Background */}
        <main
          ref={mainRef}
          className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-4 sm:p-5 bg-[#0b0d17]"
        >
          <div
            aria-hidden="true"
            style={{
              backgroundImage: CHAT_BG_IMAGE,
              backgroundRepeat: "no-repeat",
              backgroundSize: "cover",
              backgroundAttachment: "local",
            }}
            className="absolute inset-0 opacity-[0.14] blur-[2px] grayscale pointer-events-none select-none"
          />

          <div className="relative z-10 min-h-full flex flex-col space-y-3">
            {status === "idle" && (
              <div className="my-auto flex flex-col items-center justify-center text-center gap-4 px-2 py-8">
                <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-500/25 backdrop-blur-sm">
                  <MessageSquare
                    size={40}
                    className="text-indigo-400 sm:w-11 sm:h-11"
                  />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg sm:text-xl font-semibold text-white">
                    মনের কথা খুলে বলো!
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-400 max-w-sm">
                    ডেটাবেজ-এর বালাই নাই, ট্যাব কাটলেই সব চ্যাট রাম-এ উধাও।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleFindPartner}
                  className="mt-2 px-6 py-2.5 sm:px-7 sm:py-3 bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm sm:text-base font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition cursor-pointer"
                >
                  আড্ডা শুরু হোক
                </button>
              </div>
            )}

            {status === "waiting" && (
              <div className="my-auto flex flex-col items-center justify-center text-center gap-3 px-4 py-8">
                <div className="w-10 h-10 border-4 border-indigo-500/30 border-t-cyan-400 rounded-full animate-spin" />
                <p className="text-sm sm:text-base text-zinc-300 font-medium">
                  চায়ের কাপে চুমুক দাও, কাউকে ধরে আনছি...
                </p>
              </div>
            )}

            {(status === "connected" || status === "disconnected") && (
              <>
                {messages.length === 0 && status === "connected" && (
                  <div className="text-center text-xs sm:text-sm text-zinc-400 my-10">
                    কানেকশন পাক্কা! মেসেজ ধরে রিপ্লাই দিতে পারো।
                  </div>
                )}

                {messages.map((msg, idx) => {
                  const isMe = msg.sender === "me";
                  return (
                    <div
                      key={msg.id || idx}
                      className={`group flex items-end gap-1.5 ${
                        isMe ? "justify-end" : "justify-start"
                      }`}
                    >
                      {isMe && status === "connected" && (
                        <button
                          type="button"
                          onClick={() => handleSelectReply(msg)}
                          title="রিপ্লাই দাও"
                          className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 transition cursor-pointer shrink-0"
                        >
                          <Reply size={14} />
                        </button>
                      )}

                      <div
                        onPointerDown={() => startLongPressReply(msg)}
                        onPointerUp={cancelLongPressReply}
                        onPointerLeave={cancelLongPressReply}
                        onPointerCancel={cancelLongPressReply}
                        className={`max-w-[82%] sm:max-w-[72%] px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-sm touch-manipulation ${
                          isMe
                            ? "bg-gradient-to-r from-indigo-600 to-indigo-500 text-white rounded-br-sm"
                            : "bg-zinc-800/95 border border-zinc-700/70 text-zinc-100 rounded-bl-sm backdrop-blur-sm"
                        }`}
                      >
                        {msg.replyTo && (
                          <div
                            className={`mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 text-xs ${
                              isMe
                                ? "bg-indigo-950/50 border-cyan-300 text-indigo-100"
                                : "bg-zinc-900/80 border-indigo-400 text-zinc-300"
                            }`}
                          >
                            <div className="text-[10px] font-semibold opacity-85">
                              {msg.replyTo.sender === "me"
                                ? "নিজের মেসেজ"
                                : "অচেনা সঙ্গী"}
                            </div>
                            <div className="truncate">
                              {msg.replyTo.type === "audio"
                                ? `ভয়েস নোট (${formatDuration(msg.replyTo.duration)})`
                                : msg.replyTo.text}
                            </div>
                          </div>
                        )}

                        {msg.type === "audio" ? (
                          <div className="space-y-1.5 min-w-[190px] sm:min-w-[230px]">
                            <audio
                              src={msg.audioUrl}
                              controls
                              controlsList="nodownload"
                              preload="metadata"
                              className="w-full h-9"
                            />
                            <div className="text-[11px] opacity-80 flex items-center justify-between">
                              <span>ভয়েস নোট</span>
                              <span>{formatDuration(msg.duration)}</span>
                            </div>
                          </div>
                        ) : (
                          msg.text
                        )}
                      </div>

                      {!isMe && status === "connected" && (
                        <button
                          type="button"
                          onClick={() => handleSelectReply(msg)}
                          title="রিপ্লাই দাও"
                          className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-lg bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 transition cursor-pointer shrink-0"
                        >
                          <Reply size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}

                {partnerRecording && status === "connected" && (
                  <div className="flex justify-start">
                    <div className="bg-rose-950/75 border border-rose-500/35 px-4 py-2.5 rounded-2xl rounded-bl-sm flex items-center gap-2 text-xs text-rose-200 backdrop-blur-sm">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                      <Mic size={14} className="text-rose-400" />
                      <span>ভয়েস পাঠাচ্ছে...</span>
                    </div>
                  </div>
                )}

                {partnerTyping &&
                  !partnerRecording &&
                  status === "connected" && (
                    <div className="flex justify-start">
                      <div className="bg-zinc-800/95 border border-indigo-500/25 px-4 py-3 rounded-2xl rounded-bl-sm flex items-center gap-1.5 backdrop-blur-sm">
                        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.2s]" />
                        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.1s]" />
                        <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce" />
                      </div>
                    </div>
                  )}

                {status === "disconnected" && (
                  <div className="text-center py-3">
                    <span className="inline-block px-3.5 py-1.5 bg-zinc-800/95 border border-zinc-700/60 text-zinc-400 text-xs rounded-full backdrop-blur-sm">
                      অচেনা মানুষটা পালিয়ে গেছে। নতুন কারও জন্য
                      &ldquo;পরেরজন&rdquo; চাপো।
                    </span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>
        </main>

        {/* Reply Preview + Emoji Popover + Input / Live Voice Bar */}
        <div className="relative p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 bg-zinc-900/95 border-t border-zinc-800/90 shrink-0 space-y-2.5 z-10">
          {micError && (
            <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
              {micError}
            </div>
          )}

          {replyTarget && status === "connected" && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/90 border border-indigo-500/30 border-l-4 border-l-cyan-400">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-cyan-300">
                  {replyTarget.sender === "me"
                    ? "নিজের মেসেজে রিপ্লাই"
                    : "অচেনা সঙ্গীর মেসেজে রিপ্লাই"}
                </div>
                <div className="text-xs text-zinc-300 truncate">
                  {replyTarget.type === "audio"
                    ? `ভয়েস নোট (${formatDuration(replyTarget.duration)})`
                    : replyTarget.text}
                </div>
              </div>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setReplyTarget(null)}
                className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
                title="রিপ্লাই বাতিল"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {showEmojiPicker && !isRecording && status === "connected" && (
            <div className="p-2.5 sm:p-3 bg-zinc-950 border border-indigo-500/25 rounded-xl grid grid-cols-6 sm:grid-cols-8 gap-1 sm:gap-1.5 shadow-xl max-h-44 overflow-y-auto">
              {EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleAddEmoji(emoji)}
                  className="h-9 flex items-center justify-center rounded-lg hover:bg-indigo-500/20 text-lg transition cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleSend}
            className="flex items-center gap-1.5 sm:gap-2"
          >
            {isRecording ? (
              <>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={cancelRecording}
                  className="p-2.5 sm:p-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl transition cursor-pointer shrink-0"
                  title="বাতিল"
                >
                  <Trash2 size={18} />
                </button>

                <div className="flex-1 min-w-0 flex items-center justify-between gap-2 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3">
                  <div className="flex items-center gap-2 text-xs sm:text-sm text-rose-300 font-medium truncate">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    <span>রেকর্ডিং হচ্ছে...</span>
                  </div>
                  <span className="text-xs sm:text-sm font-mono text-rose-200 shrink-0">
                    {formatDuration(recordingSec)}
                  </span>
                </div>

                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={stopAndSendRecording}
                  title="ভয়েস পাঠাও"
                  className="p-2.5 sm:p-3 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl transition cursor-pointer shrink-0"
                >
                  <Send size={18} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={status !== "connected"}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setShowEmojiPicker((prev) => !prev);
                    keepKeyboardOpen();
                  }}
                  className="p-2.5 sm:p-3 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-amber-300 rounded-xl transition cursor-pointer shrink-0"
                  title="ইমোজি"
                >
                  <Smile size={18} />
                </button>

                <button
                  type="button"
                  disabled={status !== "connected"}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={startRecording}
                  className="p-2.5 sm:p-3 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-cyan-300 rounded-xl transition cursor-pointer shrink-0"
                  title="ভয়েস রেকর্ড"
                >
                  <Mic size={18} />
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="send"
                  value={input}
                  onChange={handleInputChange}
                  onFocus={handleInputFocus}
                  disabled={status !== "connected"}
                  placeholder={
                    status === "connected"
                      ? replyTarget
                        ? "রিপ্লাই লেখো..."
                        : "মনের কথা লেখো..."
                      : "আগে কাউকে আসতে দাও..."
                  }
                  className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 focus:border-cyan-500/70 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-base sm:text-sm outline-none disabled:opacity-50 placeholder:text-zinc-500"
                />

                <button
                  type="submit"
                  disabled={status !== "connected" || !input.trim()}
                  onMouseDown={(e) => e.preventDefault()}
                  title="পাঠাও"
                  className="p-2.5 sm:p-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white rounded-xl transition cursor-pointer shrink-0"
                >
                  <Send size={18} />
                </button>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
