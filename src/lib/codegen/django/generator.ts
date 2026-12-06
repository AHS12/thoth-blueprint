import { modelClassNames, PYTHON_RESERVED, safeIdentifier, toSnakeCase, uniqueName } from "../core/naming";
import { readmeFile } from "../core/readme";
import { tableRelations } from "../core/relations";
import { autoIncrementPk, first, getColumn, tableById } from "../core/schema";
import { optionString, tableNamingOption, type CodegenContext, type CodegenTarget } from "../core/target";
import { sq } from "../core/text";
import { type CgColumn, type CgForeignKey, type CgTable, type GeneratedFile, type RefAction } from "../core/types";

const ON_DELETE: Record<RefAction, string> = {
  CASCADE: "models.CASCADE",
  "SET NULL": "models.SET_NULL",
  RESTRICT: "models.RESTRICT",
  "NO ACTION": "models.DO_NOTHING",
  "SET DEFAULT": "models.SET_DEFAULT",
};

interface Field {
  name: string;
  /** e.g. models.CharField(max_length=200) */
  definition: string;
  /** Foreign key to a model created later in the migration (a cycle): added with AddField. */
  deferred?: boolean;
}

interface ModelSpec {
  table: CgTable;
  className: string;
  fields: Field[];
  meta: string[];
  comments: string[];
  /** Models this one references (for migration dependencies inside the app). */
  usesNow: boolean;
}

function pyLiteral(value: string | number | boolean): string {
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  return sq(value);
}

function scalarField(col: CgColumn, table: CgTable, spec: ModelSpec): string {
  const args: string[] = [];
  const autoPk = autoIncrementPk(table) === col;
  let cls: string;
  switch (col.type) {
    case "string":
    case "set":
      cls = "CharField";
      args.push(`max_length=${col.length ?? 255}`);
      break;
    case "char":
      cls = "CharField";
      args.push(`max_length=${col.length ?? 1}`);
      break;
    case "enum": {
      cls = "CharField";
      const max = Math.max(1, ...col.enumValues.map((v) => v.length));
      args.push(`max_length=${max}`, `choices=[${col.enumValues.map((v) => `(${sq(v)}, ${sq(v)})`).join(", ")}]`);
      break;
    }
    case "text":
    case "mediumText":
    case "longText":
      cls = "TextField";
      break;
    case "tinyInt":
    case "smallInt":
      cls = autoPk ? "SmallAutoField" : col.unsigned ? "PositiveSmallIntegerField" : "SmallIntegerField";
      break;
    case "int":
      cls = autoPk ? "AutoField" : col.unsigned ? "PositiveIntegerField" : "IntegerField";
      break;
    case "bigInt":
      cls = autoPk ? "BigAutoField" : col.unsigned ? "PositiveBigIntegerField" : "BigIntegerField";
      break;
    case "year":
      cls = "PositiveSmallIntegerField";
      break;
    case "decimal":
      cls = "DecimalField";
      args.push(`max_digits=${col.precision ?? 10}`, `decimal_places=${col.scale ?? (col.precision ? 0 : 2)}`);
      break;
    case "float":
    case "double":
      cls = "FloatField";
      break;
    case "boolean":
      cls = "BooleanField";
      break;
    case "date":
      cls = "DateField";
      break;
    case "time":
      cls = "TimeField";
      break;
    case "dateTime":
    case "dateTimeTz":
    case "timestamp":
      cls = "DateTimeField";
      break;
    case "json":
      cls = "JSONField";
      break;
    case "uuid":
      cls = "UUIDField";
      break;
    case "binary":
      cls = "BinaryField";
      break;
  }
  if (col.pk && table.primaryKey.length === 1) args.push("primary_key=True");
  if (col.unique) args.push("unique=True");
  if (col.nullable) args.push("null=True", "blank=True");
  const d = col.default;
  if (d) {
    if (d.kind === "string" || d.kind === "number" || d.kind === "boolean") args.push(`default=${pyLiteral(d.value)}`);
    else if (d.kind === "expression") {
      if (/^(CURRENT_TIMESTAMP|now\(\))$/i.test(d.value)) {
        spec.usesNow = true;
        args.push("db_default=Now()");
      } else {
        spec.comments.push(`# ${col.name}: database default ${d.value} is not mapped; add db_default=... if you need it.`);
      }
    }
  }
  if (col.comment) args.push(`db_comment=${sq(col.comment)}`);
  return `models.${cls}(${args.join(", ")})`;
}

function relationField(fk: CgForeignKey, table: CgTable, targetClass: string, relatedName: string | undefined): string {
  const col = getColumn(table, first(fk.columns));
  const args = [sq(targetClass), `on_delete=${fk.onDelete ? ON_DELETE[fk.onDelete] : "models.DO_NOTHING"}`, `db_column=${sq(first(fk.columns))}`];
  if (first(fk.refColumns) !== "id") args.push(`to_field=${sq(first(fk.refColumns))}`);
  if (relatedName) args.push(`related_name=${sq(relatedName)}`);
  if (col?.pk && table.primaryKey.length === 1) args.push("primary_key=True");
  if (col?.nullable) args.push("null=True", "blank=True");
  if (col?.comment) args.push(`db_comment=${sq(col.comment)}`);
  return `models.${fk.oneToOne ? "OneToOneField" : "ForeignKey"}(${args.join(", ")})`;
}

function buildSpecs(ctx: CodegenContext): ModelSpec[] {
  const classes = modelClassNames(ctx.schema.tables, PYTHON_RESERVED, true);
  return ctx.schema.tables.map((table) => {
    const spec: ModelSpec = { table, className: classes.get(table.id) ?? "Model", fields: [], meta: [], comments: [], usesNow: false };
    const used = new Set<string>(["pk", "objects"]);
    const fkByColumn = new Map<string, CgForeignKey>();
    for (const fk of table.foreignKeys) if (fk.columns.length === 1) fkByColumn.set(first(fk.columns), fk);
    const fieldNames = new Map<string, string>();

    for (const col of table.columns) {
      const fk = fkByColumn.get(col.name);
      if (fk) {
        const base = /_id$/i.test(col.name) ? col.name.replace(/_id$/i, "") : `${col.name}_ref`;
        const name = uniqueName(safeIdentifier(toSnakeCase(base) || "ref", PYTHON_RESERVED), used);
        fieldNames.set(col.name, name);
        // related_name keeps reverse accessors unique when two keys point at the same model
        const inverse = tableRelations(ctx.schema, tableById(ctx.schema, fk.refTableId) ?? table).find(
          (r) => r.fk === fk && r.kind !== "belongsTo"
        );
        spec.fields.push({
          name,
          definition: relationField(fk, table, classes.get(fk.refTableId) ?? "Model", inverse?.name),
          deferred: fk.deferred,
        });
      } else {
        const name = uniqueName(safeIdentifier(toSnakeCase(col.name) || "column", PYTHON_RESERVED), used);
        fieldNames.set(col.name, name);
        let def = scalarField(col, table, spec);
        if (name !== col.name) def = def.replace(/\)$/, `${def.endsWith("()") ? "" : ", "}db_column=${sq(col.name)})`);
        spec.fields.push({ name, definition: def });
      }
    }
    for (const fk of table.foreignKeys.filter((f) => f.columns.length > 1)) {
      spec.comments.push(`# Composite foreign key (${fk.columns.join(", ")}) -> ${fk.refTable}: Django has no composite foreign keys.`);
    }
    if (table.primaryKey.length > 1) {
      spec.fields.unshift({
        name: "pk",
        definition: `models.CompositePrimaryKey(${table.primaryKey.map((c) => sq(fieldNames.get(c) ?? c)).join(", ")})`,
      });
    }
    spec.meta.push(`db_table = ${sq(table.name)}`);
    if (table.comment) spec.meta.push(`db_table_comment = ${sq(table.comment)}`);
    const indexes = table.indexes.filter((i) => !i.unique);
    const uniques = table.indexes.filter((i) => i.unique);
    if (indexes.length > 0) {
      spec.meta.push(
        `indexes = [\n${indexes
          .map((i) => `    models.Index(fields=[${i.columns.map((c) => sq(fieldNames.get(c) ?? c)).join(", ")}], name=${sq(i.name)}),`)
          .join("\n")}\n]`
      );
    }
    if (uniques.length > 0) {
      spec.meta.push(
        `constraints = [\n${uniques
          .map((i) => `    models.UniqueConstraint(fields=[${i.columns.map((c) => sq(fieldNames.get(c) ?? c)).join(", ")}], name=${sq(i.name)}),`)
          .join("\n")}\n]`
      );
    }
    return spec;
  });
}

const pad = (text: string, prefix: string) =>
  text
    .split("\n")
    .map((l) => (l ? prefix + l : l))
    .join("\n");

function modelsFile(specs: ModelSpec[]): string {
  const usesNow = specs.some((s) => s.usesNow);
  const classes = specs.map((s) => {
    const body = [
      ...s.comments,
      ...s.fields.map((f) => `${f.name} = ${f.definition}`),
      "",
      "class Meta:",
      ...s.meta.map((m) => pad(m, "    ")),
    ];
    return `class ${s.className}(models.Model):\n${pad(body.join("\n"), "    ")}\n`;
  });
  return `from django.db import models
${usesNow ? "from django.db.models.functions import Now\n" : ""}

${classes.join("\n\n")}`;
}

function migrationFile(ctx: CodegenContext, specs: ModelSpec[], app: string): string {
  const usesNow = specs.some((s) => s.usesNow);
  // Model references inside migrations are "app.Model"
  const qualify = (def: string) =>
    def.replace(/^models\.(ForeignKey|OneToOneField)\('([^']+)'/, (_m, kind, model) => `models.${kind}('${app}.${model}'`);
  const later: string[] = [];
  const ops = specs.map((s) => {
    for (const f of s.fields.filter((field) => field.deferred)) {
      later.push(`migrations.AddField(
    model_name=${sq(s.className.toLowerCase())},
    name=${sq(f.name)},
    field=${qualify(f.definition)},
),`);
    }
    const fields = s.fields.filter((f) => !f.deferred).map((f) => `(${sq(f.name)}, ${qualify(f.definition)}),`);
    const options = s.meta
      .filter((m) => m.startsWith("db_table"))
      .map((m) => {
        const [key, ...rest] = m.split(" = ");
        return `${sq(key ?? "")}: ${rest.join(" = ")},`;
      });
    const extra = s.meta
      .filter((m) => !m.startsWith("db_table"))
      .map((m) => {
        const [key, ...rest] = m.split(" = ");
        return `${sq(key ?? "")}: ${rest.join(" = ")},`;
      });
    return `migrations.CreateModel(
    name=${sq(s.className)},
    fields=[
${pad(fields.join("\n"), "        ")}
    ],
    options={
${pad([...options, ...extra].join("\n"), "        ")}
    },
),`;
  });
  return `# ${ctx.schema.name}: generated by ThothBlueprint on ${ctx.now.toISOString().slice(0, 10)}
from django.db import migrations, models
${usesNow ? "from django.db.models.functions import Now\n" : ""}

class Migration(migrations.Migration):

    initial = True

    dependencies = []

    operations = [
${pad([...ops, ...later].join("\n"), "        ")}
    ]
`;
}

export const djangoTarget: CodegenTarget = {
  id: "django",
  title: "Django",
  language: "python",
  summary: "models.py and an initial migration for one Django app.",
  docsUrl: "https://docs.djangoproject.com/en/stable/topics/migrations/",
  supportedDbTypes: ["mysql", "postgres", "sqlite", "mssql"],
  produces: { models: true, migrations: true },
  options: [
    tableNamingOption("snake"),
    { key: "app", label: "Django app label", type: "text", default: "yourapp" },
  ],
  generate(ctx) {
    const app = safeIdentifier(optionString(ctx, "app", "yourapp").trim() || "yourapp", PYTHON_RESERVED);
    const specs = buildSpecs(ctx);
    const files: GeneratedFile[] = [];
    if (ctx.options.models) files.push({ path: `${app}/models.py`, content: modelsFile(specs) });
    if (ctx.options.migrations) {
      files.push({ path: `${app}/migrations/__init__.py`, content: "" });
      files.push({ path: `${app}/migrations/0001_initial.py`, content: migrationFile(ctx, specs, app) });
    }
    files.push(
      readmeFile(djangoTarget, ctx, {
        steps: [
          `Copy the \`${app}\` folder into your project (or merge models.py and migrations into an existing app named \`${app}\`) and add it to INSTALLED_APPS.`,
          "Run `python manage.py migrate`.",
          "After later model changes, run `python manage.py makemigrations`.",
        ],
        notes: [
          "Composite primary keys use models.CompositePrimaryKey, which needs Django 5.2 or later.",
          "Foreign keys without an ON DELETE action use models.DO_NOTHING, leaving the behaviour to the database.",
        ],
      })
    );
    return files;
  },
};
