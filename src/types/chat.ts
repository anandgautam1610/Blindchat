export type LoginType = "anonymous" | "google";
export type DeviceType = "mobile" | "desktop";

export type UserGender = "male" | "female";
export type PreferredGender = "boys" | "girls" | "anyone";

export interface QueueEntry {
  uid: string;
  nickname: string;
  gender: UserGender;
  preferredGender: PreferredGender;
  interests: string[];
  joinedAt: number | object;
  status: "waiting" | "matching" | "matched";
  matchedWith?: string;
  roomId?: string;
  blockedUids?: Record<string, boolean>;
}

export interface RoomData {
  roomId: string;
  createdAt: number | object;
  participants: Record<string, boolean>;
  participantNicknames?: Record<string, string>;
  participantGenders?: Record<string, UserGender>;
  participantInterests?: Record<string, string[]>;
  sharedInterests?: string[];
  typing?: Record<string, boolean>;
  messages?: Record<string, ChatMessage>;
  reactions?: Record<string, Record<string, string>>;
}

export interface PrivateRoomMember {
  sessionId?: string;
  uid?: string;
  alias: string;
  joinedAt: number;
  gender?: UserGender;
}

export interface PrivateRoomData {
  roomCode: string;
  createdAt: number | object;
  hostUid: string;
  hostSessionId?: string;
  hostAlias: string;
  status: "waiting" | "active" | "closed";
  members?: Record<string, PrivateRoomMember>;
  participants?: Record<string, boolean>;
  participantNicknames?: Record<string, string>;
  participantGenders?: Record<string, UserGender>;
  typing?: Record<string, boolean>;
  messages?: Record<string, ChatMessage>;
  reactions?: Record<string, Record<string, string>>;
}

export type MessageType = "text" | "image" | "video" | "system";

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderSessionId?: string;
  senderAlias?: string;
  type: MessageType;
  text?: string;
  mediaUrl?: string;
  mediaPath?: string;
  mimeType?: string;
  fileName?: string;
  createdAt: number;
}

export interface SavedChatMessage {
  id: string;
  sender: "you" | "stranger";
  text: string;
  timestamp: number;
}

export interface SavedChat {
  id: string;
  roomId: string;
  strangerNickname: string;
  strangerTags: string[];
  sharedInterests: string[];
  startedAt: number;
  endedAt?: number;
  messages: SavedChatMessage[];
}

export type ChatSessionState =
  | "idle"
  | "searching"
  | "waiting_private"
  | "connected"
  | "disconnected";

export type ChatRoomMode = "random" | "private";
