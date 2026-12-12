import { integer, sqliteTable, text, uniqueIndex, index } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  googleSub: text("google_sub").notNull().unique(),
  handle: text("handle").notNull().unique(),
  friendCode: text("friend_code").notNull().unique(),
  name: text("name").notNull(),
  bio: text("bio").notNull().default(""),
  avatarColor: text("avatar_color").notNull().default("#f4ebdc"),
  room: text("room_json").notNull(),
  tracks: text("tracks_json").notNull().default("[]"),
  featuredId: text("featured_id"),
  settings: text("settings_json").notNull().default('{"privateRoom":false,"showOnline":false}'),
  version: integer("version").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const friendships = sqliteTable("friendships", {
  id: text("id").primaryKey(),
  pairKey: text("pair_key").notNull().unique(),
  requesterId: text("requester_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: text("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["pending", "accepted"] }).notNull().default("pending"),
  createdAt: text("created_at").notNull(),
}, (t) => [index("friendships_requester_idx").on(t.requesterId), index("friendships_recipient_idx").on(t.recipientId)]);

export const notifications = sqliteTable("notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  actorId: text("actor_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  anonymous: integer("is_anonymous").notNull().default(0),
  trackJson: text("track_json"),
  requestId: text("request_id"),
  read: integer("is_read").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => [index("notifications_user_idx").on(t.userId)]);

export const recommendations = sqliteTable("recommendations", {
  id: text("id").primaryKey(),
  senderId: text("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: text("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  trackJson: text("track_json").notNull(),
  requestKey: text("request_key").notNull(),
  anonymous: integer("is_anonymous").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("recommendations_sender_key_idx").on(t.senderId, t.requestKey)]);

export const blocks = sqliteTable("blocks", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: text("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("blocks_pair_idx").on(t.userId, t.blockedId)]);

export const reports = sqliteTable("reports", {
  id: text("id").primaryKey(),
  reporterId: text("reporter_id").references(() => users.id, { onDelete: "set null" }),
  targetId: text("target_id").references(() => users.id, { onDelete: "set null" }),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
});

export const presence = sqliteTable("presence", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  lastSeen: integer("last_seen").notNull(),
  active: integer("active").notNull().default(0),
});
