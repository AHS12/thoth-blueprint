/**
 * The Firestore example: a chat app. Written as exported documents (the `__collections__` shape that
 * Firestore export tools produce) and read with the normal Firestore document importer when it is
 * opened, so subcollections, references and types are inferred the same way as for real data.
 */
export const FIRESTORE_CHAT_DOCUMENTS = JSON.stringify({
  __collections__: {
    users: {
      u_ada: {
        displayName: "Ada",
        email: "ada@example.com",
        photoUrl: "https://example.com/ada.png",
        status: "online",
        lastSeenAt: { _seconds: 1733800000, _nanoseconds: 0 },
        settings: { theme: "dark", notifications: true },
        __collections__: {
          devices: {
            d1: { platform: "ios", pushToken: "token-1", addedAt: { _seconds: 1733700000, _nanoseconds: 0 } },
          },
        },
      },
      u_linus: {
        displayName: "Linus",
        email: "linus@example.com",
        status: "away",
        lastSeenAt: { _seconds: 1733790000, _nanoseconds: 0 },
        settings: { theme: "light", notifications: false },
      },
    },
    chats: {
      c_general: {
        title: "General",
        isGroup: true,
        memberIds: ["u_ada", "u_linus"],
        createdBy: { __datatype__: "documentReferenceField", value: "users/u_ada" },
        createdAt: { _seconds: 1733600000, _nanoseconds: 0 },
        lastMessage: { text: "See you tomorrow", sentAt: { _seconds: 1733800000, _nanoseconds: 0 } },
        __collections__: {
          messages: {
            m1: {
              text: "Hi all",
              senderId: "u_ada",
              sender: { __datatype__: "documentReferenceField", value: "users/u_ada" },
              sentAt: { _seconds: 1733700000, _nanoseconds: 0 },
              attachments: [{ url: "https://example.com/a.png", kind: "image" }],
              reactions: { "👍": 2 },
            },
          },
          readStates: {
            u_ada: { lastReadAt: { _seconds: 1733800000, _nanoseconds: 0 }, unread: 0 },
          },
        },
      },
    },
    invites: {
      i1: {
        chat: { __datatype__: "documentReferenceField", value: "chats/c_general" },
        invitedBy: { __datatype__: "documentReferenceField", value: "users/u_ada" },
        email: "grace@example.com",
        expiresAt: { _seconds: 1734400000, _nanoseconds: 0 },
      },
    },
  },
});
