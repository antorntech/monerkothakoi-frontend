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
} from "lucide-react";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL;
const CACHE_KEY = "monerkothakoi_messages";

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

export default function App() {
  const [socket, setSocket] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | waiting | connected | disconnected
  const [onlineCount, setOnlineCount] = useState(0);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState(() => {
    const cached = sessionStorage.getItem(CACHE_KEY);
    return cached ? JSON.parse(cached) : [];
  });

  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(messages));
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, partnerTyping]);

  useEffect(() => {
    const newSocket = io(SOCKET_URL, {
      transports: ["websocket", "polling"],
    });
    setSocket(newSocket);

    newSocket.on("online_count", (count) => {
      setOnlineCount(count);
    });

    newSocket.on("waiting", () => {
      setStatus("waiting");
      setPartnerTyping(false);
    });

    newSocket.on("matched", () => {
      setStatus("connected");
      setPartnerTyping(false);
      setShowEmojiPicker(false);
      setMessages([]);
      sessionStorage.removeItem(CACHE_KEY);
    });

    newSocket.on("partner_typing", () => {
      setPartnerTyping(true);
    });

    newSocket.on("partner_stop_typing", () => {
      setPartnerTyping(false);
    });

    newSocket.on("receive_message", (msg) => {
      setPartnerTyping(false);
      setMessages((prev) => [...prev, msg]);
    });

    newSocket.on("partner_disconnected", () => {
      setStatus("disconnected");
      setPartnerTyping(false);
      setShowEmojiPicker(false);
    });

    return () => {
      clearTimeout(typingTimeoutRef.current);
      newSocket.close();
      sessionStorage.removeItem(CACHE_KEY);
    };
  }, []);

  const emitStopTyping = () => {
    clearTimeout(typingTimeoutRef.current);
    socket?.emit("stop_typing");
  };

  const handleInputChange = (e) => {
    const value = e.target.value;
    setInput(value);

    if (status !== "connected" || !socket) return;

    socket.emit("typing");
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit("stop_typing");
    }, 1200);
  };

  const handleAddEmoji = (emoji) => {
    if (status !== "connected") return;
    setInput((prev) => prev + emoji);
    inputRef.current?.focus();

    if (socket) {
      socket.emit("typing");
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit("stop_typing");
      }, 1200);
    }
  };

  const handleFindPartner = () => {
    if (!socket) return;
    emitStopTyping();
    setPartnerTyping(false);
    setShowEmojiPicker(false);
    setMessages([]);
    sessionStorage.removeItem(CACHE_KEY);
    socket.emit("find_partner");
  };

  const handleLeave = () => {
    if (!socket) return;
    emitStopTyping();
    socket.emit("skip_partner");
    setStatus("idle");
    setPartnerTyping(false);
    setShowEmojiPicker(false);
    setMessages([]);
    sessionStorage.removeItem(CACHE_KEY);
  };

  const handleSend = (e) => {
    e.preventDefault();
    if (!input.trim() || status !== "connected" || !socket) return;

    const msg = {
      text: input.trim(),
      sender: "me",
      timestamp: Date.now(),
    };

    emitStopTyping();
    socket.emit("send_message", msg);
    setMessages((prev) => [...prev, msg]);
    setInput("");
    setShowEmojiPicker(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 via-[#0d1020] to-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-zinc-900/90 backdrop-blur-xl border border-indigo-500/20 rounded-2xl shadow-2xl shadow-indigo-950/40 overflow-hidden flex flex-col h-[86vh]">
        {/* Header + Live Online User Counter */}
        <header className="px-5 py-4 bg-zinc-900/95 border-b border-zinc-800/90 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/15 text-cyan-400 border border-indigo-500/25 rounded-xl">
              <Ghost size={24} />
            </div>
            <div>
              <img src="/logo.webp" alt="মনের কথা কই" className="h-8 w-auto" />
              <p className="text-xs text-zinc-400">
                {status === "idle" && "বের হলেই সব হাওয়া • কোনো ডেটাবেজ নাই"}
                {status === "waiting" && "র‍্যান্ডম আড্ডাবাজ খুঁজছি..."}
                {status === "connected" &&
                  (partnerTyping
                    ? "ওপাশে কিবোর্ড গরম হচ্ছে..."
                    : "একজন অচেনা মানুষের সাথে যুক্ত হয়েছেন")}
                {status === "disconnected" && "সঙ্গী হাওয়া হয়ে গেছে!"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              title="এখন অনলাইনে আছেন"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-semibold rounded-full"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <Users size={14} />
              <span>{onlineCount} জন লাইনে</span>
            </div>

            {status !== "idle" && (
              <>
                <button
                  onClick={handleFindPartner}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition cursor-pointer"
                >
                  <RefreshCw size={15} />
                  পরেরজন
                </button>
                <button
                  onClick={handleLeave}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-amber-600/80 text-zinc-200 text-sm font-medium rounded-lg transition cursor-pointer"
                >
                  <LogOut size={15} />
                  পালাই
                </button>
              </>
            )}
          </div>
        </header>

        {/* Chat Area */}
        <main className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#0b0d17]/60">
          {status === "idle" && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-4">
              <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                <MessageSquare size={44} className="text-indigo-400" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-semibold text-white">
                  মনের কথা কই — কোনো সাক্ষী নাই!
                </h2>
                <p className="text-sm text-zinc-400 max-w-sm">
                  ডেটাবেজ-এর বালাই নাই, ট্যাব কাটলেই সব চ্যাট রাম-এ উধাও।
                </p>
              </div>
              <button
                onClick={handleFindPartner}
                className="mt-2 px-7 py-3 bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/25 transition cursor-pointer"
              >
                আড্ডা শুরু হোক
              </button>
            </div>
          )}

          {status === "waiting" && (
            <div className="h-full flex flex-col items-center justify-center text-center gap-3">
              <div className="w-10 h-10 border-4 border-indigo-500/30 border-t-cyan-400 rounded-full animate-spin" />
              <p className="text-zinc-300 font-medium">
                চায়ের কাপে চুমুক দাও, কাউকে ধরে আনছি...
              </p>
            </div>
          )}

          {(status === "connected" || status === "disconnected") && (
            <>
              {messages.length === 0 && status === "connected" && (
                <div className="text-center text-sm text-zinc-500 my-10">
                  কানেকশন পাক্কা! এবার মনের ঝাঁপি খোলো।
                </div>
              )}

              {messages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex ${msg.sender === "me" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-sm ${
                      msg.sender === "me"
                        ? "bg-gradient-to-r from-indigo-600 to-indigo-500 text-white rounded-br-sm"
                        : "bg-zinc-800/90 border border-zinc-700/60 text-zinc-100 rounded-bl-sm"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}

              {partnerTyping && status === "connected" && (
                <div className="flex justify-start">
                  <div className="bg-zinc-800/90 border border-indigo-500/25 px-4 py-3 rounded-2xl rounded-bl-sm flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.2s]" />
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.1s]" />
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce" />
                  </div>
                </div>
              )}

              {status === "disconnected" && (
                <div className="text-center py-4">
                  <span className="inline-block px-4 py-1.5 bg-zinc-800/90 border border-zinc-700/60 text-zinc-400 text-xs rounded-full">
                    অচেনা মানুষটা পালিয়ে গেছে। নতুন কারও জন্য
                    &ldquo;পরেরজন&rdquo; চাপো।
                  </span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )}
        </main>

        {/* Emoji Popover + Input */}
        <div className="relative p-4 bg-zinc-900/95 border-t border-zinc-800/90">
          {showEmojiPicker && status === "connected" && (
            <div className="mb-3 p-3 bg-zinc-950 border border-indigo-500/25 rounded-xl grid grid-cols-8 gap-1.5 shadow-xl">
              {EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleAddEmoji(emoji)}
                  className="h-9 flex items-center justify-center rounded-lg hover:bg-indigo-500/20 text-lg transition cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSend} className="flex items-center gap-2">
            <button
              type="button"
              disabled={status !== "connected"}
              onClick={() => setShowEmojiPicker((prev) => !prev)}
              className="p-3 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-amber-300 rounded-xl transition cursor-pointer"
              title="ইমোজি"
            >
              <Smile size={18} />
            </button>

            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={handleInputChange}
              disabled={status !== "connected"}
              placeholder={
                status === "connected"
                  ? "চাপাবাজি বা মনের কথা লেখো..."
                  : "আগে কাউকে জুটিয়ে নাও..."
              }
              className="flex-1 bg-zinc-950 border border-zinc-800 focus:border-cyan-500/70 rounded-xl px-4 py-3 text-sm outline-none disabled:opacity-50 placeholder:text-zinc-500"
            />

            <button
              type="submit"
              disabled={status !== "connected" || !input.trim()}
              title="পাঠাও"
              className="p-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-zinc-800 disabled:text-zinc-600 text-white rounded-xl transition cursor-pointer"
            >
              <Send size={18} />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
