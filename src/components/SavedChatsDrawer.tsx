"use client";

import React, { useState } from "react";
import { User } from "firebase/auth";
import {
  ArrowLeft,
  History,
  MessageSquare,
  Trash2,
  X,
  Tag,
  ShieldCheck,
} from "lucide-react";
import { SavedChat } from "@/types/chat";
import { deleteSavedChat } from "@/lib/chatPersistence";

interface SavedChatsDrawerProps {
  user: User | null;
  isOpen: boolean;
  onClose: () => void;
  savedChats: SavedChat[];
  loading?: boolean;
}

function formatDateTime(ts: number): string {
  if (!ts) return "Unknown date";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function formatTime(ts: number): string {
  if (!ts) return "";
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function SavedChatsDrawer({
  user,
  isOpen,
  onClose,
  savedChats,
  loading = false,
}: SavedChatsDrawerProps) {
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Strictly hidden for anonymous or signed-out users
  if (!user || user.isAnonymous || !isOpen) {
    return null;
  }

  const selectedChat =
    savedChats.find((chat) => chat.id === selectedChatId) ?? null;

  const handleDelete = async (
    e: React.MouseEvent,
    chatId: string
  ) => {
    e.stopPropagation();
    setDeletingId(chatId);
    try {
      await deleteSavedChat(user, chatId);
      if (selectedChatId === chatId) {
        setSelectedChatId(null);
      }
    } catch (err) {
      console.error("Failed to delete saved chat:", err);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-slate-800 bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        aria-label="Saved Chats"
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            {selectedChat ? (
              <button
                type="button"
                onClick={() => setSelectedChatId(null)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                aria-label="Back to saved chats list"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <History className="h-4 w-4" />
              </div>
            )}
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {selectedChat ? selectedChat.strangerNickname : "Saved Chats"}
              </h2>
              <p className="text-xs text-slate-400">
                {selectedChat
                  ? formatDateTime(selectedChat.startedAt)
                  : `${savedChats.length} saved text conversation${
                      savedChats.length === 1 ? "" : "s"
                    }`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close saved chats"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Body */}
        {selectedChat ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            {selectedChat.strangerTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 bg-[#0B0F19]/50 px-5 py-2.5">
                <Tag className="h-3.5 w-3.5 text-indigo-400" />
                {selectedChat.strangerTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-300"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {selectedChat.messages.length === 0 ? (
                <p className="text-center text-xs text-slate-500">
                  No text messages recorded in this chat.
                </p>
              ) : (
                selectedChat.messages.map((msg) => {
                  const isYou = msg.sender === "you";
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isYou ? "items-end" : "items-start"
                      }`}
                    >
                      <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500">
                        <span
                          className={
                            isYou
                              ? "font-medium text-indigo-400"
                              : "font-medium text-emerald-400"
                          }
                        >
                          {isYou ? "You" : selectedChat.strangerNickname}
                        </span>
                        <span>{formatTime(msg.timestamp)}</span>
                      </div>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                          isYou
                            ? "rounded-tr-sm bg-indigo-600 text-white"
                            : "rounded-tl-sm border border-slate-800 bg-[#0B0F19] text-slate-200"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {msg.text}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 px-5 py-3">
              <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Private to your Google account
              </span>
              <button
                type="button"
                onClick={(e) => handleDelete(e, selectedChat.id)}
                disabled={deletingId === selectedChat.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deletingId === selectedChat.id ? "Deleting..." : "Delete Chat"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
                <p className="mt-3 text-xs text-slate-400">
                  Loading saved conversations...
                </p>
              </div>
            ) : savedChats.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-[#0B0F19]/40 px-6 py-14 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800/80 text-slate-400">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-slate-200">
                  No saved chats yet
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Your text conversations are automatically saved here while
                  signed in with Google. Ephemeral photos and videos are never
                  saved.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {savedChats.map((chat) => {
                  const lastMsg = chat.messages[chat.messages.length - 1];
                  return (
                    <div
                      key={chat.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedChatId(chat.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedChatId(chat.id);
                        }
                      }}
                      className="group flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0B0F19]/70 p-3.5 transition hover:border-indigo-500/40 hover:bg-[#0B0F19]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-100">
                            {chat.strangerNickname}
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-500">
                            {formatDateTime(chat.startedAt)}
                          </span>
                        </div>

                        {chat.sharedInterests.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {chat.sharedInterests.map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="mt-1.5 truncate text-xs text-slate-400">
                          {lastMsg
                            ? `${lastMsg.sender === "you" ? "You: " : ""}${
                                lastMsg.text
                              }`
                            : "No text messages"}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => handleDelete(e, chat.id)}
                        disabled={deletingId === chat.id}
                        className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-50"
                        aria-label={`Delete chat with ${chat.strangerNickname}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
