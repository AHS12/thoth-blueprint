<div align="center">
  <img src="https://raw.githubusercontent.com/AHS12/thoth-blueprint/refs/heads/main/public/ThothBlueprint-icon.svg" alt="ThothBlueprint Logo" width="64" height="64">
  <h1>Thoth Blueprint</h1>
</div>

<p align="center">
  <a href="https://github.com/AHS12/thoth-blueprint/stargazers">
    <img src="https://img.shields.io/github/stars/AHS12/thoth-blueprint?style=flat-square" alt="Stars">
  </a>
  <a href="https://github.com/AHS12/thoth-blueprint/releases">
    <img src="https://img.shields.io/github/v/release/AHS12/thoth-blueprint?style=flat-square" alt="Latest Release">
  </a>
  <a href="https://github.com/AHS12/thoth-blueprint/actions/workflows/build_test.yml">
    <img src="https://github.com/AHS12/thoth-blueprint/actions/workflows/build_test.yml/badge.svg" alt="Build Status">
  </a>
</p>

<p align="center">
  <strong><a href="https://thoth-blueprint.vercel.app">Open ThothBlueprint in your browser →</a></strong><br>
  Free, no account, works offline. Try one of the example diagrams to see it in action.
</p>

<p align="center">
  <a href="https://thoth-blueprint.ahs12.xyz">Website</a> ·
  <a href="https://thoth-blueprint.ahs12.xyz/docs/">Docs</a> ·
  <a href="https://thoth-blueprint.ahs12.xyz/blog/">Blog</a> ·
  <a href="https://thoth-blueprint.ahs12.xyz/changelog/">Changelog</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/AHS12/thoth-blueprint/refs/heads/main/image1.png" alt="Screenshot 1" width="45%">
  <img src="https://raw.githubusercontent.com/AHS12/thoth-blueprint/refs/heads/main/image2.png" alt="Screenshot 2" width="45%">
</p>

**Design databases the way you think.**

Create and evolve **unlimited database schemas** for **MySQL, PostgreSQL, SQLite, SQL Server, MongoDB, Cloud Firestore, Supabase and PocketBase** with a visual drag-and-drop editor. Start from an example, from scratch, or import an existing SQL, DBML, or JSON schema, then shape your database visually, see relationships at a glance, or get help from the built-in **Schema Assistant**.

Export your designs to SQL, DBML, JSON, SVG, or PNG, or generate models and migrations for Laravel, Doctrine, TypeORM, Drizzle, MikroORM, AdonisJS Lucid, Django, GORM, Goravel, Laravel Go, and Laravel Rust.

Design NoSQL databases too: **MongoDB** and **Cloud Firestore** diagrams with embedded documents, references and subcollections, and typed models for Mongoose, Prisma, Laravel MongoDB, Doctrine ODM, MikroORM, Go, the Firebase SDKs, Flutter, Kotlin, Swift and Python.

Use your own Gemini or OpenRouter key, or run AI models locally with Ollama and LM Studio.

**Offline-first. Local by default. Your schema stays yours.**

## Features

- 🎨 **Visual Database Design** - Drag-and-drop editor for tables, columns and relationships
- 🗄️ **8 Databases** - MySQL, PostgreSQL, SQLite, SQL Server, MongoDB, Cloud Firestore, Supabase and PocketBase
- 🟢 **Supabase** - Import a `supabase db dump`, edit RLS policies, export a migration or `Database` type
- 🗂️ **PocketBase** - Import and export `pb_schema.json` with relations and API rules, or a migration
- 🍃 **MongoDB & Firestore** - Nested fields, references, subcollections and document import
- 🚀 **Code Generation** - Models and migrations for Laravel, Prisma, Drizzle, TypeORM, Django, GORM and more
- 🧩 **DBML Workflow** - Import, edit and export DBML, kept in sync with the diagram
- 🔄 **Export** - SQL, DBML, JSON, SVG and PNG
- 🧭 **Examples & Tour** - Ready-made example diagrams and a short guided tour to get started
- 🌐 **6 Languages** - English, Bangla, German, French, Arabic and Persian, with right-to-left layout
- 🚄 **Large Schemas** - GPU-accelerated canvas that stays fast with thousands of tables
- 📇 **Index Manager** - Unique and composite indexes in one place
- 📝 **Notes & Zones** - Annotate the diagram and group tables into lockable zones
- 💾 **Checkpoints** - Snapshots you can preview and restore
- 📋 **Copy/Paste** - Duplicate tables and elements, even across diagrams
- ⌨️ **Command Palette & Shortcuts** - Every command a keystroke away
- 🤖 **AI Assistant** - Your own Gemini or OpenRouter key, or a local model with Ollama or LM Studio
- 🔧 **Offline First** - Works without a connection; install it as an app (PWA)
- ♾️ **Unlimited** - As many diagrams and tables as you need, free
- 🔐 **Your Data is Yours** - No account; everything stays in your browser

## Documentation

The guides live on the website, with animated walkthroughs:

- [Quick start](https://thoth-blueprint.ahs12.xyz/docs/start/quick-start/): from an example to exported SQL in five minutes
- [Import a database](https://thoth-blueprint.ahs12.xyz/docs/import/sql-database/): SQL, Supabase, PocketBase, MongoDB and Firestore
- [Generate code](https://thoth-blueprint.ahs12.xyz/docs/output/generate-code/): every framework target and its options
- [Schema assistant](https://thoth-blueprint.ahs12.xyz/docs/assistant/setup/): Gemini, OpenRouter, Ollama and LM Studio setup
- [Back up and restore](https://thoth-blueprint.ahs12.xyz/docs/data/backup-restore/): where your diagrams live and how to keep them safe
- [Keyboard shortcuts](https://thoth-blueprint.ahs12.xyz/docs/reference/shortcuts/)

[Browse all guides →](https://thoth-blueprint.ahs12.xyz/docs/)

## Run it yourself

You don't need to install anything to use ThothBlueprint: [open it in your browser](https://thoth-blueprint.vercel.app).

To host your own copy, download the ready-made build from the [latest release](https://github.com/AHS12/thoth-blueprint/releases/latest), or use Docker. Both are covered in [Host it yourself](https://thoth-blueprint.ahs12.xyz/docs/run/self-host/).

## Development

You need Node.js 20 or newer and pnpm.

```bash
git clone https://github.com/AHS12/thoth-blueprint.git
cd thoth-blueprint
pnpm install
pnpm dev
```

The dev server runs on port 8080. `pnpm build` type-checks, lints and builds for production.

## Contributing

Please see our [Contributing Guide](CONTRIBUTING.md) for details on how to contribute to this project.

To fix a translation or add a language, see [Translating ThothBlueprint](docs/translating.md).

## License

This project is open source and available under the GNU General Public License v3.0. Please see [License File](LICENSE.md) for more information.
