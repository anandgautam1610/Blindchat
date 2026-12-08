"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import {
  ArrowRight,
  CheckCircle2,
  Hash,
  History,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  MessageSquareText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { auth, isFirebaseConfigured } from "@/lib/firebase";
import {
  ensureAnonymousLogin,
  signInOrLinkGoogle,
  signOutUser,
} from "@/lib/auth";
import {
  finalizeSavedChat,
  persistSavedChatMessage,
  SavedChatMetadata,
  subscribeToSavedChats,
} from "@/lib/chatPersistence";
import {
  disconnectAndCleanupRoom,
  generateAnonymousName,
  normalizeInterests,
  reportUser,
  RoomRootNode,
  sendMediaMessage,
  sendTextMessage,
  setTypingStatus,
  startMatchmaking,
  subscribeToRoom,
  toggleMessageReaction,
} from "@/lib/matchmaking";
import {
  createPrivateRoom,
  joinPrivateRoom,
  leavePrivateRoom,
  normalizePrivateRoomCode,
  subscribeToPrivateRoom,
} from "@/lib/privateRooms";
import { subscribeToOnlinePresence } from "@/lib/presence";
import {
  ChatMessage,
  ChatRoomMode,
  ChatSessionState,
  PreferredGender,
  PrivateRoomData,
  PrivateRoomMember,
  RoomData,
  SavedChat,
  UserGender,
} from "@/types/chat";
import { AdSlot } from "@/components/AdSlot";
import { ChatWindow } from "@/components/ChatWindow";
import { SavedChatsDrawer } from "@/components/SavedChatsDrawer";

const SUGGESTED_TAGS = [
  "gaming",
  "music",
  "coding",
  "movies",
  "anime",
  "tech",
  "art",
];

export default function HomePage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [startingChat, setStartingChat] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number | null>(null);

  // Interest tags
  const [interests, setInterests] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");

  // Gender & match preferences + anonymous nickname
  const [gender, setGender] = useState<UserGender | null>(null);
  const [preferredGender, setPreferredGender] =
    useState<PreferredGender>("anyone");
  const [genderError, setGenderError] = useState(false);
  const [nickname, setNickname] = useState("");

  // Matchmaking & room state
  const [sessionState, setSessionState] = useState<ChatSessionState>("idle");
  const [roomMode, setRoomMode] = useState<ChatRoomMode>("random");
  const [privateRoomCode, setPrivateRoomCode] = useState<string | null>(null);
  const [privateSessionId, setPrivateSessionId] = useState<string | null>(null);
  const [privateMembers, setPrivateMembers] = useState<PrivateRoomMember[]>([]);
  const [privateTypingAliases, setPrivateTypingAliases] = useState<string[]>(
    []
  );
  const [joinRoomCode, setJoinRoomCode] = useState("");
  const [creatingPrivateRoom, setCreatingPrivateRoom] = useState(false);
  const [joiningPrivateRoom, setJoiningPrivateRoom] = useState(false);
  const [privateRoomError, setPrivateRoomError] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [partnerUid, setPartnerUid] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reactions, setReactions] = useState<
    Record<string, Record<string, string>>
  >({});
  const [isStrangerTyping, setIsStrangerTyping] = useState(false);

  // Saved chats (Google-authenticated users only)
  const [savedChats, setSavedChats] = useState<SavedChat[]>([]);
  const [savedChatsLoading, setSavedChatsLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Refs for active subscriptions and cleanup
  const cancelQueueRef = useRef<(() => void) | null>(null);
  const unsubRoomRef = useRef<(() => void) | null>(null);
  const blockedUidsRef = useRef<Set<string>>(new Set());
  const savedMessageIdsRef = useRef<Set<string>>(new Set());
  const hasSavedTextRef = useRef(false);
  const activeChatMetaRef = useRef<SavedChatMetadata | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const roomModeRef = useRef<ChatRoomMode>("random");
  const privateSessionIdRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    roomModeRef.current = roomMode;
  }, [roomMode]);

  useEffect(() => {
    privateSessionIdRef.current = privateSessionId;
  }, [privateSessionId]);

  // Assign random anonymous nickname on client mount to avoid hydration mismatch
  useEffect(() => {
    setNickname((prev) => prev || generateAnonymousName());
  }, []);

  // Listen for Firebase Auth state
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Track live online users in RTDB presence with onDisconnect() cleanup
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setOnlineCount(null);
      return;
    }

    const unsub = subscribeToOnlinePresence({
      onCountChange: (count) => {
        setOnlineCount(count);
      },
      onError: (err) => {
        console.warn("Online presence subscription warning:", err);
      },
    });

    return () => unsub();
  }, []);

  // Subscribe to saved chats ONLY for Google-authenticated users
  useEffect(() => {
    if (!isFirebaseConfigured || !user || user.isAnonymous) {
      setSavedChats([]);
      setDrawerOpen(false);
      return;
    }

    setSavedChatsLoading(true);
    const unsub = subscribeToSavedChats(
      user,
      (chats) => {
        setSavedChats(chats);
        setSavedChatsLoading(false);
      },
      (err) => {
        console.warn("Saved chats subscription error:", err);
        setSavedChatsLoading(false);
      }
    );

    return () => unsub();
  }, [user]);

  const cleanupActiveSubscriptions = useCallback(() => {
    if (cancelQueueRef.current) {
      cancelQueueRef.current();
      cancelQueueRef.current = null;
    }
    if (unsubRoomRef.current) {
      unsubRoomRef.current();
      unsubRoomRef.current = null;
    }
  }, []);

  const cleanupCurrentRoomStorage = useCallback(async (roomId: string) => {
    if (roomModeRef.current === "private") {
      await leavePrivateRoom(roomId, privateSessionIdRef.current || "");
    } else {
      await disconnectAndCleanupRoom(roomId);
    }
  }, []);

  const persistTextMessagesForGoogleUser = useCallback(
    (nextMessages: ChatMessage[], currentPrivateSessionId?: string | null) => {
      const currentUser = userRef.current;
      if (
        !currentUser ||
        currentUser.isAnonymous ||
        !activeChatMetaRef.current
      ) {
        return;
      }
      for (const msg of nextMessages) {
        if (
          msg.type === "text" &&
          msg.text &&
          !savedMessageIdsRef.current.has(msg.id)
        ) {
          savedMessageIdsRef.current.add(msg.id);
          hasSavedTextRef.current = true;
          const isOwnMsg =
            currentPrivateSessionId && msg.senderSessionId
              ? msg.senderSessionId === currentPrivateSessionId
              : msg.senderUid === currentUser.uid;
          persistSavedChatMessage(currentUser, activeChatMetaRef.current, {
            id: msg.id,
            sender: isOwnMsg ? "you" : "stranger",
            text: msg.text,
            timestamp: msg.createdAt,
          }).catch((err) =>
            console.warn("Failed to persist chat message:", err)
          );
        }
      }
    },
    []
  );

  // Cleanup on page unmount
  useEffect(() => {
    return () => {
      cleanupActiveSubscriptions();
    };
  }, [cleanupActiveSubscriptions]);

  const beginSearch = useCallback(
    (
      activeUid: string,
      activeInterests: string[],
      activeGender: UserGender,
      activePreferredGender: PreferredGender,
      activeNickname: string
    ) => {
      cleanupActiveSubscriptions();
      setRoomMode("random");
      roomModeRef.current = "random";
      setPrivateRoomCode(null);
      setPrivateSessionId(null);
      privateSessionIdRef.current = null;
      setPrivateMembers([]);
      setPrivateTypingAliases([]);
      setRoom(null);
      setPartnerUid(null);
      setMessages([]);
      setReactions({});
      setIsStrangerTyping(false);
      activeRoomIdRef.current = null;
      activeChatMetaRef.current = null;
      savedMessageIdsRef.current = new Set();
      hasSavedTextRef.current = false;
      setSessionState("searching");

      const cancel = startMatchmaking(
        activeUid,
        {
          interests: activeInterests,
          gender: activeGender,
          preferredGender: activePreferredGender,
          nickname: activeNickname,
        },
        blockedUidsRef.current,
        {
          onMatched: (matchedRoom, matchedPartnerUid) => {
            const roomId = matchedRoom.roomId;
            activeRoomIdRef.current = roomId;
            setRoom(matchedRoom);
            setPartnerUid(matchedPartnerUid);
            setMessages([]);
            setReactions({});
            setIsStrangerTyping(false);
            setSessionState("connected");

            const partnerTags =
              matchedRoom.participantInterests?.[matchedPartnerUid] ?? [];
            const partnerNickname =
              matchedRoom.participantNicknames?.[matchedPartnerUid] ||
              generateAnonymousName(activeNickname);
            const meta: SavedChatMetadata = {
              chatId: roomId,
              roomId,
              strangerNickname: partnerNickname,
              strangerTags: partnerTags,
              sharedInterests: matchedRoom.sharedInterests ?? [],
              startedAt: Date.now(),
            };
            activeChatMetaRef.current = meta;
            savedMessageIdsRef.current = new Set();
            hasSavedTextRef.current = false;

            const unsubRoom = subscribeToRoom(
              roomId,
              activeUid,
              matchedPartnerUid,
              {
                onMessagesChange: (nextMessages) => {
                  setMessages(nextMessages);
                  persistTextMessagesForGoogleUser(nextMessages);
                },
                onReactionsChange: (nextReactions) => {
                  setReactions(nextReactions);
                },
                onStrangerTyping: (typing) => {
                  setIsStrangerTyping(typing);
                },
                onRoomEnded: () => {
                  if (unsubRoomRef.current) {
                    unsubRoomRef.current();
                    unsubRoomRef.current = null;
                  }
                  const currentUser = userRef.current;
                  if (
                    currentUser &&
                    !currentUser.isAnonymous &&
                    activeChatMetaRef.current &&
                    hasSavedTextRef.current
                  ) {
                    finalizeSavedChat(
                      currentUser,
                      activeChatMetaRef.current.chatId,
                      true
                    ).catch(() => {});
                  }
                  activeRoomIdRef.current = null;
                  setIsStrangerTyping(false);
                  setSessionState("disconnected");
                },
              }
            );

            unsubRoomRef.current = unsubRoom;
          },
          onError: (err) => {
            setAuthError(err.message);
            setSessionState("idle");
          },
        }
      );

      cancelQueueRef.current = cancel;
    },
    [cleanupActiveSubscriptions, persistTextMessagesForGoogleUser]
  );

  const beginPrivateRoomSession = useCallback(
    (
      roomCode: string,
      sessionId: string,
      activeAlias: string,
      initialRoom: RoomData,
      initialStatus: PrivateRoomData["status"],
      initialMembers: PrivateRoomMember[]
    ) => {
      cleanupActiveSubscriptions();
      setRoomMode("private");
      roomModeRef.current = "private";
      setPrivateRoomCode(roomCode);
      setPrivateSessionId(sessionId);
      privateSessionIdRef.current = sessionId;
      setPrivateMembers(initialMembers);
      setPrivateTypingAliases([]);
      activeRoomIdRef.current = roomCode;
      setRoom(initialRoom);
      setPartnerUid(null);
      setMessages([]);
      setReactions({});
      setIsStrangerTyping(false);
      savedMessageIdsRef.current = new Set();
      hasSavedTextRef.current = false;

      if (initialStatus === "active") {
        const otherMember = initialMembers.find(
          (m) => m.sessionId !== sessionId
        );
        activeChatMetaRef.current = {
          chatId: `private_${roomCode}`,
          roomId: roomCode,
          strangerNickname:
            otherMember?.alias || `Private Room (${roomCode})`,
          strangerTags: [],
          sharedInterests: [],
          startedAt: Date.now(),
        };
        setSessionState("connected");
      } else {
        activeChatMetaRef.current = null;
        setSessionState("waiting_private");
      }

      const unsub = subscribeToPrivateRoom(roomCode, sessionId, {
        onRoomUpdate: (updatedRoom, status, members, typingAliases) => {
          setRoom(updatedRoom);
          setPrivateMembers(members);
          setPrivateTypingAliases(typingAliases);
          if (status === "active") {
            const otherMember = members.find((m) => m.sessionId !== sessionId);
            if (!activeChatMetaRef.current) {
              activeChatMetaRef.current = {
                chatId: `private_${roomCode}`,
                roomId: roomCode,
                strangerNickname:
                  otherMember?.alias ||
                  generateAnonymousName(activeAlias),
                strangerTags: [],
                sharedInterests: [],
                startedAt: Date.now(),
              };
            }
            setSessionState("connected");
          }
        },
        onMessagesChange: (nextMessages) => {
          setMessages(nextMessages);
          persistTextMessagesForGoogleUser(nextMessages, sessionId);
        },
        onReactionsChange: (nextReactions) => {
          setReactions(nextReactions);
        },
        onRoomEnded: () => {
          if (unsubRoomRef.current) {
            unsubRoomRef.current();
            unsubRoomRef.current = null;
          }
          const currentUser = userRef.current;
          if (
            currentUser &&
            !currentUser.isAnonymous &&
            activeChatMetaRef.current &&
            hasSavedTextRef.current
          ) {
            finalizeSavedChat(
              currentUser,
              activeChatMetaRef.current.chatId,
              true
            ).catch(() => {});
          }
          activeRoomIdRef.current = null;
          setPrivateTypingAliases([]);
          setIsStrangerTyping(false);
          setSessionState("disconnected");
        },
      });

      unsubRoomRef.current = unsub;
    },
    [cleanupActiveSubscriptions, persistTextMessagesForGoogleUser]
  );

  const addInterestTag = (raw: string) => {
    const cleaned = raw.trim().toLowerCase().replace(/^#+/, "");
    if (!cleaned || cleaned.length > 24) return;
    setInterests((prev) => {
      if (prev.includes(cleaned) || prev.length >= 10) return prev;
      return [...prev, cleaned];
    });
  };

  const handleTagInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      if (tagInput.trim()) {
        addInterestTag(tagInput);
        setTagInput("");
      }
    } else if (e.key === "Backspace" && !tagInput && interests.length > 0) {
      setInterests((prev) => prev.slice(0, -1));
    }
  };

  const toggleSuggestedTag = (tag: string) => {
    setInterests((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((t) => t !== tag);
      }
      if (prev.length >= 10) return prev;
      return [...prev, tag];
    });
  };

  const handleStartChatting = async () => {
    if (!gender) {
      setGenderError(true);
      return;
    }

    if (!isFirebaseConfigured) {
      setAuthError(
        "Firebase environment variables are not configured yet. Check .env.local.example."
      );
      return;
    }

    setGenderError(false);
    setAuthError(null);
    setStartingChat(true);

    try {
      // Include any pending tag text before starting
      let activeTags = interests;
      if (tagInput.trim()) {
        activeTags = normalizeInterests([...interests, tagInput]);
        setInterests(activeTags);
        setTagInput("");
      }

      const activeAlias = nickname || generateAnonymousName();
      if (!nickname) {
        setNickname(activeAlias);
      }

      const activeUser = await ensureAnonymousLogin();
      beginSearch(
        activeUser.uid,
        activeTags,
        gender,
        preferredGender,
        activeAlias
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : "Unable to sign in anonymously. Check Firebase Auth settings."
      );
      } finally {
      setStartingChat(false);
    }
  };

  const handleCreatePrivateRoom = async () => {
    if (!isFirebaseConfigured) {
      setPrivateRoomError(
        "Firebase environment variables are not configured yet. Check .env.local.example."
      );
      return;
    }

    setPrivateRoomError(null);
    setAuthError(null);
    setCreatingPrivateRoom(true);

    try {
      const activeAlias = nickname || generateAnonymousName();
      if (!nickname) {
        setNickname(activeAlias);
      }

      const activeUser = await ensureAnonymousLogin();
      const { roomCode, sessionId, room: createdRoom } =
        await createPrivateRoom(activeUser.uid, activeAlias, gender);
      beginPrivateRoomSession(
        roomCode,
        sessionId,
        activeAlias,
        createdRoom,
        "waiting",
        [
          {
            sessionId,
            uid: activeUser.uid,
            alias: activeAlias,
            joinedAt: Date.now(),
            ...(gender ? { gender } : {}),
          },
        ]
      );
    } catch (err) {
      setPrivateRoomError(
        err instanceof Error
          ? err.message
          : "Unable to create private room. Please try again."
      );
    } finally {
      setCreatingPrivateRoom(false);
    }
  };

  const handleJoinPrivateRoom = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isFirebaseConfigured) {
      setPrivateRoomError(
        "Firebase environment variables are not configured yet. Check .env.local.example."
      );
      return;
    }

    const normalizedCode = normalizePrivateRoomCode(joinRoomCode);
    if (normalizedCode.length !== 6) {
      setPrivateRoomError("Please enter a valid 6-character room code.");
      return;
    }

    setPrivateRoomError(null);
    setAuthError(null);
    setJoiningPrivateRoom(true);

    try {
      const activeAlias = nickname || generateAnonymousName();
      if (!nickname) {
        setNickname(activeAlias);
      }

      const activeUser = await ensureAnonymousLogin();
      const {
        roomCode,
        sessionId,
        room: joinedRoom,
        members,
      } = await joinPrivateRoom(
        normalizedCode,
        activeUser.uid,
        activeAlias,
        gender
      );
      setJoinRoomCode("");
      beginPrivateRoomSession(
        roomCode,
        sessionId,
        activeAlias,
        joinedRoom,
        "active",
        members
      );
    } catch (err) {
      setPrivateRoomError(
        err instanceof Error
          ? err.message
          : "Unable to join private room. Check the code and try again."
      );
    } finally {
      setJoiningPrivateRoom(false);
    }
  };

  const handleGoogleAuth = async () => {
    if (!isFirebaseConfigured) {
      setAuthError(
        "Firebase environment variables are not configured yet. Check .env.local.example."
      );
      return;
    }

    setAuthError(null);
    setAuthNotice(null);
    setLinkingGoogle(true);

    try {
      const result = await signInOrLinkGoogle();
      if (result.upgradedFromAnon) {
        setAuthNotice(
          "Account linked with Google! Your session stayed active and future text chats will be saved."
        );
      } else if (result.switchedToExistingAccount) {
        setAuthNotice(
          "Signed in to your existing Google account. Saved Chats unlocked!"
        );
        // If mid-room and UID switched, clean up old room cleanly
        if (activeRoomIdRef.current) {
          const oldRoomId = activeRoomIdRef.current;
          cleanupActiveSubscriptions();
          await cleanupCurrentRoomStorage(oldRoomId);
          activeRoomIdRef.current = null;
          setPrivateRoomCode(null);
          setSessionState("idle");
        }
      } else {
        setAuthNotice("Signed in with Google. Saved Chats unlocked!");
      }
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string; message?: string };
      if (firebaseErr?.code !== "auth/popup-closed-by-user") {
        setAuthError(
          firebaseErr?.message || "Google sign-in failed. Please try again."
        );
      }
    } finally {
      setLinkingGoogle(false);
    }
  };

  const handleSignOut = async () => {
    if (activeRoomIdRef.current) {
      const roomId = activeRoomIdRef.current;
      cleanupActiveSubscriptions();
      await cleanupCurrentRoomStorage(roomId);
      activeRoomIdRef.current = null;
    } else {
      cleanupActiveSubscriptions();
    }
    await signOutUser();
    setSessionState("idle");
    setRoomMode("random");
    roomModeRef.current = "random";
    setPrivateRoomCode(null);
    setPrivateSessionId(null);
    privateSessionIdRef.current = null;
    setPrivateMembers([]);
    setPrivateTypingAliases([]);
    setRoom(null);
    setPartnerUid(null);
    setMessages([]);
    setReactions({});
    setAuthNotice("Signed out.");
  };

  const activeRootNode: RoomRootNode =
    roomMode === "private" ? "privateRooms" : "active_rooms";

  const handleSendMessage = async (text: string) => {
    if (!room?.roomId || !user) return;
    await sendTextMessage(
      room.roomId,
      user.uid,
      text,
      activeRootNode,
      roomMode === "private"
        ? {
            senderSessionId: privateSessionId || undefined,
            senderAlias: nickname || "Guest",
          }
        : undefined
    );
  };

  const handleSendMedia = async (media: {
    mediaUrl: string;
    mediaPath: string;
    mimeType: string;
    fileName: string;
    kind: "image" | "video";
  }) => {
    if (!room?.roomId || !user) return;
    await sendMediaMessage(
      room.roomId,
      user.uid,
      media,
      activeRootNode,
      roomMode === "private"
        ? {
            senderSessionId: privateSessionId || undefined,
            senderAlias: nickname || "Guest",
          }
        : undefined
    );
  };

  const handleTypingChange = (isTyping: boolean) => {
    if (!room?.roomId || !user) return;
    const actorId =
      roomMode === "private" && privateSessionId ? privateSessionId : user.uid;
    setTypingStatus(room.roomId, actorId, isTyping, activeRootNode);
  };

  const handleToggleReaction = async (msgId: string, emoji: string) => {
    if (!room?.roomId || !user) return;
    const actorId =
      roomMode === "private" && privateSessionId ? privateSessionId : user.uid;
    const currentEmoji = reactions[msgId]?.[actorId];
    await toggleMessageReaction(
      room.roomId,
      msgId,
      actorId,
      emoji,
      currentEmoji,
      activeRootNode
    );
  };

  const handleDisconnect = async () => {
    const currentRoomId = activeRoomIdRef.current;
    cleanupActiveSubscriptions();

    if (
      user &&
      !user.isAnonymous &&
      activeChatMetaRef.current &&
      hasSavedTextRef.current
    ) {
      await finalizeSavedChat(
        user,
        activeChatMetaRef.current.chatId,
        true
      ).catch(() => {});
    }

    if (currentRoomId) {
      activeRoomIdRef.current = null;
      await disconnectAndCleanupRoom(currentRoomId);
    }

    setIsStrangerTyping(false);
    setSessionState("disconnected");
  };

  const handleNext = async () => {
    const currentRoomId = activeRoomIdRef.current;
    cleanupActiveSubscriptions();

    if (
      user &&
      !user.isAnonymous &&
      activeChatMetaRef.current &&
      hasSavedTextRef.current
    ) {
      await finalizeSavedChat(
        user,
        activeChatMetaRef.current.chatId,
        true
      ).catch(() => {});
    }

    if (currentRoomId) {
      activeRoomIdRef.current = null;
      await disconnectAndCleanupRoom(currentRoomId);
    }

    if (!gender) {
      setSessionState("idle");
      return;
    }

    const activeUser = user ?? (await ensureAnonymousLogin());
    const activeAlias = nickname || generateAnonymousName();
    beginSearch(
      activeUser.uid,
      interests,
      gender,
      preferredGender,
      activeAlias
    );
  };

  const handleCancelSearch = () => {
    cleanupActiveSubscriptions();
    setSessionState("idle");
  };

  const handleCancelPrivateRoom = async () => {
    const currentRoomCode = activeRoomIdRef.current;
    const currentSessionId = privateSessionIdRef.current || "";
    cleanupActiveSubscriptions();
    if (currentRoomCode) {
      activeRoomIdRef.current = null;
      await leavePrivateRoom(currentRoomCode, currentSessionId);
    }
    setRoom(null);
    setPartnerUid(null);
    setMessages([]);
    setReactions({});
    setPrivateRoomCode(null);
    setPrivateSessionId(null);
    privateSessionIdRef.current = null;
    setPrivateMembers([]);
    setPrivateTypingAliases([]);
    setRoomMode("random");
    roomModeRef.current = "random";
    setSessionState("idle");
  };

  const handleLeavePrivateRoom = async () => {
    const currentRoomCode = activeRoomIdRef.current;
    const currentSessionId = privateSessionIdRef.current || "";
    cleanupActiveSubscriptions();

    if (
      user &&
      !user.isAnonymous &&
      activeChatMetaRef.current &&
      hasSavedTextRef.current
    ) {
      await finalizeSavedChat(
        user,
        activeChatMetaRef.current.chatId,
        true
      ).catch(() => {});
    }

    if (currentRoomCode) {
      activeRoomIdRef.current = null;
      await leavePrivateRoom(currentRoomCode, currentSessionId);
    }

    setPrivateTypingAliases([]);
    setIsStrangerTyping(false);
    setSessionState("disconnected");
  };

  const handleBackToLanding = async () => {
    const currentRoomId = activeRoomIdRef.current;
    cleanupActiveSubscriptions();
    if (currentRoomId) {
      activeRoomIdRef.current = null;
      await cleanupCurrentRoomStorage(currentRoomId);
    }
    setRoom(null);
    setPartnerUid(null);
    setMessages([]);
    setReactions({});
    setPrivateRoomCode(null);
    setPrivateSessionId(null);
    privateSessionIdRef.current = null;
    setPrivateMembers([]);
    setPrivateTypingAliases([]);
    setRoomMode("random");
    roomModeRef.current = "random";
    setSessionState("idle");
  };

  const handleReportAndBlock = async () => {
    if (!user || !partnerUid || !room?.roomId) return;
    try {
      await reportUser(user.uid, partnerUid, room.roomId);
      blockedUidsRef.current.add(partnerUid);
      setAuthNotice("User reported & blocked. Finding a new stranger...");
    } catch (err) {
      console.warn("Report submission warning:", err);
    }
    await handleNext();
  };

  const isGoogleUser = Boolean(user && !user.isAnonymous);

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0F19] text-slate-100">
      {/* Subtle Ambient Background Gradient */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-96 w-96 rounded-full bg-indigo-600/10 blur-3xl" />
        <div className="absolute bottom-0 right-1/4 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B0F19]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={handleBackToLanding}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white shadow-lg shadow-indigo-500/20">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">
                  BlindChat
                </span>
                <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300 sm:inline-block">
                  Text Mode
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Anonymous random chat • No video
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2.5">
            {isGoogleUser ? (
              <>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Saved Chats</span>
                  <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-200">
                    {savedChats.length}
                  </span>
                </button>

                <div className="hidden items-center gap-2 rounded-xl border border-slate-800 bg-[#111827] px-3 py-1.5 sm:flex">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span className="max-w-[140px] truncate text-xs text-slate-300">
                    {user?.displayName || user?.email || "Google User"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleSignOut}
                  title="Sign out"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#111827] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={linkingGoogle || !authReady}
                className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
              >
                <UserPlus className="h-3.5 w-3.5 text-indigo-300" />
                <span>
                  {linkingGoogle
                    ? "Connecting..."
                    : "Save Account (Google)"}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Ad Banner */}
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 pt-3 lg:hidden">
        <AdSlot id="ad-slot-mobile" variant="mobile" />
      </div>

      {/* Main 3-Column Layout */}
      <main className="relative z-10 mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-5 px-4 py-4 sm:px-6 lg:grid-cols-[176px_minmax(0,1fr)_176px] lg:py-6">
        {/* Desktop Left Ad Sidebar */}
        <div className="hidden lg:block">
          <AdSlot
            id="ad-slot-left"
            variant="sidebar"
            className="sticky top-20 h-[600px]"
          />
        </div>

        {/* Center Workspace */}
        <section className="flex min-w-0 flex-col">
          {/* Configuration Warning if .env.local not set */}
          {!isFirebaseConfigured && (
            <div className="mb-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
              <p className="font-semibold">Firebase setup required</p>
              <p className="mt-1 text-amber-200/80">
                Copy <code className="rounded bg-black/40 px-1.5 py-0.5">.env.local.example</code>{" "}
                to <code className="rounded bg-black/40 px-1.5 py-0.5">.env.local</code>{" "}
                and populate your Firebase Auth, Realtime Database, Firestore,
                and Storage credentials to enable live matchmaking.
              </p>
            </div>
          )}

          {/* Status / Error Toasts */}
          {authError && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="rounded p-0.5 hover:bg-rose-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {authNotice && (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{authNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setAuthNotice(null)}
                className="rounded p-0.5 hover:bg-emerald-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {sessionState === "idle" ? (
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center py-4">
              <div className="rounded-3xl border border-slate-800/90 bg-[#111827] p-6 shadow-2xl sm:p-8">
                {/* Badges Row */}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
                    <Zap className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Zero-friction anonymous text chat</span>
                  </div>

                  <div
                    aria-live="polite"
                    title="Live users currently connected"
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                      onlineCount !== null
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                        : "border-slate-700/80 bg-slate-800/60 text-slate-400"
                    }`}
                  >
                    <span className="relative flex h-2 w-2">
                      {onlineCount !== null && (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      )}
                      <span
                        className={`relative inline-flex h-2 w-2 rounded-full ${
                          onlineCount !== null
                            ? "bg-emerald-400"
                            : "bg-slate-500"
                        }`}
                      />
                    </span>
                    <Users className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {onlineCount !== null
                        ? `${onlineCount.toLocaleString()} online now`
                        : isFirebaseConfigured
                        ? "Checking online..."
                        : "Offline"}
                    </span>
                  </div>
                </div>

                <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Talk to strangers who share your{" "}
                  <span className="bg-gradient-to-r from-indigo-400 to-emerald-400 bg-clip-text text-transparent">
                    interests
                  </span>
                  .
                </h1>

                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                  Jump straight into 1-on-1 text conversations on BlindChat with
                  zero sign-up wall. Guest chats leave zero trace once you
                  disconnect, or link your Google account anytime to keep your
                  text history.
                </p>

                {/* Interest Tags Input */}
                <div className="mt-7">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="interest-input"
                      className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300"
                    >
                      <Hash className="h-3.5 w-3.5 text-indigo-400" />
                      Interest Tags (Optional)
                    </label>
                    <span className="text-[11px] text-slate-500">
                      {interests.length}/10 tags
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-[#0B0F19] p-2.5 focus-within:border-indigo-500">
                    {interests.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-3 py-1 text-xs font-medium text-indigo-200"
                      >
                        #{tag}
                        <button
                          type="button"
                          onClick={() =>
                            setInterests((prev) =>
                              prev.filter((t) => t !== tag)
                            )
                          }
                          className="rounded-full p-0.5 text-indigo-300 transition hover:bg-indigo-500/30 hover:text-white"
                          aria-label={`Remove ${tag}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}

                    <input
                      id="interest-input"
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={handleTagInputKeyDown}
                      placeholder={
                        interests.length === 0
                          ? "Type an interest (e.g. gaming, music, coding) and press Enter..."
                          : "Add another..."
                      }
                      className="min-w-[180px] flex-1 bg-transparent px-2 py-1 text-sm text-slate-100 placeholder-slate-500 outline-none"
                    />

                    {tagInput.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          addInterestTag(tagInput);
                          setTagInput("");
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add
                      </button>
                    )}
                  </div>

                  {/* Quick Suggested Chips */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] text-slate-500">
                      Popular:
                    </span>
                    {SUGGESTED_TAGS.map((tag) => {
                      const active = interests.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleSuggestedTag(tag)}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                            active
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-slate-800 bg-[#0B0F19]/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Anonymous Alias + Shuffle */}
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0B0F19]/80 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-medium text-slate-400">
                      Your alias:
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                      <Sparkles className="h-3 w-3" />
                      {nickname || "Generating..."}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setNickname((prev) => generateAnonymousName(prev))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-indigo-500/40 hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-indigo-400" />
                    Shuffle Name
                  </button>
                </div>

                {/* Gender & Preference Pill Selectors */}
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* I am: Male | Female */}
                  <div
                    className={`rounded-2xl border bg-[#0B0F19]/70 p-3.5 transition ${
                      genderError && !gender
                        ? "border-rose-500/70 ring-1 ring-rose-500/40"
                        : "border-slate-800"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                        I am:
                      </span>
                      <span
                        className={`text-[10px] font-medium uppercase tracking-wider ${
                          genderError && !gender
                            ? "text-rose-400"
                            : "text-slate-500"
                        }`}
                      >
                        {gender ? "Selected" : "Required"}
                      </span>
                    </div>

                    <div className="mt-2.5 flex gap-2">
                      {(
                        [
                          { value: "male", label: "Male" },
                          { value: "female", label: "Female" },
                        ] as const
                      ).map((option) => {
                        const active = gender === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => {
                              setGender(option.value);
                              setGenderError(false);
                            }}
                            className={`flex-1 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                              active
                                ? "border-indigo-400/60 bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                                : "border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700 hover:text-white"
                            }`}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>

                    {genderError && !gender && (
                      <p className="mt-2 text-[11px] text-rose-400">
                        Please select Male or Female before starting chat.
                      </p>
                    )}
                  </div>

                  {/* Looking to chat with: Boys | Girls | Anyone */}
                  <div className="rounded-2xl border border-slate-800 bg-[#0B0F19]/70 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                        <Users className="h-3.5 w-3.5 text-emerald-400" />
                        Looking to chat with:
                      </span>
                    </div>

                    <div className="mt-2.5 flex gap-1.5">
                      {(
                        [
                          { value: "boys", label: "Boys" },
                          { value: "girls", label: "Girls" },
                          { value: "anyone", label: "Anyone" },
                        ] as const
                      ).map((option) => {
                        const active = preferredGender === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setPreferredGender(option.value)}
                            className={`flex-1 rounded-full border px-3 py-2 text-xs font-semibold transition ${
                              active
                                ? "border-emerald-400/60 bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                                : "border-slate-800 bg-[#111827] text-slate-300 hover:border-slate-700 hover:text-white"
                            }`}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Primary CTA */}
                <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={handleStartChatting}
                    disabled={startingChat || !authReady}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-indigo-500 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>
                      {startingChat ? "Connecting..." : "Start Chatting"}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Private Room Divider */}
                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-800" />
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                    OR PRIVATE ROOM
                  </span>
                  <div className="h-px flex-1 bg-slate-800" />
                </div>

                {/* Compact Private Room Card */}
                <div className="rounded-2xl border border-slate-800 bg-[#0B0F19]/80 p-4 sm:p-5">
                  <div className="flex flex-col gap-3">
                    <button
                      type="button"
                      onClick={handleCreatePrivateRoom}
                      disabled={
                        creatingPrivateRoom || joiningPrivateRoom || !authReady
                      }
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-6 text-base font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:self-start"
                    >
                      <KeyRound className="h-4 w-4 text-emerald-300" />
                      <span>
                        {creatingPrivateRoom
                          ? "Creating Room..."
                          : "Create Private Room"}
                      </span>
                    </button>

                    <form
                      onSubmit={handleJoinPrivateRoom}
                      className="flex w-full flex-col gap-3 sm:flex-row sm:items-center"
                    >
                      <input
                        type="text"
                        value={joinRoomCode}
                        onChange={(e) => {
                          setJoinRoomCode(
                            normalizePrivateRoomCode(e.target.value).slice(0, 6)
                          );
                          if (privateRoomError) setPrivateRoomError(null);
                        }}
                        placeholder="Enter 6-digit code"
                        maxLength={6}
                        aria-label="Enter 6-digit code"
                        className="h-12 w-full rounded-xl border border-slate-800 bg-[#111827] px-4 text-center font-mono text-base font-semibold uppercase tracking-widest text-slate-100 placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder-slate-500 outline-none transition focus:border-indigo-500 sm:flex-1 sm:text-lg"
                      />
                      <button
                        type="submit"
                        disabled={
                          joiningPrivateRoom ||
                          creatingPrivateRoom ||
                          !authReady ||
                          !joinRoomCode.trim()
                        }
                        className="inline-flex min-h-[48px] w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/20 px-6 text-base font-semibold text-indigo-200 transition hover:bg-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                      >
                        <LogIn className="h-4 w-4" />
                        <span>
                          {joiningPrivateRoom ? "Joining..." : "Join Room"}
                        </span>
                      </button>
                    </form>

                    {privateRoomError && (
                      <p className="text-xs text-rose-400">
                        {privateRoomError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Privacy & Feature Highlights */}
                <div className="mt-7 grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-6 sm:grid-cols-3">
                  <div className="flex items-start gap-2.5 rounded-xl bg-[#0B0F19]/60 p-3">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <p className="text-xs font-semibold text-slate-200">
                        Zero-Trace Guests
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Anonymous chats wipe instantly on disconnect or tab
                        close.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl bg-[#0B0F19]/60 p-3">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                    <div>
                      <p className="text-xs font-semibold text-slate-200">
                        Smart Matching
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Matches shared tags first, then widens after 3 seconds.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl bg-[#0B0F19]/60 p-3">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <p className="text-xs font-semibold text-slate-200">
                        Safe Media Blur
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Images &amp; clips blur by default and auto-delete after
                        chat.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <ChatWindow
              user={user}
              sessionState={sessionState}
              roomMode={roomMode}
              privateRoomCode={privateRoomCode}
              privateSessionId={privateSessionId}
              privateMembers={privateMembers}
              privateTypingAliases={privateTypingAliases}
              room={room}
              partnerUid={partnerUid}
              myNickname={nickname}
              preferredGender={preferredGender}
              interests={interests}
              messages={messages}
              reactions={reactions}
              isStrangerTyping={isStrangerTyping}
              onSendMessage={handleSendMessage}
              onSendMedia={handleSendMedia}
              onTypingChange={handleTypingChange}
              onToggleReaction={handleToggleReaction}
              onNext={handleNext}
              onDisconnect={handleDisconnect}
              onCancelSearch={handleCancelSearch}
              onCancelPrivateRoom={handleCancelPrivateRoom}
              onLeavePrivateRoom={handleLeavePrivateRoom}
              onBackToLanding={handleBackToLanding}
              onReportAndBlock={handleReportAndBlock}
              onLinkGoogle={handleGoogleAuth}
              linkingGoogle={linkingGoogle}
            />
          )}
        </section>

        {/* Desktop Right Ad Sidebar */}
        <div className="hidden lg:block">
          <AdSlot
            id="ad-slot-right"
            variant="sidebar"
            className="sticky top-20 h-[600px]"
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-800/70 bg-[#0B0F19]/80">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-300">BlindChat</span>
            <span aria-hidden="true">·</span>
            <span>Anonymous random chat • No video</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Zero-trace guest sessions · Ephemeral media auto-cleans on disconnect
          </p>
        </div>
      </footer>

      {/* Google-User-Only Saved Chats Drawer */}
      <SavedChatsDrawer
        user={user}
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        savedChats={savedChats}
        loading={savedChatsLoading}
      />
    </div>
  );
}
