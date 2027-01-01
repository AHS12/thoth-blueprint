# Changelog

All notable changes to ThothBlueprint are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This file is the short, complete history. The longer, user-facing notes shown inside the app
live in [`public/whats-new.md`](public/whats-new.md); update both when cutting a release.

## [Unreleased]

## [0.2.5] - 2027-01-02

### Added

- Convert Database (File menu and command palette): copy a diagram to another database, between MySQL,
  PostgreSQL, SQLite and SQL Server in any direction, or into MongoDB or Firestore. The dialog shows the
  new column types and everything that has no equivalent before it creates the copy; the original stays
  as it is. It replaces the separate "Convert to MongoDB" and "Convert to Firestore" items.
- Relationship lines go around the tables in their way instead of passing behind them, and several lines
  between the same two tables run side by side. Both are on by default, with a switch each in the View
  menu, Preferences and the command palette.
- Several bends per line: select a relationship and drag a hollow dot to add a bend. Right-click a bend
  to remove it, or the line to reset it.
- Pen and eraser: draw by hand on the diagram, in six colours and three widths. Drawings are saved with
  the diagram and included in undo, checkpoints, backups, and JSON, SVG and PNG exports.

### Changed

- Updated Thoth Flow to 0.5.0.

### Fixed

- "Reset Position" in a relationship's details did nothing.
- Arabic and Persian: the assistant button covered the last button of the canvas controls.
- Converting an imported SQL schema to MongoDB or Firestore lost its references.
- MySQL import: types with a space in the brackets, such as `DECIMAL(10, 2)` or `ENUM('a', 'b')`, lost
  their precision or values.
- MySQL and PostgreSQL import: a composite primary key written with spaces after the commas kept only
  its first column.
- SQL export: text defaults containing an apostrophe are escaped, MySQL gets text and JSON defaults in
  the form it accepts, PostgreSQL keeps `VARCHAR` lengths,
  and SQL Server gets its check constraints.
- SQL export no longer fails when an indexed column has a space in its name, or an index has an apostrophe.
- MySQL and PostgreSQL import: words such as `UNIQUE` or `NOT NULL` inside text or a `CHECK` are no longer
  read as the column's own constraints.
- Comments with apostrophes, backslashes or line breaks survive MySQL import and export, and DBML.

## [0.2.3] - 2026-12-11

### Added

- Edit text where it is drawn: double-click a table's title, a zone or a note to rename or rewrite it on
  the canvas. Enter saves (Ctrl/Cmd+Enter in a note), Escape cancels, clicking away saves. The dialogs
  stay on the right-click menu, where a zone's colour is.
- Links to the website and its guides: a Quick start guide, Documentation and Website in the Help
  Center, Documentation in the Help menu and the command palette, Website in About, and a Setup guide
  beside the Ollama and LM Studio hints in the AI providers dialog.

### Changed

- The canvas controls show which toggles are on (snap to grid, free panning, minimap, lock) without
  hovering: an active one is tinted with a bar on its edge, an inactive one is dimmed.
- Dragging inside a zone that fills the view pans the canvas instead of moving the zone, so a
  zoomed-in zone no longer traps the view.
- The Create a diagram dialog is wider and shows the eight databases in four columns.
- The Create and Import dialogs show the same database cards, at the same size and width.
- The gallery's grid shows eight diagrams a page (two full rows of four) instead of ten, so the
  page buttons stay in view. The list view still shows ten.
- The note dialogs are larger, with a taller text area.
- The Help Center's Documentation link opens the guides on the website. The README keeps the basics
  and links to the website for the rest.
- Announcements may link to the website.

### Fixed

- A relationship's bend handle could be dragged off its line, and a line could show two or three
  handles on the same stretch. A line now has one handle, in the middle of the segment it moves, and
  it slides only the way that segment can move. Lines whose route is fixed by the tables' positions
  (both ends on the same side) no longer show a handle that did nothing.
- The AHS12 credit in About is a link again.

## [0.2.2] - 2026-12-10

### Added

- The interface in six languages: English, Bangla, German, French, Arabic and Persian. Pick one from the
  Language submenu in the gallery and editor settings menus, in Preferences → Appearance, or with
  "Language" in the command palette; "Match browser" is the default.
  Switching is instant, and the choice is remembered on the device. Languages not yet reviewed by a
  native speaker are marked Beta. Shortcuts, code, SQL, schema names and digits stay as they are.
- Right-to-left layout for Arabic and Persian. The diagram canvas, code and file names stay
  left-to-right; names and notes people type follow their own direction in any language.
- Dates, relative times, numbers and lists follow the chosen language.
- Messages from imports, code generation, the AI assistant and the offline page follow the chosen
  language too, and so do the browser tab title and new zone and import names.
- `docs/translating.md`: how to fix a translation or add a language; `pnpm i18n:check` checks keys,
  placeholders, plural forms and left/right layout classes, and runs in CI.

### Changed

- Counts read naturally in the singular ("1 table", "1 item copied" instead of "1 tables",
  "1 item(s)"), and some error toasts show a short lead line with the technical detail below.
- The editor menubar scrolls sideways when longer menu names don't fit the sidebar, and the gallery
  toolbar wraps onto a second row instead of pushing buttons off-screen.

### Fixed

- Update and Restart sometimes did nothing, or needed a second click: on a page the service worker
  did not control (a first visit or a hard reload) the new version took over without reloading, and
  closing and reopening the dialog sent it back to Check for Updates. It now reloads as soon as the
  new version has taken over, whatever the page state, and reopening shows the update at once.
- Check for Updates starts checking when it opens, gives up on a stalled request after 30 seconds,
  and shows "Downloading the new version" while a large update downloads, instead of reporting an
  error after 60 seconds. A second release while the app stays open is now noticed too.

## [0.2.1] - 2026-12-10

### Added

- Example diagrams to open in one click: an online shop (PostgreSQL, with zones), a team task tracker
  (Supabase, with row level security), a blog (PocketBase) and a chat app (Firestore). They are built
  with the normal importers and open as ordinary, editable diagrams fitted to the screen. Open them
  from the gallery, the empty canvas, the Help menu or the command palette.
- A welcome panel for people with no diagrams yet: what the app does, and Try an example, Create and
  Import as the starting points.
- One-time tips: after the first table, when two tables aren't connected yet, and a reminder to back
  up once a few diagrams exist. The app asks the browser to keep its data (persistent storage).
- Announcements: news published from `public/announcements.json` without a release, shown as a banner
  above the gallery or a slim bar above the editor, and listed under Help → Announcements. Dismissing
  one hides it for good on that device. See `docs/announcements.md`.
- Crash screen: an unexpected error shows Reload, Back up all data and Report the problem instead of
  a blank page; a canvas error leaves the sidebar working.
- Report a problem and Suggest a feature in the Help menu, the Help Center and the command palette,
  with the version and browser filled in (never diagram content).
- Link previews for shared links (Open Graph and Twitter tags, with a preview image).

### Changed

- New visitors no longer get the tour, What's New and the checkpoint prompt on their first visit. The
  tours are opt-in (offered once in the editor) and rewritten around the main tasks: the gallery tour
  has 3 steps and the editor tour 5. Steps whose target isn't on screen are skipped, and on small
  screens the tour card moves out of the way of what it points at.
- The checkpoint prompt is only shown to people with diagrams to convert.
- Creating a diagram no longer needs a name ("Untitled diagram" is used); the dialog fits small
  screens and the database logos are readable in dark mode.
- The Help Center is rewritten (getting started, more features, questions about your data, feedback)
  and shows in two columns on wide screens.
- Faster first load: the DBML editor, export, the schema assistant and What's New load when first
  used (about 0.5 MB gzipped to show the gallery, from about 2.5 MB). The code generation and SQLite
  import workers are downloaded on first use instead of on the first visit, and work offline after.
- The install prompt waits until someone has a couple of diagrams or comes back another day.
- Long-term caching for built assets on Vercel; PNG icons in the web app manifest.
- Imports run in the background: the Import dialog can be closed while a large import runs, a small
  indicator shows its progress with a Cancel button, and an import that finishes in the background
  offers to open the diagram instead of switching to it. Cancelling saves nothing. Leaving the page
  during an import asks for confirmation.
- Restore backup dialog: shows the chosen file (long names shortened in the middle, size), accepts a
  dropped file, and states clearly that restoring replaces the diagrams in this browser.

### Fixed

- Check for Updates now asks the server for a new version; before, it only reported an update the
  browser had already found, and otherwise always said the app was up to date. An open app also
  checks on its own every hour and when the tab comes back into view.
- An update found while the app was still loading was missed: no notice appeared until the next one.
- What's New showed inline code with stray backticks.
- Large SQL imports were slow, and nearly stopped in a background tab: the importers paused after every
  table. They now pause every ~12 ms of work and not at all while the tab is hidden; a 5,000-table
  PostgreSQL import takes about a second.
- Long diagram names ran off confirmation dialogs, were cut off without an ellipsis in the editor
  sidebar, and sat under the card buttons in the gallery on phones.

## [0.2.0] - 2026-12-10

### Added

- PocketBase diagrams (v0.23 and later): collections with typed fields, a system `id` field, auth
  system fields, relation fields that link collections (more than one allowed record makes the link
  many-to-many), collection type (base, auth, view) with a view's query, and API rules per action.
  Field options for select values, relation limits and cascade delete, autodate behaviour, hidden and
  presentable.
- PocketBase import from the collections JSON (Settings → Export collections, or
  `GET /api/collections`); pre-0.23 exports are converted. PocketBase's collection and field ids, raw
  index statements and every setting the diagram doesn't edit are kept.
- PocketBase export: `pb_schema.json` for Import collections, a `pb_migrations` JS migration that
  imports the collections, and TypeScript record and response types for the JS SDK. New collections
  and fields get stable generated ids, so repeated exports update the same collections.
- Supabase diagrams: PostgreSQL with Supabase's extras. Import a `supabase db dump`, or migration and
  schema files pasted in order: row level security, policies and enums are read, `auth.users` appears
  as a read-only table for relationships, and extensions, functions, triggers, views and other SQL are
  kept. pg_dump settings, ownership and Supabase's default grants are dropped.
- Supabase export: a migration for `supabase/migrations` (or `supabase/schemas`) with schema-qualified
  tables, enum types, identity columns, defaults, foreign keys, row level security, policies and the
  kept SQL; and the `Database` TypeScript type in the shape of `supabase gen types typescript`.
- Row level security for any PostgreSQL table: turn it on and edit policies (command, roles, using,
  with check, restrictive) in the table's sidebar section.
- Table cards show row level security, read-only and PocketBase auth / view badges.
- The schema assistant knows PocketBase field types and relation fields, and leaves Supabase's
  `auth.users` alone.

### Fixed

- PostgreSQL import: function bodies in `$$ … $$` no longer break statement splitting; primary and
  unique keys added with `ALTER TABLE … ADD CONSTRAINT`, identity columns added with `ALTER COLUMN`,
  quoted types such as `"uuid"`, types in several words (`timestamp with time zone`,
  `character varying(n)`, `double precision`), arrays and schema-qualified enum types are read.
  Enum type names are kept and used by the SQL and DBML exports.
- PostgreSQL export: types such as `timestamptz`, `double precision` and `text[]` are written so
  PostgreSQL accepts them (they were quoted in upper case or cut off).

## [0.1.7] - 2026-12-09

### Added

- Canvas background setting: grid (fine and coarse squares, the new default), dots, lines, crosses or
  none (View menu, Preferences, command palette).
- Drag either end of a selected relationship to another column to move it; one undo step; the id,
  type and options are kept and a saved bend is reset. Composite relationships can't be moved this way.
- While connecting, a column that can't be joined (type mismatch, same column, existing relationship,
  locked diagram) turns the line red, and dropping there says why.
- Renderer stats show draw calls.
- Schema assistant on large diagrams: when the whole diagram would not fit the selected model, it sends
  the relevant tables instead (pinned, selected and named tables and their neighbours in full, more as
  one-line summaries, and the rest by name when that fits), sized to the model's context. Diagrams that
  fit are sent whole as before.

### Changed

- Thoth Flow 0.4.0.
- Snap to grid uses the 20-unit background spacing (was 15), so snapped tables sit on the pattern.
- The connection line is dashed in the highlight colour; the selected relationship is drawn above
  tables; relationship lines are easier to hover and click (20 px hit area).

### Fixed

- Moving the selected relationship's end now moves the column highlight with it.
- Large diagrams (thousands of tables): selecting, dropping a table and panning no longer re-render every
  sidebar tab and every command-palette entry; unchanged tables and relationships keep their canvas objects,
  so selection and drops re-route only what changed; position and viewport saves write the diagram once
  instead of reading the whole record back first.

## [0.1.6] - 2026-12-09

### Added

- Undo / redo for every change to the open diagram (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y, Edit menu, command
  palette), with Undo toasts after deleting tables, fields and indexes, after DBML saves and after schema
  assistant patches. History is in memory, up to 100 steps per diagram.
- Preferences dialog (Settings → Preferences…, Ctrl/⌘ + ,, gallery settings, command palette).
- Export preview with Copy for text formats; SVG / PNG background and PNG resolution options.
- Schema assistant Stop button (aborts the provider request; nothing is applied).
- Sidebar header: Locked chip with Unlock, save status, click-to-rename (also "Rename diagram" in the palette).
- Empty-canvas and gallery empty-state actions; Empty trash; page counter.
- Inline import errors with Go to line.

### Changed

- Card pickers (Create, Import, Export, Add Element) are keyboard-operable radio groups.
- Icon buttons have accessible names and tooltips; canvas toolbar shows zoom % and pressed states.
- Field options open in a popover; nullable / primary-key toggles are labelled.
- DBML save asks before removing tables, in an app dialog; Ctrl/⌘+S saves.
- Import no longer requires a name before choosing a database.
- View and Settings menus trimmed now that Preferences holds the rest.
- Status colour tokens (success / warning / info) replace hard-coded colours.

### Fixed

- Update check reported failures as "latest version".
- Offline indicator overlapped the canvas toolbar; reorganize warning unreadable in dark mode.
- Escape didn't cancel a table rename; Checkpoint History was mounted twice.

## [0.1.5] - 2026-12-09

### Added

- **Cloud Firestore diagrams**: Firestore types, a fixed document ID row on every collection, `Reference`
  fields, Map / Array nesting, and the official Cloud Firestore logo. **Subcollections** (`parentCollectionId`,
  drawn as a solid parent link, titled with their path, listed under their parent in the sidebar, deleted and
  restored with their parent), collection groups, and composite indexes with query scope and per-field
  ascending / descending / array-contains.
- Firestore import from exported documents (`__collections__` nesting, Admin SDK, REST and tagged values)
  and from `firestore.indexes.json`; export to `firestore.indexes.json` and a draft `firestore.rules`.
- Convert SQL or MongoDB diagrams to Firestore (File → Convert to Firestore…, and the command palette).
- Schema assistant support for Firestore: `subcollectionOf` on `create_table`, Firestore types, and the
  document ID protected from edits.
- **Code generation for document databases** (File → Generate Code…), from a new `DocSchema` model:
  MongoDB: Mongoose (TypeScript / JavaScript, plus `ensureIndexes`), Prisma, Laravel MongoDB (models,
  embeds, relations and an index migration), Doctrine MongoDB ODM, MikroORM (MongoDB) and Go (official
  driver v1 / v2, with `EnsureIndexes`). Firestore: Firebase SDK TypeScript (web or Admin), Flutter,
  Android (Kotlin), iOS (Swift) and Python. Document targets show "Setup" instead of "Migrations".

### Changed

- `src/lib/mongo` moved to `src/lib/document`; key, container, reference and array element types now come
  from a `DocumentModel` on the dialect.
- Undo after deleting several tables at once restores all of them.

## [0.1.1] - 2026-12-09

### Added

- **Command palette** (Ctrl/⌘ + K, or Ctrl/⌘ + Shift + P) in the gallery and the editor: run any command,
  flip view toggles and settings, jump to a table, collection, relationship or reference, and open or switch
  diagrams. Recent commands come first; toggles keep the palette open; locked diagrams say why a command is
  unavailable. Also from a search button in both headers and Help → Command Palette.
- New shortcuts: Ctrl+/ (keyboard shortcuts), Ctrl+Shift+E (export), Ctrl+S (create checkpoint),
  Ctrl+Shift+L (lock / unlock), Ctrl+Shift+M (minimap), Ctrl+. (schema assistant).
- **Edge labels** (View → Edge Labels): Cardinality, Cardinality + Constraint Name, or Cardinality + Columns at
  the middle of each relationship, placed clear of tables and other labels; MongoDB references show the
  field path. Optional custom label per relationship or reference, also used by the Mermaid export.
- **Relationship markers** (View → Relationship Markers): rounded 1 / N chips or crow's foot notation.

### Changed

- Checkpoint History redesigned: a timeline grouped by day, All / Manual / Automatic filter, keyboard
  browsing, and a details panel comparing the checkpoint with the current diagram (counts and which tables
  restoring brings back or removes).
- Restoring a checkpoint now saves the current version as a "Before restoring #N" checkpoint first, so a
  restore can be undone, and asks for confirmation.
- Relationship ends run straight for longer before turning, so markers sit clear of tables and bends.
- The Keyboard Shortcuts dialog and menu hints are generated from one shortcut list.
- "AHS12" in the About dialog links to the author's site.
- Updated Thoth Flow to 0.3.3 (edge `offset` option).

### Fixed

- Diagrams whose saved view had no valid zoom opened fully zoomed out; they now fit to the screen.
- Panning and zooming were not saved until another change triggered a full save; the view is now saved on
  its own, and other diagram-level changes made without moving tables are no longer skipped.
- Gallery card titles no longer cut off letters such as g and p in grid view.

## [0.1.0] - 2026-12-08

### Added

- **MongoDB** as a diagram type, the first NoSQL database: BSON types, `_id` on every new collection, and
  collection / field wording throughout.
- Nested fields: `Object` and `Array<Object>` fields hold sub-fields, drawn inside the collection card and
  folded with a chevron on the canvas or in the sidebar. Arrays have an element type (`Array<String>`, …).
- References owned by fields: set from a field's References picker or by right-clicking the field on the canvas,
  drawn as dashed edges, with suggestions for fields named like `userId`, a reference inspector, and a warning
  when the target collection is gone.
- Import from sample documents (JSON, `mongoexport` NDJSON, Extended JSON) and from `$jsonSchema` validators;
  fields like `userId` are linked automatically.
- Export as a `mongosh` script (collections with validators and indexes), `$jsonSchema`, and Mongoose models;
  Mermaid flattens nested fields.
- Convert to embedded, Extract to collection, and File → Convert to MongoDB… for SQL diagrams.
- The AI assistant can nest fields and set references on MongoDB diagrams.

### Changed

- Updated Thoth Flow to 0.3.2 (static dashed edges, click regions on nodes).

## [0.0.17] - 2026-12-06

### Added

- **Generate Code** dialog (File → Generate Code…, or Export → Code Generation): pick a framework from a
  list grouped by language, choose models, migrations or both, preview every file, then download a .zip.
- New code generators: Doctrine ORM, Drizzle ORM, MikroORM, AdonisJS Lucid, GORM, Goravel, and the
  Laravel Go and Laravel Rust betas. Each zip has a README with setup steps.
- Laravel now also generates Eloquent models, TypeORM generates entities, and Django generates `models.py`.
- Code generation runs in a Web Worker with a live progress overlay (stage, progress bar, elapsed time), so
  the dialog stays responsive on large diagrams. Changing options cancels a run that is still going.

### Changed

- The Export dialog shows one Code Generation entry instead of a card per framework.
- All generators share one schema model: tables are ordered so referenced tables come first, foreign keys
  that close a cycle go into a later migration, and ON DELETE / ON UPDATE actions and composite keys are kept.
- Laravel migrations follow the relationships in the diagram instead of guessing from `_id` column names.

### Fixed

- Django code generation lost relationships on columns whose IDs contain hyphens.
- TypeORM migrations dropped the table's indexes.
- PostgreSQL and MySQL SQL export: column comments with apostrophes, table or column names with spaces or
  hyphens, function and `CURRENT_TIMESTAMP` defaults (exported as quoted strings), `DECIMAL(p, s)` columns on
  PostgreSQL (exported as a quoted type name), and missing ON DELETE / ON UPDATE actions and constraint names.
- One-to-one relationships imported from SQL exported their foreign key on the wrong table.
- PostgreSQL and MySQL SQL export split composite foreign keys into one constraint per column.
- SQLite SQL export wrote `AUTOINCREMENT` on non-`INTEGER` primary keys (for example `BIGINT`), which SQLite rejects.

## [0.0.16] - 2026-12-06

### Added

- Minimap: a **Show Minimap** button in the canvas controls and a **Show Minimap** setting. Click or drag on
  the minimap to move around the diagram, and use the wheel over it to zoom. Off by default.
- Auto-pan: dragging a table, note or zone, drawing a relationship, or pulling a selection box near the edge of
  the canvas now scrolls the view, so items can be moved anywhere without letting go.

### Changed

- Every diagram now opens in the GPU canvas, whatever its size. It is drawn by the open-source
  [`thoth-flow`](https://www.npmjs.com/package/thoth-flow) package (0.3.0) from npm instead of a copy of the
  renderer inside the app.
- Devices without a usable GPU, and GPU canvases that fail during a session, keep using the same canvas: it
  switches to its Canvas 2D renderer and keeps working, slower with very large diagrams. A notice says so once.

### Removed

- The React Flow canvas (`@xyflow/react`), which small diagrams and devices without a GPU used before.
- The **Always Use GPU Renderer** setting, since there is only one canvas now.
- The `html-to-image` dependency; PNG and SVG export come from the canvas itself.

### Fixed

- **Copy** (`Ctrl+C` / `Cmd+C`) copied nothing on the GPU canvas, which was used for diagrams with more than 50
  tables. It now copies the selected tables and notes.
- Switching between diagrams on the GPU canvas kept each old canvas's WebGL context alive until garbage
  collection. After many switches the browser could slow down or pause while it reclaimed them; the context
  is now released as soon as a diagram is closed.
- The GPU canvas was drawn too large and cut off when the browser's pixel ratio and the canvas's real pixel
  size disagree, for example in browser device emulation and at some zoom levels.
- New tables were placed using the window size instead of the canvas size when overlap avoidance is on.

## [0.0.15] - 2026-12-05

### Added

- SQL Server as a fourth database type: create diagrams, import scripts, and export DDL.
- SQL Server importer for scripts from SQL Server Management Studio, SSDT / sqlpackage,
  `mssql-scripter`, Entity Framework Core migrations, and hand-written T-SQL. It reads `GO`
  batches, bracketed and quoted names, schemas, primary and composite keys, unique and check
  constraints, `IDENTITY`, defaults, computed columns, indexes, foreign keys (inline, in the
  table body, or added by `ALTER TABLE`), and `sp_addextendedproperty` descriptions.
- Import of temporal, memory-optimized, graph, and ledger tables, and of UTF-16 script files.
- SQL Server data types in the column type picker, with a length field for `NVARCHAR` and `NCHAR`.
- SQL Server export with bracketed names, `IDENTITY`, lengths, function defaults, computed
  columns, non-`dbo` schemas, table-level composite primary keys, composite foreign keys,
  foreign key names, and `ON DELETE` / `ON UPDATE` actions.
- SQL Server type mappings in the Laravel, TypeORM, and Django migration generators.
- SQL Server awareness in the AI schema assistant, including `(MAX)` types.
- `CHANGELOG.md`, and `CLAUDE.md` pointing Claude at the shared agent guide and skills.

### Fixed

- Notes on the GPU canvas showed dashed lines under each line of text. Text drawn over an
  opaque background sampled outside its own atlas cell when the node was rotated; sampling
  is now clamped to the cell, so notes use the same text rendering as tables.
- The resize outline and grips of a selected note on the GPU canvas were drawn upright while
  the note itself is tilted. The outline, the grips, their hit areas, and the resize direction
  now follow the node's rotation.

### Known limitations

- SQL Server check constraints are imported but not exported.
- Filtered index conditions, included columns, and spatial or columnstore index types are not
  preserved on export.
- Exported SQL Server scripts have been verified by re-import, not on a SQL Server instance.

## [0.0.14] - 2026-12-04

### Added

- GPU-accelerated WebGL canvas, used automatically for diagrams with more than 50 tables.
  Supports selection, multi-select, dragging, snap to grid, locking, creating and bending
  relationships, resizing notes and zones, context menus, keyboard shortcuts, and PNG and
  vector SVG export.
- Automatic fallback to the existing canvas on devices without usable WebGL2, and when the
  GPU canvas fails during a session.
- **Always Use GPU Renderer** and **Show Renderer Stats** settings.
- Loading screen when opening diagrams with 300 or more tables.
- **Open Menu** button in the canvas controls on phones and tablets.

### Changed

- Tables, Relationships, and Indexes sidebar lists are windowed, so they stay responsive with
  thousands of tables.
- Moving the mouse over the canvas no longer re-renders the whole editor.
- The editor layout uses the dynamic viewport height.

### Fixed

- Long table names stretched every row in the Tables list past the sidebar.
- The Tables list landed on the wrong rows after jumping between distant tables.

## [0.0.13] - 2026-08-12

### Added

- SQLite as a supported database type: DDL import through a dedicated worker, SQL export, and
  migration generator support.
- Index management: **Add Index** dialog and an **Indexes** sidebar tab, with index types,
  unique indexes, and composite indexes.
- AI patch operations for adding, updating, and deleting columns and indexes, with validation
  and retries for transient failures.
- Agent guides for the major application subsystems.

### Changed

- AI patch schema moved from static JSON to Zod.
- Improved streamed response handling for cloud and local AI providers.

### Fixed

- DBML import failed when a file contained an empty `Indexes {}` block.

## [0.0.12] - 2026-08-05

### Added

- AI provider management for Google Gemini, OpenRouter, Ollama, and LM Studio, with API keys
  encrypted in browser storage.
- Local AI models through Ollama and LM Studio.
- **Check for Updates** in the Help Center and editor menus.
- Node-free release package: a ZIP of the production build attached to each GitHub release.

### Changed

- AI chat sessions are included in application backups.

### Fixed

- Corrected the Gemini model selection used by the AI assistant.

## [0.0.11] - 2026-05-15

### Added

- Composite primary keys: a **Manage PK** dialog, `Composite PK (N)` badges, and support in
  DBML, SQL, and JSON export and in SQL and DBML import.
- Experimental AI Schema Assistant powered by Google Gemini, with chat history stored locally
  per diagram ([#49](https://github.com/AHS12/thoth-blueprint/pull/49)).

### Changed

- Improved sidebar responsiveness and tab navigation in the editor
  ([#48](https://github.com/AHS12/thoth-blueprint/pull/48)).

## [0.0.10] - 2026-04-05

### Added

- DBML editor tab with editing that syncs back to the visual diagram.

### Changed

- More compact home page layout.
- Automatic checkpoint interval now defaults to 5 minutes.

### Fixed

- `pg_dump` import issue ([#44](https://github.com/AHS12/thoth-blueprint/issues/44)).

## [0.0.9] - 2026-04-04

### Added

- Guided onboarding tour for the Gallery and the Editor.
- Help Center dialog with the tour, shortcuts, and release notes.
- Diagram checkpoints: manual and interval-based automatic capture, history browser, restore,
  and a backup-first migration prompt.
- Copy actions in table menus and a copied-items indicator.

### Changed

- Removed deep stringification from hot React memo comparisons.
- Paste now uses one atomic state update.
- More reliable relationship selection.

### Fixed

- Tables, notes, and zones could not be dragged on touch devices
  ([#32](https://github.com/AHS12/thoth-blueprint/issues/32)).
- Diagram map synchronisation across diagram mutation actions.

## [0.0.8] - 2026-03-25

### Added

- Manual adjustment of relationship lines with draggable handles, and a reset button in the
  inspector.
- Validation that prevents duplicate relationships between the same columns, in either direction.

### Fixed

- Duplicate relationships could still be created by dragging connection points
  ([#37](https://github.com/AHS12/thoth-blueprint/issues/37)).

## [0.0.7] - 2026-03-08

### Added

- DBML import with enum and SET types, table notes, indexes, and relationships.
- Duplicate column action.
- Manual pan: toggle free panning, or hold Space to pan.
- Setting to include or exclude foreign key constraints in DBML and SQL export and in
  generated migrations.

### Changed

- Rendering improvements for large diagrams, faster lookups through maps, and component
  memoisation.
- Better importer handling of long scripts.

### Fixed

- PostgreSQL enum handling for schema-qualified types.

## [0.0.6] - 2025-11-08

### Added

- MySQL and PostgreSQL DDL import with asynchronous parsing, progress reporting, composite
  foreign keys, and diagnostics.
- Gallery sorting, search, and pagination.
- Card-based database selection in Create Diagram.
- Relationship-based automatic layout, with zone locking respected during reorganisation.
- Duplicate diagram.
- Option to allow table overlap when creating tables.
- In-app What's New dialog.

### Changed

- Import dialog validation and database icons.

## [0.0.5] - 2025-09-27

### Added

- Zoom in and zoom out shortcuts.
- Zone validation.
- New Add Element and Add Relationship experience, responsive on mobile.
- Settings to focus a table or a relationship when it is selected.

### Fixed

- Duplicate table names were allowed in the same schema
  ([#24](https://github.com/AHS12/thoth-blueprint/issues/24)).
- Sidebar scrolling and tab issues.
- Version mismatch in the update dialog.
- Animation speed.

## [0.0.4] - 2025-09-24

### Added

- Snap to grid, with a settings menu.
- Docker support ([#12](https://github.com/AHS12/thoth-blueprint/issues/12)).

### Changed

- Faster IndexedDB operations.

### Fixed

- Edge inspector panel could get stuck ([#10](https://github.com/AHS12/thoth-blueprint/issues/10)).

## [0.0.3] - 2025-09-20

### Added

- Zones and notes.
- Context menu, copy and paste, and keyboard shortcuts.

### Changed

- State management migrated to Zustand.

## [0.0.1] - 2025-09-13

### Added

- First release: visual database diagram editor with PNG export, save and load of application
  data, a right-click context menu that creates a table at the cursor, and a version update dialog.

[0.2.5]: https://github.com/AHS12/thoth-blueprint/compare/0.2.3...0.2.5
[0.2.3]: https://github.com/AHS12/thoth-blueprint/compare/0.2.2...0.2.3
[0.2.2]: https://github.com/AHS12/thoth-blueprint/compare/0.2.1...0.2.2
[0.2.1]: https://github.com/AHS12/thoth-blueprint/compare/0.2.0...0.2.1
[0.2.0]: https://github.com/AHS12/thoth-blueprint/compare/0.1.7...0.2.0
[0.1.7]: https://github.com/AHS12/thoth-blueprint/compare/0.1.6...0.1.7
[0.1.1]: https://github.com/AHS12/thoth-blueprint/compare/0.1.0...0.1.1
[0.1.0]: https://github.com/AHS12/thoth-blueprint/compare/0.0.17...0.1.0
[0.0.17]: https://github.com/AHS12/thoth-blueprint/compare/0.0.16...0.0.17
[0.0.16]: https://github.com/AHS12/thoth-blueprint/compare/0.0.15...0.0.16
[0.0.15]: https://github.com/AHS12/thoth-blueprint/compare/0.0.14...0.0.15
[0.0.14]: https://github.com/AHS12/thoth-blueprint/compare/0.0.13...0.0.14
[0.0.13]: https://github.com/AHS12/thoth-blueprint/compare/0.0.12...0.0.13
[0.0.12]: https://github.com/AHS12/thoth-blueprint/compare/0.0.11...0.0.12
[0.0.11]: https://github.com/AHS12/thoth-blueprint/compare/0.0.10...0.0.11
[0.0.10]: https://github.com/AHS12/thoth-blueprint/compare/0.0.9...0.0.10
[0.0.9]: https://github.com/AHS12/thoth-blueprint/compare/0.0.8...0.0.9
[0.0.8]: https://github.com/AHS12/thoth-blueprint/compare/0.0.7...0.0.8
[0.0.7]: https://github.com/AHS12/thoth-blueprint/compare/0.0.6...0.0.7
[0.0.6]: https://github.com/AHS12/thoth-blueprint/compare/0.0.5...0.0.6
[0.0.5]: https://github.com/AHS12/thoth-blueprint/compare/0.0.4...0.0.5
[0.0.4]: https://github.com/AHS12/thoth-blueprint/compare/0.0.3...0.0.4
[0.0.3]: https://github.com/AHS12/thoth-blueprint/compare/0.0.1...0.0.3
[0.0.1]: https://github.com/AHS12/thoth-blueprint/releases/tag/0.0.1
