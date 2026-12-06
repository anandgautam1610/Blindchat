# BlindChat — Anonymous Random Text Chat

A high-performance anonymous random text chat web app built with **Next.js 14 (App Router)**, **Tailwind CSS**, **Lucide React**, and **Firebase (Auth, Realtime Database, Firestore, and Storage)**.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure Firebase environment variables:
   ```bash
   cp .env.local.example .env.local
   ```
   Fill in your Firebase project credentials in `.env.local`.

3. Enable Firebase services in the Firebase Console:
   - **Authentication**: Enable **Anonymous** and **Google** sign-in providers.
   - **Realtime Database**: Create a Realtime Database instance and deploy `database.rules.json`.
   - **Firestore**: Create a Firestore database and deploy `firestore.rules`.
   - **Storage**: Enable Firebase Storage and deploy `storage.rules`.

4. Run locally:
   ```bash
   npm run dev
   ```

## Security & Privacy Architecture

- **Guest Mode (`isAnonymous === true`)**: Zero chat persistence in Firestore. Messages live exclusively in Realtime Database (`active_rooms/{roomId}/messages`) and are deleted immediately on "Next", "Disconnect", or unexpected tab close (`onDisconnect()`).
- **Google Authenticated Users (`isAnonymous === false`)**: Can upgrade an active guest session seamlessly via `linkWithPopup` and view/delete saved text transcripts under `users/{uid}/saved_chats/{chatId}`.
- **Ephemeral Media**: Images (`JPG/PNG/GIF/WEBP`, max 5MB) are compressed client-side via HTML5 Canvas before upload; short videos (`MP4/WEBM`, max 15MB) are validated client-side. All files in `temp_media/{roomId}/` are deleted when the room ends.
- **Security Rules**: Enforced via `firestore.rules`, `database.rules.json`, and `storage.rules`.
