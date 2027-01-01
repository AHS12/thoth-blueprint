# What's New in ThothBlueprint v0.2.5

Move a diagram to another database, tidy its lines, and draw on it.

## Highlights

- **Convert to another database:** Copy a diagram between MySQL, PostgreSQL, SQLite and SQL Server, or into MongoDB or Firestore. You see the new column types, and anything that has no equivalent, before the copy is made. Your original stays as it is. Find it under **File → Convert Database**.
- **Lines go around tables:** Relationship lines no longer pass behind the tables in their way, and several lines between the same two tables run side by side. Prefer it the old way? Switch either one off in the **View** menu.
- **Bend a line as often as you like:** Select a relationship and drag a hollow dot to add a bend, or a filled one to move it. Right-click a bend to remove it, or the line to reset it.
- **Pen and eraser:** Circle something, draw an arrow or sketch an idea right on the diagram, in six colours and three widths. Start with the pen button on the canvas controls. Hold **Space** to move around while drawing, and press **Esc** to stop.

## New & Improved

- Drawings are saved with the diagram. They're part of undo, checkpoints and backups, and of JSON, SVG and PNG exports.
- **Reset Position** in a relationship's details works again.
- SQL import and export handle more real-world scripts: types such as `DECIMAL(10, 2)`, composite keys, and comments or defaults with apostrophes.
- In Arabic and Persian, the assistant button no longer covers the canvas controls.

---

# What's New in ThothBlueprint v0.2.3

Edit right on the diagram, and other everyday improvements.

Most of these were asked for by people using the app.

## Highlights

- **Edit right on the diagram:** Double-click a table's title, a zone or a note and type. **Enter** saves, **Esc** cancels, and clicking away saves too. In a note, **Enter** starts a new line and **Ctrl/Cmd + Enter** saves.
- **See what's switched on:** The canvas controls now show at a glance whether snap to grid, free panning, the minimap and the lock are on. No more hovering to find out.
- **Pan from inside a big zone:** Zoomed in on a zone until it fills the screen? Dragging now pans the view instead of moving the zone.
- **Guides on the website:** The Help Center, the Help menu and the command palette link to the new guides, starting with a five-minute quick start.

## New & Improved

- The **Create a diagram** dialog is wider, with all eight databases in view.
- The gallery shows eight diagrams a page in the grid, so the page buttons no longer slip below the screen.
- The note dialogs are bigger, with more room to write.
- The AI providers dialog links to a setup guide for Ollama and LM Studio.
- **About** has a link to the website, and the AHS12 credit is a link again.
- A zone's colour is still changed from its right-click menu, under **Edit**.
- **Tidier relationship handles:** a selected relationship shows one handle on the part of the line you can move, and it stays on the line while you drag.

---

# What's New in ThothBlueprint v0.2.2

ThothBlueprint now speaks your language.

## Highlights

- **Six languages:** Use the app in English, Bangla (বাংলা), German (Deutsch), French (Français), Arabic (العربية) or Persian (فارسی). Pick one from **Language** in the settings menu (the gear in the gallery, **Settings** in the editor), in **Preferences → Appearance**, or by typing "Language" in the command palette. It follows your browser's language until you choose, switches instantly, and is remembered on this device.
- **Right-to-left:** Arabic and Persian get a mirrored layout: menus, dialogs and the sidebar read from the right. Your diagram, code and file names stay as you drew and wrote them.
- **Your formats:** Dates, times and numbers follow the language you pick, always with the digits 0–9.

## New & Improved

- Keyboard shortcuts, SQL, code, table names and product names stay as they are in every language.
- Names and notes you type follow their own direction, so an Arabic note reads right to left even in English.
- The new languages are marked **Beta** until a native speaker has reviewed them. Spotted something odd? Use **Help → Report a Problem**, or see `docs/translating.md` to suggest a fix.
- Counts read naturally: "1 table", not "1 tables".
- Menus and toolbars make room for longer words instead of cutting them off.
- **Updates install in one click.** **Update and Restart** now always restarts into the new version, **Check for Updates** starts checking as soon as it opens, and a large download shows "Downloading the new version" instead of spinning or failing.

---

# What's New in ThothBlueprint v0.2.1

An easier start, and updates you can check for.

## Highlights

- **Examples:** Open a ready-made diagram in one click: an online shop in PostgreSQL, a team task tracker on Supabase, a blog in PocketBase or a chat app in Firestore. Each opens as your own diagram to explore, change or delete. Find them in the gallery, under **Help → Open an Example**, or in the command palette.
- **Check for Updates really checks:** It now asks for a new version instead of only reporting one your browser had already found. The app also checks on its own while it's open, so you'll see the update notice without reloading.
- **A new Help Center:** Getting started, more features, answers about where your data lives and how to back it up, and a quick way to report a problem or suggest a feature.

## New & Improved

- The tours are shorter and focus on the main tasks; start them from **Help** whenever you like.
- Creating a diagram no longer needs a name, and the database logos are easier to see in dark mode.
- The app opens faster: the DBML editor, export and the schema assistant load the first time you use them.
- A few one-time tips appear as you build, including a reminder to back up your diagrams.
- Announcements: news about ThothBlueprint can appear as a small banner, and under **Help → Announcements**. Close one and it stays closed.
- If something goes wrong, you get a screen to reload, back up your data or report the problem, instead of a blank page.
- Big imports are much faster, keep going if you close the Import window or switch tabs, and can be cancelled.
- Restoring a backup shows the file you picked and lets you drop it in.

---

# What's New in ThothBlueprint v0.2.0

Design PocketBase and Supabase backends, and take the result straight back to them.

## Highlights

- **PocketBase:** Create a PocketBase diagram, or import your collections (**Settings → Export collections** in the PocketBase dashboard). Relation fields link collections, auth and view collections are marked, and each collection's API rules are editable in the sidebar. Export `pb_schema.json` to import back, a migration for `pb_migrations`, or TypeScript types for the JS SDK. Collection and field ids are kept, so importing back updates your collections instead of recreating them.
- **Supabase:** Import `supabase db dump` output or your migration files. Tables, relationships, enums, row level security and policies come in; `auth.users` shows as a read-only table you can point at; functions, triggers, views and extensions are kept. Export a migration with everything in it, or the `Database` type for `createClient<Database>()`.
- **Row level security:** Turn it on and write policies for any PostgreSQL table, from the table's sidebar section. Cards show which tables have it and how many policies they have.

## New & Improved

- PostgreSQL import reads pg_dump output much better: keys added after the table, identity columns, quoted and multi-word types, arrays, and functions that contain semicolons.
- PostgreSQL export writes `timestamptz`, `double precision` and array types correctly, and keeps your enum type names.
- The schema assistant can build PocketBase collections with relation fields.

---

# What's New in ThothBlueprint v0.1.7

A canvas background of your choice, and relationships you can move by dragging their ends.

## Highlights

- **Canvas background:** A square grid by default, or dots, lines, crosses or nothing at all (**View → Canvas Background**, or Preferences). Snap to grid now lines tables up with the pattern.
- **Move a relationship:** Select a relationship and drag either end onto another column. It keeps its type, name and options, and **Ctrl + Z** puts it back.
- **Clearer connecting:** The line you drag turns red over a column it can't join, and letting go there tells you why, such as mismatched column types.

## New & Improved

- The selected relationship is drawn above tables, and relationship lines are easier to hover and click.
- Click a column's handle, then another column's handle, to connect them without dragging.
- Renderer stats include draw calls.
- **Schema assistant on big diagrams:** Instead of failing on a diagram too big for the model, the assistant now sends the tables that matter to your request: the ones you pinned, selected or named, their neighbours, and short summaries of the rest. The context chip shows how much was sent.
- **Smoother large diagrams:** Selecting, moving and panning stutter far less in diagrams with thousands of tables.

---

# What's New in ThothBlueprint v0.1.6

Undo anything, find every setting in one place, and an editor that's easier to use with the keyboard.

## Highlights

- **Undo and Redo:** **Ctrl + Z** and **Ctrl + Shift + Z** (or **Ctrl + Y**) undo and redo any change to a diagram: edits on the canvas or in the sidebar, DBML saves, pastes, reorganizing and schema assistant changes. Deleting a table, field or index shows an **Undo** button too.
- **Preferences:** Every setting in one dialog (**Settings → Preferences…**, or **Ctrl + ,**): canvas, relationships, export, checkpoints, appearance.
- **Better Export:** See SQL, DBML, Mermaid and the other text formats before you download, copy them in one click, and export images with a transparent or dark background at up to 3× resolution.

## New & Improved

- **Schema assistant:** A **Stop** button while it works (nothing is applied), and **Undo** right after it changes your diagram.
- **Know where you are:** The sidebar shows when the diagram is **locked** (with Unlock) and whether your changes are **saved**. Click the diagram's name to rename it.
- **Empty diagrams** offer Add table, Write DBML and Ask AI instead of a blank canvas, and the gallery's empty state has Create and Import buttons.
- **DBML:** Saving asks before it removes tables and can be undone; **Ctrl + S** saves while you edit.
- **Import:** Pick a database before naming the diagram (the file name is used), and parse errors appear under the content with **Go to line**.
- **Keyboard and screen readers:** Database, import and export choices work with Tab and the arrow keys; icon buttons have names and tooltips; the canvas controls show the zoom level and which toggles are on; the product tour works with the keyboard.
- **Gallery:** Empty trash, a page counter, clearer backup buttons, and the feature tour steps aside once you have diagrams.
- **Tidier sidebar:** Relationships read `users.id → orders.user_id` with a 1 : N badge; narrow sidebars use icons instead of abbreviations.

## Fixes

- "Check for updates" no longer says you're on the latest version when the check failed.
- The offline indicator no longer covers the canvas controls.
- The reorganize warning is readable in dark mode.
- Escape cancels renaming a table.

---

# What's New in ThothBlueprint v0.1.5

Design Cloud Firestore databases, and turn MongoDB and Firestore diagrams into code for your framework.

## Highlights

- **Cloud Firestore:** Create Firestore diagrams with collections, maps, arrays, `Reference` fields and the document ID shown on every card. Add **subcollections** (right-click a collection → **Add subcollection**): their cards are titled with the full path, such as `users/{userId}/orders`, and the sidebar lists them under their parent.
- **Generate Code for MongoDB:** **File → Generate Code…** now works for MongoDB, with Mongoose, Prisma, Laravel MongoDB, Doctrine MongoDB ODM, MikroORM and Go (official driver). Embedded documents become sub-schemas or embedded classes, references become relations, and indexes come along.
- **Generate Code for Firestore:** Typed models for the Firebase SDKs: TypeScript (web or Admin SDK), Flutter, Android (Kotlin), iOS (Swift) and Python, with converters and helpers for every collection and subcollection.

## New & Improved

- **Firestore import:** Paste exported documents (subcollections under `__collections__`, Admin SDK timestamps and geopoints, tagged values) or a `firestore.indexes.json` file.
- **Firestore export:** Download `firestore.indexes.json` for `firebase deploy`, and a **draft** `firestore.rules` that checks each collection's fields and types. The rules deny everything until you add your own auth conditions.
- **Composite indexes:** Firestore indexes have a query scope (collection or collection group) and ascending, descending or array-contains per field.
- **Convert to Firestore:** Copy a SQL or MongoDB diagram into a new Firestore diagram (**File → Convert to Firestore…**). Anything that can't carry over exactly, such as Decimal128 or unique constraints, is listed when it's done.
- **Schema assistant:** The AI assistant understands Firestore, including creating subcollections, and won't change a document ID.
- **Undo after deleting several tables:** Undo now brings back everything deleted together, not just one table.

---

# What's New in ThothBlueprint v0.1.1

Find anything with the new command palette, read your relationships at a glance, and travel back in time with a redesigned checkpoint history.

## Highlights

- **Command Palette:** Press **Ctrl + K** (**⌘ K** on Mac) anywhere. Search every command and setting, jump straight to a table or relationship, or open another diagram. Your recent commands come first.
- **Edge Labels and Markers:** Show the cardinality, constraint name or columns in the middle of each relationship (**View → Edge Labels**), and choose **1 / N** chips or **crow's foot** notation for the ends (**View → Relationship Markers**).
- **Checkpoint History, Redesigned:** A timeline of your checkpoints, with what each one would bring back or remove compared with your diagram now.

## New & Improved

- **More Shortcuts**:
  - **Ctrl + /** shows every shortcut.
  - **Ctrl + Shift + E** exports, **Ctrl + S** creates a checkpoint, **Ctrl + Shift + L** locks or unlocks the diagram.
  - **Ctrl + Shift + M** toggles the minimap and **Ctrl + .** opens the schema assistant.

- **Edge Labels**:
  - Labels move out of the way of tables and other labels, and hide when you zoom far out.
  - Give any relationship or reference its own label in the inspector.
  - MongoDB references show the field they come from, such as `items[].productId`.

- **Safer Restores**: Restoring a checkpoint first saves your current version as a checkpoint, so you can always go back.

- **Tidier Relationships**: Lines leave each table in a straight run, so the 1 and N markers never sit on a table or a bend.

## Fixes

- Diagrams that always opened fully zoomed out now open fitted to the screen.
- Your zoom and position are saved as soon as you move around, not only after an edit.
- Diagram names in the gallery no longer have the bottoms of letters cut off.

---

# What's New in ThothBlueprint v0.1.0

ThothBlueprint now designs NoSQL databases too. This release adds MongoDB, with embedded documents and references drawn the way MongoDB actually stores them.

## Highlights

- **MongoDB Diagrams:** Pick **MongoDB** when you create or import a diagram. Collections start with an `_id`, and fields use BSON types such as `ObjectId`, `Decimal128` and `Date`.
- **Embedded Documents:** `Object` and `Array<Object>` fields hold their own sub-fields, shown inside the collection card. Click the chevron to fold them away.
- **References Without Foreign Keys:** A field like `orders.userId` points at `users`, drawn as a dashed line. Set it from the field's **References** picker or by right-clicking the field.

## New & Improved

- **Import Your Real Data**:
  - **From documents:** paste or upload sample documents (JSON, `mongoexport` output or Extended JSON) and the schema is worked out in your browser.
  - **From $jsonSchema:** load your collection validators.
  - Fields named like `userId` are linked to the matching collection automatically.

- **Export for MongoDB**:
  - A `mongosh` script that creates your collections with validators and indexes.
  - `$jsonSchema` validators and Mongoose models.
  - Mermaid export flattens nested fields.

- **Modelling Helpers**:
  - **Convert to embedded** copies a referenced collection's fields into the document.
  - **Extract to collection** moves embedded data into its own collection and links it.
  - **File → Convert to MongoDB…** turns a SQL diagram into a new MongoDB diagram. Your original is left as it is.

- **Smart Suggestions**: Fields that look like references (`storeId`, `authorIds`) offer a one-click **Link**.

- **AI Assistant**: Understands MongoDB diagrams and can add embedded fields and references for you.

---

# What's New in ThothBlueprint v0.0.17

This release turns your diagram into ready-to-use code for 11 frameworks, and fixes several SQL export issues.

## Highlights

- **Generate Code:** Create models and migrations for Laravel, Doctrine, TypeORM, Drizzle, MikroORM, AdonisJS, Django, GORM, Goravel, Laravel Go and Laravel Rust.
- **Preview Before You Download:** Browse every generated file, copy it, then download everything as a .zip.
- **Fast on Large Diagrams:** Generation runs in the background with a progress bar, so the app stays responsive even with thousands of tables.

## New & Improved

- **Generate Code**:
  - Open it from **File → Generate Code…**, or from **Export Diagram → Code Generation**.
  - Pick a framework from the list, grouped by language. Frameworks that don't support your database are greyed out.
  - Choose models, migrations or both, and whether to include foreign keys. Some frameworks have extra options such as table naming or namespace. Your choices are remembered.
  - Folders in the file list can be collapsed, and each zip includes a README with setup steps.
  - Laravel Go and Laravel Rust are marked **Beta**, as both frameworks are still new.

- **Better Migrations**:
  - Tables are created in the right order, so referenced tables always come first.
  - Circular relationships are handled by adding those foreign keys in a later migration.
  - Composite keys and `ON DELETE` / `ON UPDATE` actions are kept.
  - Laravel migrations now follow the relationships in your diagram instead of guessing from `_id` column names.

- **Export Dialog**: Shows one **Code Generation** entry instead of a separate card for each framework.

## Bug Fixes

- **SQL Export**: Fixed column comments containing apostrophes, table and column names with spaces or hyphens, function defaults such as `CURRENT_TIMESTAMP`, and `DECIMAL(p, s)` columns on PostgreSQL. `ON DELETE` / `ON UPDATE` actions and constraint names are now exported.
- **Composite Foreign Keys**: No longer split into one constraint per column.
- **One-to-One Relationships**: Imported one-to-one relationships now export their foreign key on the correct table.
- **SQLite Export**: `AUTOINCREMENT` is no longer written on non-`INTEGER` primary keys, which SQLite rejects.
- **Django**: Relationships are no longer lost on columns whose IDs contain hyphens.
- **TypeORM**: Migrations now include the table's indexes.

---

# What's New in ThothBlueprint v0.0.16

This release puts every diagram on the fast GPU canvas, powered by Thoth Flow, our open-source rendering package now published on npm. It also adds a minimap, scrolls the canvas while you drag near its edge, and fixes copying on large diagrams.

## Highlights

- **One Fast Canvas for Every Diagram:** All diagrams, small or large, now open in the GPU canvas. Previously only diagrams with more than 50 tables did.
- **Works Without a GPU Too:** Devices without GPU acceleration use the same canvas, drawn on the CPU instead. It is slower with very large diagrams, but everything works the same.
- **Minimap:** Turn on the minimap from the canvas controls to see the whole diagram at a glance and jump anywhere in it.
- **Drag Past the Edge:** Drag a table, note or zone, a new relationship, or a selection box towards the edge of the canvas and the view scrolls with you.
- **Copy Works Everywhere:** `Ctrl+C` / `Cmd+C` now copies the selected tables and notes on every diagram.

## New & Improved

- **Minimap**:
  - Use the **Show Minimap** button in the canvas controls (bottom left), or **Settings → Show Minimap**.
  - Click or drag on the minimap to move the view; use the mouse wheel over it to zoom.
  - It shows your tables in their own colours and follows the light and dark theme.

- **Thoth Flow Canvas**:
  - The canvas is now [Thoth Flow](https://thoth-flow.ahs12.xyz), a standalone, MIT-licensed package ([`thoth-flow`](https://www.npmjs.com/package/thoth-flow) on npm) that grew out of ThothBlueprint's GPU renderer. ThothBlueprint uses version 0.3.0.
  - Tables, notes, zones, relationships, selection, dragging, snapping, locking, context menus, keyboard shortcuts, and PNG and SVG export all work the same on every diagram.
  - Without GPU acceleration, the canvas switches to drawing on the CPU by itself and shows a short notice the first time.
  - **Auto-pan**: while you drag an item, draw a relationship or pull a selection box near the edge of the canvas, the view scrolls so you can keep going.

- **Settings**:
  - **Always Use GPU Renderer** is gone: there is only one canvas now.
  - **Show Minimap** is new.

## Bug Fixes

- **Copying on Large Diagrams**: `Ctrl+C` / `Cmd+C` copied nothing on diagrams with more than 50 tables. It now copies the selected tables and notes.
- **GPU Memory When Switching Diagrams**: Each diagram kept its graphics context until the browser cleaned it up later, so opening many diagrams in a row could make the browser slow down or pause. The context is now released as soon as you leave a diagram.
- **Canvas Size on Some Screens**: Fixed the canvas being drawn too large and cut off when the browser's display scaling and the canvas's real size disagree, such as in browser device emulation and at some zoom levels.
- **New Table Placement**: With overlap avoidance on, new tables were placed using the window size instead of the canvas size.

---

# What's New in ThothBlueprint v0.0.15

This release adds SQL Server as a fourth supported database, alongside MySQL, PostgreSQL, and SQLite, and fixes how notes are drawn on the GPU canvas.

## Highlights

- **SQL Server Support:** Create SQL Server diagrams, import existing SQL Server scripts, and export SQL Server DDL.
- **Import Real SQL Server Scripts:** Reads scripts from SQL Server Management Studio, SSDT / sqlpackage, `mssql-scripter`, Entity Framework Core migrations, and hand-written T-SQL.
- **Note Rendering Fixes:** Notes on the GPU canvas no longer show dashed lines under their text, and their resize handles now line up with the tilted note.

## New & Improved

- **SQL Server Database Type**:
  - SQL Server is now selectable in **Create Diagram** and **Import Diagram**; it was previously listed as coming soon.
  - Added the SQL Server data types to the column type picker, including `NVARCHAR`, `NVARCHAR(MAX)`, `VARCHAR(MAX)`, `VARBINARY(MAX)`, `BIT`, `MONEY`, `DATETIME2`, `DATETIMEOFFSET`, `UNIQUEIDENTIFIER`, `ROWVERSION`, `HIERARCHYID`, `GEOGRAPHY`, and `GEOMETRY`.
  - `NVARCHAR` and `NCHAR` columns have a length field.

- **SQL Server Import**:
  - Understands `GO` batches, `[bracketed]` and `"quoted"` names, schemas, and scripts with no statement terminators.
  - Imports primary keys, composite keys, unique constraints, `IDENTITY` columns, defaults, check constraints, computed columns, and indexes.
  - Imports foreign keys declared inline, in the table body, or added later with `ALTER TABLE`, including composite foreign keys and `ON DELETE` / `ON UPDATE` actions.
  - Reads table and column descriptions from `sp_addextendedproperty`.
  - Handles `IF NOT EXISTS … BEGIN … END` wrappers, temporal tables, memory-optimized tables, graph node and edge tables, and ledger tables.
  - Skips views, procedures, functions, triggers, sequences, and user-defined types, and lists what was skipped in a note on the canvas.
  - Accepts UTF-16 files, which is how SQL Server Management Studio saves a script as "Unicode".
  - Checked against Microsoft's Northwind, pubs, AdventureWorks, and WideWorldImporters sample databases.

- **SQL Server Export**:
  - Exports `CREATE TABLE` with `[bracketed]` names, `IDENTITY`, column lengths, defaults such as `GETDATE()` and `NEWID()`, computed columns, and schemas other than `dbo`.
  - Exports composite primary keys as one table-level constraint and composite foreign keys as one constraint.
  - Exports foreign key names and `ON DELETE` / `ON UPDATE` actions.

- **Code Generation**:
  - Laravel, TypeORM, and Django migration generators map SQL Server data types.
  - TypeORM and Django output uses `[bracketed]` names for SQL Server diagrams.

- **AI Schema Assistant**:
  - The assistant recognises SQL Server diagrams and validates SQL Server column types, including `(MAX)` types.

## Bug Fixes

- **Note Text on the GPU Canvas**: Fixed dashed lines appearing under each line of a note's text, and a stray mark before the first word. Notes are drawn slightly tilted, and the edges of tilted text were picking up stray pixels. Note text now renders the same way as table text.
- **Note Resize Handles on the GPU Canvas**: Fixed the resize outline and corner handles of a selected note sitting upright while the note itself is tilted. They now line up with the note's real corners.

## Known Limitations

- SQL Server check constraints are imported but not yet included in the export.
- Filtered index conditions, included columns, and spatial or columnstore index types are not preserved in the export; these indexes are written as plain indexes.
- Exported descriptions use the property names `Table_Description` and `Column_Description`, not `MS_Description`.
- Graph edge tables that have no columns are left out of the export.
- Exported SQL Server scripts have been checked by re-importing them, not by running them on a SQL Server instance.

---

# What's New in ThothBlueprint v0.0.14

This release makes large schemas usable. Diagrams with more than 50 tables now open in a new GPU-accelerated canvas, the editor sidebar stays responsive with thousands of tables, and large diagrams show a loading screen while they open.

## Highlights

- **GPU Canvas for Large Diagrams:** Diagrams with more than 50 tables automatically open in a new WebGL canvas built for scale. Smaller diagrams, and devices without a GPU, keep using the existing canvas.
- **Responsive With Thousands of Tables:** The Tables, Relationships, and Indexes sidebar lists now render only the rows on screen, removing multi-second freezes on very large diagrams.
- **Loading Screen for Big Diagrams:** Opening a diagram with 300 or more tables shows a progress screen instead of a frozen page.
- **Small-Screen Menu Button:** The canvas controls include an **Open Menu** button on phones and tablets.

## New & Improved

- **GPU Canvas**:
  - Tested with a 5,000-table, 7,680-relationship PostgreSQL schema.
  - Matches the existing canvas: table cards, notes, zones, relationship routing, cardinality badges, the dot grid, and animated highlighting of selected relationships.
  - Supports selecting, Ctrl-click and Shift-drag multi-select, dragging one or several elements, snap to grid, and locking.
  - Create relationships by dragging between column handles, and adjust a selected relationship's bend with its drag handles.
  - Resize notes and zones, and move a zone together with the tables and notes inside it.
  - Context menus for tables, notes, zones, relationships, and the canvas, plus the table details popover and column tooltips.
  - Keyboard shortcuts for copy, paste, delete, zoom, and fit view.
  - PNG export, and SVG export as true vector output.
  - Double-click a note or zone to edit it.

- **Automatic Fallback**:
  - Devices without GPU acceleration (no WebGL2, or WebGL emulated in software) keep using the existing canvas, with a notice on large diagrams.
  - If the GPU canvas stops working during a session, the diagram switches to the existing canvas instead of breaking.

- **Renderer Settings**:
  - **Always Use GPU Renderer** uses the GPU canvas for every diagram, regardless of size.
  - **Show Renderer Stats** displays visible nodes, draw count, and frame time on the GPU canvas.

- **Editor Performance**:
  - Sidebar lists are windowed, so a 5,000-table diagram keeps a small, constant number of rows mounted.
  - Moving the mouse over the canvas no longer re-renders the whole editor.
  - Selecting a neighbouring table from the canvas no longer stutters while the sidebar switches tables.

- **Opening Diagrams**:
  - Added a loading screen with the diagram name, table count, and relationship count for large diagrams.
  - The editor layout now uses the dynamic viewport height, so controls are not pushed off screen by mobile browser toolbars.

## Bug Fixes

- **Long Table Names in the Sidebar**: Fixed long table names stretching every row in the Tables list past the sidebar. Names are now truncated.
- **Sidebar Position After Jumping Between Tables**: Fixed the Tables list landing on the wrong rows after selecting tables far apart in a large diagram.

## Known Limitations

- The GPU canvas is new. Touch pinch-zoom has had limited testing.
- PNG export from the GPU canvas is limited to 8,192 pixels per side; very large diagrams are scaled down to fit.
- SVG export from the GPU canvas does not include drop shadows.

---

# What's New in ThothBlueprint v0.0.13

This release adds SQLite schema support, full index management, more reliable AI schema operations, improved developer tooling, and a fix for DBML imports containing empty index blocks.

## Highlights

- **SQLite Support:** Import SQLite DDL schemas and export SQLite-compatible SQL directly from the application.
- **Index Management:** Create, edit, search, and delete table indexes from dedicated index management components.
- **More Reliable AI Assistance:** Use schema-aware patch operations with validation, retries, streaming improvements, and clearer error reporting.
- **DBML Import Fix:** Import DBML files that contain empty `Indexes {}` blocks.
- **Developer Guidance:** Added comprehensive agent guides for the major application subsystems.

## New & Improved

- **SQLite Database Support**:
  - Added SQLite as a supported database type throughout the application.
  - Implemented SQLite DDL parsing with a dedicated worker for schema extraction.
  - Added SQLite SQL export for table and index creation.
  - Enhanced SQLite data type and operation handling across the application.
  - Updated Laravel, TypeORM, and Django migration helpers and generators to support SQLite and additional data types.
  - Updated Vite configuration to include WebAssembly files required by SQLite support.

- **Index Management**:
  - Added the **Add Index** dialog for creating and editing indexes.
  - Added the **Indexes** sidebar tab for browsing, searching, focusing, editing, and deleting indexes.
  - Added support for index types, unique indexes, composite indexes, and meaningful column ordering.
  - Improved table and editor integration for index operations.

- **AI Patch Operations**:
  - Replaced the static AI patch JSON schema with a Zod-based schema.
  - Added operations for adding, updating, and deleting columns and indexes.
  - Enhanced patch simulation with validation and detailed error reporting.
  - Added retry handling for transient AI request failures.
  - Improved streamed response handling for cloud and local AI providers.
  - Added more context to AI operation failures in the application store.

- **Quality and Maintainability**:
  - Enhanced the type-check command and improved error handling across several components.
  - Refactored code for better maintainability and clarity.
  - Added agent guides for the AI assistant, diagram editor, import/export, migration code generation, persistence, and PWA release workflows.

## Bug Fixes

- **DBML Empty Index Blocks**: Fixed imports failing when DBML contains empty `Indexes {}` blocks, while preserving parser line structure and valid index definitions.

---

# What's New in ThothBlueprint v0.0.12

This release expands the AI assistant with cloud and local provider support and introduces a Node-free distribution package for running ThothBlueprint locally.

## Highlights

- **Multiple AI Providers:** Configure Google Gemini, OpenRouter, Ollama, or LM Studio from one AI Providers dialog.
- **Local AI Assistance:** Connect to Ollama or LM Studio and work with local models without sending diagram data to a cloud provider.
- **Node-Free Release Package:** Download the production distribution from the GitHub release, serve it with a simple local HTTP server, and run ThothBlueprint without Node.js, npm, pnpm, or `node_modules`.

## New & Improved

- **AI Provider Management:**
  - Add, unlock, lock, and remove provider API keys from the new **AI Providers** dialog.
  - API keys are encrypted in browser storage and can be unlocked for the current session with a passphrase.
  - Configure OpenRouter and browse its available model catalog before starting a chat.
  - Local providers do not require an API key and include connection settings for Ollama and LM Studio.

- **Local AI Models:**
  - Fetch available models from Ollama and LM Studio directly from the application.
  - Use structured diagram patch operations with schema-aware local AI responses.
  - Local provider errors now include connection guidance, including browser access and CORS requirements.

- **AI Chat Experience:**
  - Improved message input behavior and updated in-app instructions.
  - AI chat sessions are included in application backups.
  - The model picker now supports cloud and local providers through a shared interface.

- **Update Checking:**
  - Added **Check for Updates** access through the Help Center and editor menus.
  - Corrected the Gemini model selection used by the AI assistant.

- **Local Distribution:**
  - GitHub releases now provide a ZIP containing the complete Vite `dist` output and release-specific usage instructions.
  - The package includes the PWA service worker and can continue working offline after its first successful load.

## Notes

- Cloud AI providers require the corresponding API credentials and may be subject to their own usage policies and rate limits.
- Local AI providers require Ollama or LM Studio to be installed and running on the user's computer.
- API keys, diagrams, settings, and chat history remain local to the browser unless a provider request or backup export sends the selected data elsewhere.

---

# What's New in ThothBlueprint v0.0.11

This release introduces experimental AI-powered schema assistance and powerful composite primary key support for complex database designs.

## Highlights

- **Composite Primary Key Support:** Define and manage multi-column primary keys directly in the schema editor. Easily toggle multiple columns as part of a composite key without the need for workarounds or comments.
- **AI Schema Assistant (Experimental):** Introducing an AI-powered companion powered by Google Gemini that helps you refactor schemas, implement many-to-many relationships, add nested comment structures, and resolve design issues in real-time.

## New & Improved

- **Composite PK Management:**
  - Click the new **Manage PK** button in any table to open a multi-select dialog and define composite primary keys.
  - Per-column PK toggle no longer enforces single-key constraints—select multiple columns to create composites.
  - Visual badges show `Composite PK (N)` in both the accordion editor and canvas table nodes.
  - Full export support: DBML, SQL (MySQL/PostgreSQL), and JSON all correctly reflect composite keys.
  - Composite PKs are automatically recognized on import from SQL dumps and DBML files.

- **Experimental AI Schema Assistant:**
  - Ask the Schema Assistant to help with schema refactoring, design suggestions, and relationship setup.
  - Currently powered by **Google Gemini** API (unlock with your own API key).
  - Future releases will support additional AI providers.
  - Chat history is saved locally per diagram and is not synced to any server.
  - Use with caution: AI suggestions should be reviewed before applying to production schemas.

## Performance & Stability

- Schema assistant runs fully client-side with no persistent server interaction (diagrams remain offline-first).
- Composite PK state persists in IndexedDB alongside existing diagram data—no schema migration required.

## Notes

- The AI Schema Assistant is an **experimental feature**. API usage policies and rate limits apply per your Gemini API plan.
- Ensure your API key has appropriate permissions and is kept secure.
- All AI suggestions should be reviewed for correctness before committing to your schema.

---

# What’s New in ThothBlueprint v0.0.10

This release focuses on a more compact home page experience, improved checkpoint defaults, and a new DBML editing workflow.

## Highlights

- **Improved Compact Home Page:** Refined the home page layout to feel cleaner, tighter, and more space-efficient.
- **Checkpoint Default Update:** Set automatic checkpoint interval default to **5 minutes** for safer recovery without manual setup.
- **New DBML Editor:** Added a DBML editor tab with write/edit support and sync back to the visual diagram.

## New & Improved

- **Compact Home Page UI:** Reduced visual clutter and improved layout density for faster navigation in the home experience.
- **5-Minute Checkpoint Baseline:** New projects now start with a practical default checkpoint interval to reduce risk of lost changes.
- **DBML Round-Trip Editing:** You can now edit DBML directly and save to synchronize schema/table changes with the diagram canvas.

## Bug Fixes

- Fixed `pg_dump` import issue tracked in [Issue #44](https://github.com/AHS12/thoth-blueprint/issues/44).

---

# What’s New in ThothBlueprint v0.0.9

This release focuses on onboarding experience, in-app guidance, and editor responsiveness improvements for larger diagrams.

## Highlights

- **Guided Onboarding Tour:** Added a reusable product tour for both Gallery and Editor with contextual steps and spotlight guidance.
- **Help Center:** Introduced a dedicated Help Center dialog with quick access to tour, shortcuts, and release notes.
- **Performance Pass:** Improved editor responsiveness by reducing heavy comparisons and tightening update paths in critical interaction flows.
- **Checkpoint System:** Added diagram checkpoints with migration safeguards, manual checkpoint creation, interval-based automatic capture, and restore history.

## New & Improved

- **Context-Aware Guided Experience:** Tour tracking is now stored per context (Gallery vs Editor), so each area can be introduced independently.
- **Tour + What’s New Orchestration:** First-time flow now avoids overlap by sequencing guided experience and release notes more cleanly.
- **Responsive Tour Layout:** Improved positioning and compact behavior for mobile/tablet to keep controls readable on smaller screens.
- **Table Copy UX:** Added copy actions in table menus (including the 3-dot menu) with improved popover behavior after copy.
- **Clipboard Indicator:** Added a visible copied-items indicator in the editor so paste readiness is always clear.
- **Edge Interaction Reliability:** Improved edge selection handling so relationship interactions are more consistent.
- **Checkpoint Migration Flow:** Added a post-update, user-controlled checkpoint migration prompt with backup-first behavior before enabling migration.
- **Manual Checkpoints:** Added one-click manual checkpoint creation with optional labels for easier recovery milestones.
- **Automatic Checkpoints:** Added interval-based automatic checkpoint capture with configurable settings and retention pruning.
- **Checkpoint Browser:** Added checkpoint history browsing with preview details and restore confirmation.
- **Checkpoint Visibility in Sidebar:** Added clickable checkpoint totals in editor metadata to open checkpoint history quickly.

## Performance & Stability

- Removed expensive deep stringification from hot React memo comparison paths in key editor components.
- Optimized paste flow to use an atomic state update and improved node ID generation reliability.
- Fixed store consistency by ensuring diagram map synchronization across diagram mutation actions.
- Reduced callback/dependency churn in editor interaction handlers to avoid avoidable rerenders.
- Added background checkpoint interval ticks while editing to avoid reload-coupled checkpoint creation behavior.

## Bug Fixes

- Fixed touch interaction regression where tables, notes, and zones could not be dragged/moved properly on mobile/tablet devices ([Issue #32](https://github.com/AHS12/thoth-blueprint/issues/32)).

## Notes

- This section reflects features delivered so far in `v0.0.9` and may be expanded before final release.

---

# What’s New in ThothBlueprint v0.0.8

This release focuses on improving relationship lines, offering manual layout adjustments, and fixing issues with duplicate relationships in complex diagrams.

## Highlights

- **Manual Adjustment of Relationship Lines:** You can now manually adjust the path of relationship lines to untangle complex diagrams and improve readability.
- **Duplicate Relationship Prevention:** Added validation to prevent the creation of duplicate relationships between table fields.

## New & Improved

- **Draggable Relationship Handles:** Selected edges now feature draggable handles, allowing for interactive position adjustments.
- **Reset Manual Adjustments:** Added a reset button in the inspector panel to quickly clear any manual position adjustments and revert to auto-routing.
- **Improved Edge Routing:** Edge path calculations now intelligently use your manual center points when available.
- **Duplicate Detection:** The diagram editor now detects both same-direction and reverse-direction duplicate connections by comparing source/target nodes and column handles.

## Bug Fixes

- Fixed an issue where duplicate relationships between tables could still be created by dragging connection points (Issue #37).

---

# What’s New in ThothBlueprint v0.0.7

This release brings major importer upgrades, MySQL PostgreSQL schema dump importer support, UI improvements, and performance optimizations tailored for large real‑world schemas.

## Highlights

- DBML import support with full enum/SET type resolution and table notes.
- MySQL and PostgreSQL DDL import with asynchronous parsing and progress reporting.
- Gallery pagination (10 per page) with simple previous/next controls.
- Card‑based database selection in Create Diagram.
- Improved Import Dialog validation and database icons.
- Duplicate column feature added. easily duplicate columns with a single click.
- Manual pan support: toggle free panning or hold Space to pan.
- Export foreign key constraint option: choose whether FKs are included in exports.

## New & Improved

- DBML Import: import DBML (Database Markup Language) files to generate diagrams with full support for enums, SET types, table notes, indexes, and relationships.
- MySQL and PostgreSQL DDL Import (8bee30f): import SQL DDL files/scripts to generate diagrams.
- Enhanced MySQL/PostgreSQL Parser (b972563): async parsing, composite foreign keys, extra column attributes, better syntax coverage, diagnostics for warnings/errors, and visible progress in ImportDialog.
- Gallery Sort & Search (dba6ee9): quickly locate diagrams with A–Z sorting and a search bar.
- Pagination (a518c78): display 10 items per page with previous/next.
- Create Diagram UI (a518c78): replace dropdown with database icon cards (MySQL, PostgreSQL; SQL Server, SQLite coming soon).
- Import Dialog UX (e93e023, a518c78): database icons, clearer validation, and progress updates.
- Relationship‑Based Layout (6f41ce4): auto‑organize tables by foreign‑key relationships.
- Zone‑Aware Reorganization (7e1ad2f): lock zones, warn before reorganizing, and respect locked areas.
- Duplicate Diagram (d300ad1): duplicate existing diagrams with unique IDs.
- Table Overlap Option (b9aa3e4): allow overlap during creation when compactness is desired.
- What’s New Dialog (25904e7): in‑app release notes with Markdown.
- Manual Pan Support: enable/disable free panning from View/Controls; when disabled, hold Space to pan. Shortcuts dialog updated.
- Export Foreign Key Constraint: global setting to include/exclude foreign keys in DBML/SQL export and code generation (Laravel, TypeORM, Django).

## Performance & Stability

- Big‑diagram rendering improvements (854e8dc).
- Faster lookups via Maps and component memoization (8c83951).
- Refactored diagram state management for consistency (44b2b80).
- Better importer logic for long scripts (b7af309).
- PostgreSQL enum handling fix for schema‑qualified types (04a0663).

## Tips

- Use search/sort and pagination to navigate large galleries.
- For DBML, export from dbdiagram.io or this app or use the `@dbml/cli` package to convert SQL to DBML.
- For MySQL, export schema via `mysqldump --no-data`; for PostgreSQL, use `pg_dump -s`.
- Lock zones before reorganizing to protect critical areas.

Thanks for using ThothBlueprint!
