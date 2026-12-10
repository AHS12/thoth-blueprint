/**
 * The PocketBase example: a blog. Built as a `pb_schema.json` export (PocketBase 0.23+ format) and read
 * with the normal PocketBase importer when it is opened.
 */

type Field = Record<string, unknown> & { name: string; type: string };

let fieldCounter = 0;
const fieldId = (type: string) => `${type}${(1000000000 + ++fieldCounter * 7919).toString()}`;

const base = (name: string, type: string, extra: Record<string, unknown> = {}): Field => ({
  hidden: false,
  id: fieldId(type),
  name,
  presentable: false,
  required: false,
  system: false,
  type,
  ...extra,
});

const idField = (): Field =>
  base("id", "text", {
    autogeneratePattern: "[a-z0-9]{15}",
    max: 15,
    min: 15,
    pattern: "^[a-z0-9]+$",
    primaryKey: true,
    required: true,
    system: true,
  });
const text = (name: string, extra: Record<string, unknown> = {}) =>
  base(name, "text", { autogeneratePattern: "", max: 0, min: 0, pattern: "", primaryKey: false, ...extra });
const relation = (name: string, collectionId: string, extra: Record<string, unknown> = {}) =>
  base(name, "relation", { cascadeDelete: false, collectionId, maxSelect: 1, minSelect: 0, ...extra });
const autodate = (name: "created" | "updated") =>
  base(name, "autodate", { onCreate: true, onUpdate: name === "updated" });

export function pocketBaseBlogSchema(): string {
  fieldCounter = 0;
  const collections = [
    {
      id: "_pb_users_auth_",
      name: "users",
      type: "auth",
      system: false,
      listRule: "id = @request.auth.id",
      viewRule: "id = @request.auth.id",
      createRule: "",
      updateRule: "id = @request.auth.id",
      deleteRule: "id = @request.auth.id",
      indexes: ["CREATE UNIQUE INDEX `idx_users_email` ON `users` (`email`) WHERE `email` != ''"],
      fields: [
        idField(),
        base("password", "password", { cost: 0, max: 0, min: 8, pattern: "", required: true, system: true, hidden: true }),
        text("tokenKey", { autogeneratePattern: "[a-zA-Z0-9]{50}", max: 60, min: 30, required: true, system: true, hidden: true }),
        base("email", "email", { exceptDomains: null, onlyDomains: null, required: true, system: true }),
        base("emailVisibility", "bool", { system: true }),
        base("verified", "bool", { system: true }),
        text("name", { max: 255 }),
        base("avatar", "file", { maxSelect: 1, maxSize: 0, mimeTypes: ["image/jpeg", "image/png", "image/webp"], protected: false, thumbs: null }),
        autodate("created"),
        autodate("updated"),
      ],
    },
    {
      id: "pbc_categories01",
      name: "categories",
      type: "base",
      system: false,
      listRule: "",
      viewRule: "",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      indexes: ["CREATE UNIQUE INDEX `idx_categories_slug` ON `categories` (`slug`)"],
      fields: [idField(), text("name", { required: true, presentable: true }), text("slug", { required: true, pattern: "^[a-z0-9-]+$" })],
    },
    {
      id: "pbc_posts000001",
      name: "posts",
      type: "base",
      system: false,
      listRule: "status = 'published' || author = @request.auth.id",
      viewRule: "status = 'published' || author = @request.auth.id",
      createRule: "@request.auth.id != ''",
      updateRule: "author = @request.auth.id",
      deleteRule: "author = @request.auth.id",
      indexes: [
        "CREATE UNIQUE INDEX `idx_posts_slug` ON `posts` (`slug`)",
        "CREATE INDEX `idx_posts_author_status` ON `posts` (`author`, `status`)",
      ],
      fields: [
        idField(),
        text("title", { required: true, presentable: true, min: 3, max: 200 }),
        text("slug", { required: true, pattern: "^[a-z0-9-]+$" }),
        base("body", "editor", { convertURLs: false, maxSize: 0 }),
        base("cover", "file", { maxSelect: 1, maxSize: 0, mimeTypes: ["image/jpeg", "image/png", "image/webp"], protected: false, thumbs: ["640x360"] }),
        base("status", "select", { maxSelect: 1, required: true, values: ["draft", "published", "archived"] }),
        relation("author", "_pb_users_auth_", { cascadeDelete: true, required: true }),
        relation("categories", "pbc_categories01", { maxSelect: 5 }),
        base("published_at", "date", { max: "", min: "" }),
        autodate("created"),
        autodate("updated"),
      ],
    },
    {
      id: "pbc_comments0001",
      name: "comments",
      type: "base",
      system: false,
      listRule: "",
      viewRule: "",
      createRule: "@request.auth.id != ''",
      updateRule: "author = @request.auth.id",
      deleteRule: "author = @request.auth.id || post.author = @request.auth.id",
      indexes: ["CREATE INDEX `idx_comments_post` ON `comments` (`post`)"],
      fields: [
        idField(),
        relation("post", "pbc_posts000001", { cascadeDelete: true, required: true }),
        relation("author", "_pb_users_auth_", { cascadeDelete: true, required: true }),
        relation("parent", "pbc_comments0001"),
        text("message", { required: true, max: 2000 }),
        autodate("created"),
      ],
    },
  ];
  return JSON.stringify(collections);
}
