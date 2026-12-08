"use client";

import React, { useEffect, useRef, useState } from "react";
import { User } from "firebase/auth";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flag,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Maximize2,
  Send,
  ShieldAlert,
  SkipForward,
  SmilePlus,
  Sparkles,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  ChatMessage,
  ChatRoomMode,
  ChatSessionState,
  PreferredGender,
  PrivateRoomMember,
  RoomData,
  UserGender,
} from "@/types/chat";
import { uploadRoomMedia } from "@/lib/mediaHandler";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🔥"] as const;

interface ChatWindowProps {
  user: User | null;
  sessionState: ChatSessionState;
  roomMode?: ChatRoomMode;
  privateRoomCode?: string | null;
  privateSessionId?: string | null;
  privateMembers?: PrivateRoomMember[];
  privateTypingAliases?: string[];
  room: RoomData | null;
  partnerUid: string | null;
  myNickname?: string;
  preferredGender?: PreferredGender;
  interests: string[];
  messages: ChatMessage[];
  reactions?: Record<string, Record<string, string>>;
  isStrangerTyping: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onSendMedia: (media: {
    mediaUrl: string;
    mediaPath: string;
    mimeType: string;
    fileName: string;
    kind: "image" | "video";
  }) => Promise<void>;
  onTypingChange: (isTyping: boolean) => void;
  onToggleReaction?: (msgId: string, emoji: string) => Promise<void>;
  onNext: () => void;
  onDisconnect: () => void;
  onCancelSearch: () => void;
  onCancelPrivateRoom?: () => void;
  onLeavePrivateRoom?: () => void;
  onBackToLanding: () => void;
  onReportAndBlock: () => Promise<void>;
  onLinkGoogle: () => Promise<void>;
  linkingGoogle: boolean;
}

function formatMessageTime(ts: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function ChatWindow({
  user,
  sessionState,
  roomMode = "random",
  privateRoomCode = null,
  privateSessionId = null,
  privateMembers = [],
  privateTypingAliases = [],
  room,
  partnerUid,
  myNickname = "You",
  preferredGender = "anyone",
  interests,
  messages,
  reactions = {},
  isStrangerTyping,
  onSendMessage,
  onSendMedia,
  onTypingChange,
  onToggleReaction,
  onNext,
  onDisconnect,
  onCancelSearch,
  onCancelPrivateRoom,
  onLeavePrivateRoom,
  onBackToLanding,
  onReportAndBlock,
  onLinkGoogle,
  linkingGoogle,
}: ChatWindowProps) {
  const [inputText, setInputText] = useState("");
  const [sendingText, setSendingText] = useState(false);
  const [confirmNext, setConfirmNext] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(
    null
  );

  // Safety: blur incoming/shared media by default
  const [blurMediaDefault, setBlurMediaDefault] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [lightboxMsg, setLightboxMsg] = useState<ChatMessage | null>(null);

  // Track elapsed search time for the 3-second interest-fallback status message
  const [searchSeconds, setSearchSeconds] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);

  // Auto-scroll on new messages or typing state
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isStrangerTyping, sessionState]);

  // Reset per-room state when room changes
  useEffect(() => {
    setConfirmNext(false);
    setRevealedIds({});
    setLightboxMsg(null);
    setMediaError(null);
    setUploadProgress(null);
    setActiveReactionMsgId(null);
    setCopiedCode(false);
    setInputText("");
    isTypingRef.current = false;
  }, [room?.roomId, privateRoomCode]);

  // Search elapsed timer
  useEffect(() => {
    if (sessionState !== "searching") {
      setSearchSeconds(0);
      return;
    }
    const start = Date.now();
    const interval = setInterval(() => {
      setSearchSeconds(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(interval);
  }, [sessionState]);

  // Esc key handler: press once for confirmation, twice to skip immediately
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      // Close lightbox first if open
      if (lightboxMsg) {
        e.preventDefault();
        setLightboxMsg(null);
        return;
      }

      if (roomMode !== "random") return;

      if (sessionState === "connected") {
        e.preventDefault();
        if (!confirmNext) {
          setConfirmNext(true);
          if (confirmResetTimerRef.current) {
            clearTimeout(confirmResetTimerRef.current);
          }
          confirmResetTimerRef.current = setTimeout(() => {
            setConfirmNext(false);
          }, 3500);
        } else {
          if (confirmResetTimerRef.current) {
            clearTimeout(confirmResetTimerRef.current);
          }
          setConfirmNext(false);
          onNext();
        }
      } else if (sessionState === "disconnected") {
        e.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmNext, lightboxMsg, onNext, roomMode, sessionState]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (confirmResetTimerRef.current)
        clearTimeout(confirmResetTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyPrivateCode = async () => {
    if (!privateRoomCode) return;
    try {
      await navigator.clipboard.writeText(privateRoomCode);
      setCopiedCode(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedCode(false);
      }, 2000);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputText(val);

    if (sessionState !== "connected") return;

    if (val.trim().length > 0) {
      if (!isTypingRef.current) {
        isTypingRef.current = true;
        onTypingChange(true);
      }
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      typingTimeoutRef.current = setTimeout(() => {
        isTypingRef.current = false;
        onTypingChange(false);
      }, 1800);
    } else if (isTypingRef.current) {
      isTypingRef.current = false;
      onTypingChange(false);
    }
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sessionState !== "connected" || sendingText) return;
    const trimmed = inputText.trim();
    if (!trimmed) return;

    setSendingText(true);
    setInputText("");
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      onTypingChange(false);
    }

    try {
      await onSendMessage(trimmed);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Failed to send message."
      );
    } finally {
      setSendingText(false);
    }
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !room?.roomId || sessionState !== "connected") return;

    setMediaError(null);
    setUploadProgress(1);

    try {
      const uploaded = await uploadRoomMedia(room.roomId, file, (pct) => {
        setUploadProgress(pct);
      });
      await onSendMedia(uploaded);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Failed to upload media."
      );
    } finally {
      setUploadProgress(null);
    }
  };

  const handleNextButtonClick = () => {
    if (sessionState === "disconnected") {
      onNext();
      return;
    }
    if (!confirmNext) {
      setConfirmNext(true);
      if (confirmResetTimerRef.current) {
        clearTimeout(confirmResetTimerRef.current);
      }
      confirmResetTimerRef.current = setTimeout(() => {
        setConfirmNext(false);
      }, 3500);
    } else {
      if (confirmResetTimerRef.current) {
        clearTimeout(confirmResetTimerRef.current);
      }
      setConfirmNext(false);
      onNext();
    }
  };

  const handleReportClick = async () => {
    if (!partnerUid || reporting) return;
    setReporting(true);
    try {
      await onReportAndBlock();
    } finally {
      setReporting(false);
    }
  };

  const toggleReveal = (msgId: string) => {
    setRevealedIds((prev) => ({
      ...prev,
      [msgId]: !(prev[msgId] ?? !blurMediaDefault),
    }));
  };

  const isMediaVisible = (msgId: string, isOwn: boolean) => {
    if (isOwn && !blurMediaDefault) return true;
    if (msgId in revealedIds) return revealedIds[msgId];
    return !blurMediaDefault;
  };

  const sharedInterests = room?.sharedInterests ?? [];
  const strangerInterests =
    partnerUid && room?.participantInterests?.[partnerUid]
      ? room.participantInterests[partnerUid]
      : [];
  const partnerNickname =
    (partnerUid && room?.participantNicknames?.[partnerUid]) || "Partner";
  const partnerGender: UserGender | undefined = partnerUid
    ? room?.participantGenders?.[partnerUid]
    : undefined;

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111827] shadow-2xl">
      {/* Guest Mode Ephemeral Privacy Banner */}
      {user?.isAnonymous && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-500/20 bg-indigo-950/40 px-4 py-2 text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span>
              Guest mode: Your chats will disappear when you leave. Link Google
              to save history.
            </span>
          </div>
          <button
            type="button"
            onClick={onLinkGoogle}
            disabled={linkingGoogle}
            className="shrink-0 rounded-md border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 transition hover:bg-indigo-500/30 disabled:opacity-50"
          >
            {linkingGoogle ? "Linking..." : "Link Google"}
          </button>
        </div>
      )}

      {/* Chat Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 bg-[#0B0F19]/60 px-3.5 py-3 sm:px-4">
        <div className="flex min-w-0 max-w-full flex-1 items-start gap-2.5 sm:items-center sm:gap-3">
          <span
            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full sm:mt-0 ${
              sessionState === "connected"
                ? "animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
                : sessionState === "waiting_private"
                ? "animate-pulse bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]"
                : sessionState === "searching"
                ? "animate-ping bg-indigo-400"
                : "bg-slate-500"
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-slate-100">
                {sessionState === "searching"
                  ? "Finding a match..."
                  : sessionState === "waiting_private"
                  ? "Waiting for members..."
                  : roomMode === "private"
                  ? sessionState === "disconnected"
                    ? "Left private room"
                    : "Private Room"
                  : sessionState === "connected"
                  ? partnerNickname
                  : `${partnerNickname} disconnected`}
              </h2>
              {roomMode === "private" && privateRoomCode && (
                <>
                  <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-indigo-500/35 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-200">
                    <Lock className="h-3 w-3 shrink-0 text-indigo-300" />
                    <span className="font-mono font-bold tracking-wider">
                      {privateRoomCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPrivateCode}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-500/25 px-2 py-0.5 text-[11px] font-semibold text-indigo-100 transition hover:bg-indigo-500/40"
                      title="Copy Room Code"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-300" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy Code</span>
                        </>
                      )}
                    </button>
                  </div>

                  {sessionState !== "disconnected" && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
                      <Users className="h-3 w-3 shrink-0" />
                      <span className="tabular-nums">
                        {privateMembers.length} online in room
                      </span>
                    </span>
                  )}
                </>
              )}
              {partnerGender &&
                sessionState !== "searching" &&
                sessionState !== "waiting_private" && (
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                      partnerGender === "male"
                        ? "border-sky-500/30 bg-sky-500/15 text-sky-300"
                        : "border-pink-500/30 bg-pink-500/15 text-pink-300"
                    }`}
                  >
                    {partnerGender}
                  </span>
                )}
              {sharedInterests.length > 0 && sessionState === "connected" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                  <Sparkles className="h-3 w-3" />
                  {sharedInterests.length} shared
                </span>
              )}
            </div>

            {roomMode === "private" &&
              sessionState === "connected" &&
              privateMembers.length > 0 && (
                <p className="mt-0.5 truncate text-[11px] text-slate-400">
                  In room:{" "}
                  {privateMembers
                    .map((m) =>
                      m.sessionId === privateSessionId
                        ? `${m.alias} (you)`
                        : m.alias
                    )
                    .join(", ")}
                </p>
              )}

            {roomMode === "random" &&
              sessionState === "connected" &&
              strangerInterests.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {strangerInterests.slice(0, 5).map((tag) => {
                  const isShared = sharedInterests.includes(tag);
                  return (
                    <span
                      key={tag}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        isShared
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      #{tag}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {sessionState === "waiting_private" && onCancelPrivateRoom && (
            <button
              type="button"
              onClick={onCancelPrivateRoom}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel Room</span>
            </button>
          )}

          {sessionState === "connected" && (
            <>
              <button
                type="button"
                onClick={() => setBlurMediaDefault((prev) => !prev)}
                title="Toggle default blur on shared photos & videos"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  blurMediaDefault
                    ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20"
                    : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-800"
                }`}
              >
                {blurMediaDefault ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {blurMediaDefault ? "Blur: ON" : "Blur: OFF"}
                </span>
              </button>

              {roomMode === "private" ? (
                <button
                  type="button"
                  onClick={onLeavePrivateRoom || onDisconnect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Leave Room</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleReportClick}
                    disabled={reporting}
                    title={`Report and block ${partnerNickname}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {reporting ? "Reporting..." : "Report / Block"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onDisconnect}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Disconnect</span>
                  </button>
                </>
              )}
            </>
          )}

          {roomMode === "random" && sessionState !== "searching" && (
            <button
              type="button"
              onClick={handleNextButtonClick}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                confirmNext
                  ? "border border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                  : "bg-indigo-600 text-white hover:bg-indigo-500"
              }`}
            >
              <SkipForward className="h-3.5 w-3.5" />
              {confirmNext
                ? "Sure? Press Esc again"
                : sessionState === "disconnected"
                ? "New Match (Esc)"
                : "Next (Esc)"}
            </button>
          )}
        </div>
      </div>

      {/* Main Message Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {sessionState === "waiting_private" ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
              <KeyRound className="h-8 w-8" />
            </div>
            <h3 className="text-base font-semibold text-slate-100">
              Waiting for friends to join...
            </h3>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">
              Share this 6-character room code with anyone. You will enter the
              chat as soon as another participant joins{" "}
              <span className="font-medium text-emerald-300">{myNickname}</span>
              .
            </p>

            {privateRoomCode && (
              <div className="mt-5 flex flex-col items-center gap-3 rounded-2xl border border-indigo-500/30 bg-[#0B0F19]/90 px-6 py-4 shadow-lg">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Private Room Code
                </span>
                <span className="font-mono text-3xl font-bold tracking-[0.25em] text-white">
                  {privateRoomCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyPrivateCode}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onCancelPrivateRoom || onBackToLanding}
              className="mt-6 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-700"
            >
              Cancel Room
            </button>
          </div>
        ) : sessionState === "searching" ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <h3 className="text-base font-semibold text-slate-100">
              {interests.length > 0 && searchSeconds < 3
                ? "Matching your interests & preferences..."
                : "Connecting you to a compatible match..."}
            </h3>
            <p className="mt-1.5 max-w-sm text-xs text-slate-400">
              {interests.length > 0 && searchSeconds < 3
                ? `Prioritizing compatible users who share: ${interests
                    .map((t) => `#${t}`)
                    .join(", ")}`
                : `Scanning active queue (${
                    preferredGender === "anyone"
                      ? "Anyone"
                      : preferredGender === "boys"
                      ? "Boys"
                      : "Girls"
                  }) as ${myNickname}.`}
            </p>
            {interests.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {interests.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 text-xs text-indigo-300"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onCancelSearch}
              className="mt-6 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-700"
            >
              Cancel Search
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Connection System Notice */}
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-800 bg-[#0B0F19]/80 px-3.5 py-1 text-[11px] text-slate-400">
                <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>
                  {roomMode === "private" && privateRoomCode
                    ? `Private Room ${privateRoomCode} · ${privateMembers.length} online in room · Chatting as ${myNickname}`
                    : sharedInterests.length > 0
                    ? `You (${myNickname}) are chatting with ${partnerNickname}! Shared interests: ${sharedInterests
                        .map((t) => `#${t}`)
                        .join(", ")}`
                    : `You (${myNickname}) are chatting with ${partnerNickname}. Say hi!`}
                </span>
              </div>
            </div>

            {/* Messages */}
            {messages.map((msg) => {
              const isOwn =
                roomMode === "private" && privateSessionId && msg.senderSessionId
                  ? msg.senderSessionId === privateSessionId
                  : msg.senderUid === user?.uid;
              const myActorId =
                roomMode === "private" && privateSessionId
                  ? privateSessionId
                  : user?.uid;
              const senderLabel = isOwn
                ? `You (${myNickname})`
                : msg.senderAlias || partnerNickname;
              const visible = isMediaVisible(msg.id, isOwn);
              const msgReactions = reactions[msg.id] || {};
              const reactionGroups = Object.entries(msgReactions).reduce<
                Record<string, { count: number; reactedByMe: boolean }>
              >((acc, [reactorId, emoji]) => {
                if (!emoji) return acc;
                if (!acc[emoji]) {
                  acc[emoji] = { count: 0, reactedByMe: false };
                }
                acc[emoji].count += 1;
                if (myActorId && reactorId === myActorId) {
                  acc[emoji].reactedByMe = true;
                }
                return acc;
              }, {});
              const reactionEntries = Object.entries(reactionGroups);

              return (
                <div
                  key={msg.id}
                  className={`group/msg flex flex-col ${
                    isOwn ? "items-end" : "items-start"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500">
                    <span
                      className={
                        isOwn
                          ? "font-medium text-indigo-400"
                          : "font-medium text-emerald-400"
                      }
                    >
                      {senderLabel}
                    </span>
                    <span>{formatMessageTime(msg.createdAt)}</span>
                  </div>

                  <div
                    className={`flex items-end gap-1.5 ${
                      isOwn ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    {msg.type === "text" && (
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm sm:max-w-md ${
                          isOwn
                            ? "rounded-tr-sm bg-indigo-600 text-white"
                            : "rounded-tl-sm border border-slate-800 bg-[#0B0F19] text-slate-100"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      </div>
                    )}

                    {msg.type === "image" && msg.mediaUrl && (
                      <div className="group relative max-w-[280px] overflow-hidden rounded-2xl border border-slate-800 bg-[#0B0F19]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={msg.mediaUrl}
                          alt={msg.fileName || "Shared image"}
                          onClick={() => {
                            if (visible) {
                              setLightboxMsg(msg);
                            } else {
                              toggleReveal(msg.id);
                            }
                          }}
                          className={`max-h-72 w-full cursor-pointer object-cover transition duration-300 ${
                            visible ? "blur-0" : "scale-105 blur-xl"
                          }`}
                        />

                        {!visible ? (
                          <button
                            type="button"
                            onClick={() => toggleReveal(msg.id)}
                            className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/50 p-3 text-center text-xs font-medium text-slate-100 transition hover:bg-black/40"
                          >
                            <EyeOff className="h-5 w-5 text-indigo-300" />
                            <span>Blurred for safety</span>
                            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px]">
                              Click to reveal
                            </span>
                          </button>
                        ) : (
                          <div className="absolute right-2 top-2 flex gap-1.5 opacity-0 transition group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => toggleReveal(msg.id)}
                              className="rounded-lg bg-black/70 p-1.5 text-slate-200 hover:bg-black"
                              title="Hide / Blur image"
                            >
                              <EyeOff className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setLightboxMsg(msg)}
                              className="rounded-lg bg-black/70 p-1.5 text-slate-200 hover:bg-black"
                              title="Expand image"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {msg.type === "video" && msg.mediaUrl && (
                      <div className="relative max-w-[300px] overflow-hidden rounded-2xl border border-slate-800 bg-[#0B0F19]">
                        <video
                          src={msg.mediaUrl}
                          controls={visible}
                          playsInline
                          preload="metadata"
                          className={`max-h-72 w-full bg-black transition duration-300 ${
                            visible ? "blur-0" : "scale-105 blur-xl"
                          }`}
                        />
                        {!visible && (
                          <button
                            type="button"
                            onClick={() => toggleReveal(msg.id)}
                            className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/55 p-3 text-center text-xs font-medium text-slate-100 transition hover:bg-black/45"
                          >
                            <EyeOff className="h-5 w-5 text-indigo-300" />
                            <span>Video blurred for safety</span>
                            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px]">
                              Click to reveal
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {sessionState === "connected" && onToggleReaction && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveReactionMsgId((prev) =>
                              prev === msg.id ? null : msg.id
                            )
                          }
                          title="React to message"
                          className={`rounded-full p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200 ${
                            activeReactionMsgId === msg.id
                              ? "opacity-100"
                              : "opacity-60 sm:opacity-0 sm:group-hover/msg:opacity-100"
                          }`}
                        >
                          <SmilePlus className="h-3.5 w-3.5" />
                        </button>

                        {activeReactionMsgId === msg.id && (
                          <div
                            className={`absolute bottom-7 z-20 flex items-center gap-1 rounded-full border border-slate-700 bg-[#0B0F19] px-2 py-1 shadow-xl ${
                              isOwn ? "right-0" : "left-0"
                            }`}
                          >
                            {QUICK_REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => {
                                  setActiveReactionMsgId(null);
                                  onToggleReaction(msg.id, emoji).catch(
                                    () => {}
                                  );
                                }}
                                className="rounded-full p-1 text-sm leading-none transition hover:scale-110 hover:bg-slate-800"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {reactionEntries.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {reactionEntries.map(([emoji, info]) => (
                        <button
                          key={emoji}
                          type="button"
                          disabled={
                            sessionState !== "connected" || !onToggleReaction
                          }
                          onClick={() =>
                            onToggleReaction?.(msg.id, emoji).catch(() => {})
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                            info.reactedByMe
                              ? "border-indigo-500/40 bg-indigo-500/20 text-indigo-200"
                              : "border-slate-800 bg-[#0B0F19] text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          <span>{emoji}</span>
                          {info.count > 1 && (
                            <span className="text-[10px] text-slate-400">
                              {info.count}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Typing Indicator */}
            {sessionState === "connected" &&
              (roomMode === "private"
                ? privateTypingAliases.length > 0
                : isStrangerTyping) && (
                <div className="flex items-center gap-2 pt-1 text-xs text-slate-400">
                  <div className="flex items-center gap-1 rounded-full border border-slate-800 bg-[#0B0F19] px-3 py-1.5">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:-0.3s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:-0.15s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400" />
                  </div>
                  <span>
                    {roomMode === "private"
                      ? privateTypingAliases.length === 1
                        ? `${privateTypingAliases[0]} is typing...`
                        : `${privateTypingAliases.join(", ")} are typing...`
                      : `${partnerNickname} is typing...`}
                  </span>
                </div>
              )}

            {/* Disconnected Footer Notice */}
            {sessionState === "disconnected" && (
              <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-slate-800 bg-[#0B0F19]/80 p-5 text-center">
                <p className="text-sm font-medium text-slate-200">
                  {roomMode === "private"
                    ? `You left private room ${privateRoomCode || ""}.`
                    : `Chat with ${partnerNickname} ended. Ephemeral messages were cleared.`}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {roomMode === "random" && (
                    <button
                      type="button"
                      onClick={onNext}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      Find Next Match (Esc)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onBackToLanding}
                    className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-700"
                  >
                    {roomMode === "private" ? "Back to Home" : "Edit Interests"}
                  </button>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Media Error / Upload Progress Bar */}
      {(mediaError || uploadProgress !== null) && (
        <div className="border-t border-slate-800 bg-[#0B0F19]/80 px-4 py-2">
          {uploadProgress !== null && (
            <div className="flex items-center gap-3 text-xs text-indigo-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span className="shrink-0">
                Optimizing &amp; uploading ({uploadProgress}%)
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {mediaError && (
            <div className="flex items-center justify-between gap-2 text-xs text-rose-300">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{mediaError}</span>
              </div>
              <button
                type="button"
                onClick={() => setMediaError(null)}
                className="rounded p-0.5 hover:bg-rose-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Message Composer */}
      <form
        onSubmit={handleSendSubmit}
        className="flex items-center gap-2 border-t border-slate-800 bg-[#0B0F19]/70 px-3 py-3 sm:px-4"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm"
          onChange={handleFileSelected}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sessionState !== "connected" || uploadProgress !== null}
          title="Send Image (max 5MB) or Video (max 15MB)"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#111827] text-slate-300 transition hover:border-indigo-500/50 hover:text-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ImagePlus className="h-4 w-4" />
        </button>

        <input
          type="text"
          value={inputText}
          onChange={handleInputChange}
          disabled={sessionState !== "connected"}
          placeholder={
            sessionState === "connected"
              ? "Type a message..."
              : sessionState === "waiting_private"
              ? "Waiting for partner to join..."
              : sessionState === "searching"
              ? "Waiting for a match..."
              : roomMode === "private"
              ? "Private room ended"
              : "Disconnected — press Esc for next stranger"
          }
          maxLength={2000}
          className="h-10 flex-1 rounded-xl border border-slate-800 bg-[#111827] px-3.5 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        />

        <button
          type="submit"
          disabled={
            sessionState !== "connected" ||
            !inputText.trim() ||
            sendingText
          }
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>

      {/* Lightbox Modal for Expanded Images */}
      {lightboxMsg && lightboxMsg.mediaUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setLightboxMsg(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-slate-700 bg-[#0B0F19] p-2 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxMsg(null)}
              className="absolute right-3 top-3 z-10 rounded-full bg-black/75 p-2 text-slate-200 transition hover:bg-black"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxMsg.mediaUrl}
              alt={lightboxMsg.fileName || "Expanded chat image"}
              className="max-h-[82vh] max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
