import { absurd, isRecord } from "@studio/utils";
import { isFileRef } from "./encryption";
import type { FileRef } from "./encryption";
import { isJsonValue } from "./storage";
import type { JsonValue } from "./storage";

/**
 * A collection's record schema: what the database checks local writes
 * against, and the type it infers records from. Schemas are plain data, so
 * the database can read an object's fields, and each one is a Standard
 * Schema (https://standardschema.dev), so form libraries and routers validate
 * with the same schema the collection was declared with.
 *
 * A schema never changes a present value: validating, which an insert does,
 * fills the absent fields `s.default` declares and checks the result, so
 * what is stored is what was written, as per-field merging needs
 * (docs/decisions/schema-validation.md). `Out` is the record type, `In` what
 * a write may pass: the same, with defaulted fields optional.
 */
export interface Schema<Out = unknown, In = Out> {
  readonly "~standard": StandardProps<In, Out>;
  readonly node: SchemaNode;
}

/** A field that may be absent; only meaningful inside `object()`. */
export interface OptionalSchema<Out = unknown, In = Out> extends Schema<Out, In> {
  readonly "~optional": true;
}

/** A field a write may leave out, which an insert then fills; only meaningful inside `object()`. */
export interface DefaultSchema<Out = unknown, In = Out> extends Schema<Out, In | undefined> {
  readonly "~default": true;
}

/** An object schema, with its fields reachable for spreading into another. */
export interface ObjectSchema<F extends FieldMap = FieldMap> extends Schema<
  InferObject<F>,
  InputObject<F>
> {
  readonly fields: F;
}

/** A union schema, with its variants reachable for building another from them. */
export interface UnionSchema<
  Tag extends string = string,
  V extends Variants = Variants,
> extends Schema<InferUnion<Tag, V>, InputUnion<Tag, V>> {
  readonly tag: Tag;
  readonly variants: V;
}

type Variants = { readonly [value: string]: ObjectSchema };

type FieldMap = { readonly [field: string]: Schema };

/**
 * The Standard Schema V1 interface, as the spec recommends copying rather than
 * depending on. Validating fills absent defaulted fields, as an insert does, so
 * its input is what a write may pass and its output the record type.
 */
type StandardProps<In, Out> = {
  readonly version: 1;
  readonly vendor: "starling";
  readonly validate: (value: unknown) => StandardResult<Out>;
  readonly types?: { readonly input: In; readonly output: Out };
};

type StandardResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly SchemaIssue[] };

/** One way a value fails its schema, and the path to the failing part. */
export type SchemaIssue = {
  readonly message: string;
  readonly path?: readonly PropertyKey[];
};

type SchemaNode =
  | { readonly kind: "string" }
  | { readonly kind: "number" }
  | { readonly kind: "boolean" }
  | { readonly kind: "null" }
  | { readonly kind: "enum"; readonly values: readonly string[] }
  | { readonly kind: "nullable"; readonly inner: Schema }
  | { readonly kind: "optional"; readonly inner: Schema }
  | { readonly kind: "default"; readonly inner: Schema; readonly create: () => unknown }
  | { readonly kind: "array"; readonly item: Schema }
  | { readonly kind: "record"; readonly value: Schema }
  | { readonly kind: "object"; readonly fields: FieldMap }
  | { readonly kind: "union"; readonly tag: string; readonly variants: Variants }
  | { readonly kind: "json" }
  | { readonly kind: "file" };

/** The record type a schema describes. */
export type Infer<S> = S extends Schema<infer Out, unknown> ? Out : never;
/** What a write may pass for a schema: its record type, with defaulted fields optional. */
export type Input<S> = S extends Schema<unknown, infer In> ? In : never;

type Simplify<T> = { [K in keyof T]: T[K] } & {};
type OptionalKeys<F extends FieldMap> = {
  [K in keyof F]: F[K] extends OptionalSchema ? K : never;
}[keyof F];
type InferObject<F extends FieldMap> = Simplify<
  { readonly [K in Exclude<keyof F, OptionalKeys<F>>]: Infer<F[K]> } & {
    readonly [K in OptionalKeys<F>]?: Infer<F[K]>;
  }
>;
type InputOptionalKeys<F extends FieldMap> = {
  [K in keyof F]: F[K] extends OptionalSchema | DefaultSchema ? K : never;
}[keyof F];
type InputObject<F extends FieldMap> = Simplify<
  { readonly [K in Exclude<keyof F, InputOptionalKeys<F>>]: Input<F[K]> } & {
    readonly [K in InputOptionalKeys<F>]?: Input<F[K]>;
  }
>;
type InferUnion<Tag extends string, V extends Variants> = {
  [K in keyof V & string]: Simplify<Infer<V[K]> & { readonly [P in Tag]: K }>;
}[keyof V & string];
type InputUnion<Tag extends string, V extends Variants> = {
  [K in keyof V & string]: Simplify<Input<V[K]> & { readonly [P in Tag]: K }>;
}[keyof V & string];

function schema<Out, In = Out>(node: SchemaNode): Schema<Out, In> {
  return Object.freeze({
    node,
    "~standard": Object.freeze({
      version: 1 as const,
      vendor: "starling" as const,
      validate: (value: unknown): StandardResult<Out> => {
        const filled = fillDefaults(node, value);
        // Defaulted fields are required once filled: one still absent is one `create` left undefined.
        const issues = check(node, filled, [], "required");
        // Checked just above.
        return issues.length ? { issues } : { value: filled as Out };
      },
    }),
  });
}

/** A string. The type parameter names a branded string, which the brand's own parser checks. */
function stringSchema<T extends string = string>(): Schema<T> {
  return schema({ kind: "string" });
}
/** A finite number. */
function numberSchema(): Schema<number> {
  return schema({ kind: "number" });
}
function booleanSchema(): Schema<boolean> {
  return schema({ kind: "boolean" });
}
function nullSchema(): Schema<null> {
  return schema({ kind: "null" });
}
/** One of the given strings, typically an `as const` array. */
function enumSchema<const V extends readonly string[]>(values: V): Schema<V[number]> {
  if (!Array.isArray(values) || !values.length || !values.every((v) => typeof v === "string"))
    throw new TypeError("Enum values must be a non-empty list of strings");
  return schema({ kind: "enum", values: [...values] });
}
/** Null, or a value `inner` accepts. */
function nullable<Out, In>(inner: Schema<Out, In>): Schema<Out | null, In | null> {
  return schema({ kind: "nullable", inner: checkValueSchema(inner) });
}
/** A field that may be absent from its object. Absent stays distinct from null. */
function optional<Out, In>(inner: Schema<Out, In>): OptionalSchema<Out, In> {
  if (checkSchema(inner).node.kind === "default")
    throw new TypeError("An optional field cannot have a default: it is filled when absent");
  return Object.freeze({
    ...schema<Out, In>({ kind: "optional", inner }),
    "~optional": true as const,
  });
}
/**
 * A field a write may leave out, which an insert fills with what `create`
 * returns before the record is stored, as for an ID, a timestamp or a starting
 * value; the result is checked against `inner` like any other. Reads never
 * call it, so a record stored without the field still lacks it until the
 * collection's `upgrade` fills it.
 */
function defaultSchema<Out, In>(inner: Schema<Out, In>, create: () => Out): DefaultSchema<Out, In> {
  checkValueSchema(inner);
  if (typeof create !== "function") throw new TypeError("A default needs a function");
  return Object.freeze({
    ...schema<Out, In | undefined>({ kind: "default", inner, create }),
    "~default": true as const,
  });
}
/** An array whose every item `item` accepts. */
function array<Out, In>(item: Schema<Out, In>): Schema<Out[], In[]> {
  return schema({ kind: "array", item: checkValueSchema(item) });
}
/** An object whose every value `value` accepts, under any string key. */
function record<Out, In>(
  value: Schema<Out, In>,
): Schema<{ [key: string]: Out }, { [key: string]: In }> {
  return schema({ kind: "record", value: checkValueSchema(value) });
}
/**
 * An object with the given fields. Fields the schema does not declare are
 * allowed and left alone: a newer app version may have added them, and
 * per-field merging keeps them on the record.
 */
function object<const F extends FieldMap>(fields: F): ObjectSchema<F> {
  if (!isRecord(fields)) throw new TypeError("Object fields must be a record of schemas");
  for (const field of Object.values(fields)) checkSchema(field);
  return Object.freeze({
    ...schema<InferObject<F>, InputObject<F>>({ kind: "object", fields }),
    fields,
  });
}
/**
 * One of several object shapes, told apart by the string in `tag`: the variant
 * named by the tag's value is checked, and its fields need not declare the tag.
 */
function union<Tag extends string, const V extends Variants>(
  tag: Tag,
  variants: V,
): UnionSchema<Tag, V> {
  if (typeof tag !== "string" || !tag) throw new TypeError("Union tag must name a field");
  if (!isRecord(variants) || !Object.keys(variants).length)
    throw new TypeError("Union variants must be a non-empty record of object schemas");
  for (const variant of Object.values(variants)) {
    if (checkSchema(variant).node.kind !== "object")
      throw new TypeError("Union variants must be object schemas");
  }
  return Object.freeze({
    ...schema<InferUnion<Tag, V>, InputUnion<Tag, V>>({ kind: "union", tag, variants }),
    tag,
    variants,
  });
}
/** Any JSON value: finite numbers, strings, booleans, null, and arrays and objects of them. */
function json(): Schema<JsonValue> {
  return schema({ kind: "json" });
}
/** A reference to a file from `space.files.put`. */
function file(): Schema<FileRef> {
  return schema({ kind: "file" });
}

/** The schema constructors: `s.object({ id: s.default(s.string(), newID), done: s.boolean() })`. */
export const s = {
  string: stringSchema,
  number: numberSchema,
  boolean: booleanSchema,
  null: nullSchema,
  enum: enumSchema,
  nullable,
  optional,
  default: defaultSchema,
  array,
  record,
  object,
  union,
  json,
  file,
} as const;

/** Whether a value is a schema made here; callers without types can pass anything. */
export function isSchema(value: unknown): value is Schema {
  return (
    isRecord(value) &&
    isRecord(value["~standard"]) &&
    value["~standard"].vendor === "starling" &&
    isRecord(value.node)
  );
}

function checkSchema<S extends Schema>(value: S): S {
  if (!isSchema(value)) throw new TypeError("Expected a schema made with s");
  return value;
}

/**
 * A schema for a value rather than a field: optional and default say what
 * happens when a field is absent, which only an object's field can be.
 */
function checkValueSchema<S extends Schema>(value: S): S {
  const { kind } = checkSchema(value).node;
  if (kind === "optional" || kind === "default")
    throw new TypeError("Optional and default schemas can only be fields of s.object");
  return value;
}

/** An object JSON can hold: not an array, and not a class instance, whose prototype a copy would drop. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** The variant of a union a value's tag names, if any. */
function variantOf(
  node: Extract<SchemaNode, { kind: "union" }>,
  value: Record<string, unknown>,
): ObjectSchema | undefined {
  const tag = value[node.tag];
  return typeof tag === "string" && Object.hasOwn(node.variants, tag)
    ? node.variants[tag]
    : undefined;
}

/**
 * A value with its absent defaulted fields filled at any depth, and every
 * field set to undefined left out, as JSON leaves it out, in new objects and
 * arrays. Parts that do not fit are left as they are, for `check` to report.
 */
function fillDefaults(node: SchemaNode, value: unknown): unknown {
  switch (node.kind) {
    case "string":
    case "number":
    case "boolean":
    case "null":
    case "enum":
    case "json":
    case "file":
      return value;
    case "default":
      return fillDefaults(node.inner.node, value === undefined ? node.create() : value);
    case "nullable":
      return value === null ? value : fillDefaults(node.inner.node, value);
    case "optional":
      return value === undefined ? value : fillDefaults(node.inner.node, value);
    case "array":
      return Array.isArray(value) ? value.map((item) => fillDefaults(node.item.node, item)) : value;
    case "record":
      if (!isPlainObject(value)) return value;
      return fillFields(
        Object.keys(value).map((key) => [key, node.value] as const),
        value,
      );
    case "object":
      return isPlainObject(value) ? fillFields(Object.entries(node.fields), value) : value;
    case "union": {
      if (!isPlainObject(value)) return value;
      const variant = variantOf(node, value);
      return variant ? fillFields(Object.entries(variant.fields), value) : value;
    }
    default:
      return absurd(node);
  }
}

function fillFields(
  fields: Iterable<readonly [string, Schema]>,
  value: Record<string, unknown>,
): Record<string, unknown> {
  // A Map, then fromEntries, so a key such as `__proto__` stays a field rather than a prototype.
  const filled = new Map(Object.entries(value).filter(([, item]) => item !== undefined));
  for (const [field, schema] of fields) {
    const item = fillDefaults(schema.node, value[field]);
    // An absent optional field stays absent rather than becoming one set to undefined.
    if (item !== undefined) filled.set(field, item);
  }
  return Object.fromEntries(filled);
}

/**
 * Why a patch does not fit the record it changes. Each field it names is
 * checked as written, against that field as the record's variant declares it:
 * not through the collection's `upgrade`, which could hide a bad value by
 * repairing it, and with defaulted fields within it required, since a patch
 * never fills. Fields it does not name are the stored record's, such as a
 * variant or a field a newer app version wrote, or a damaged value; refusing
 * for them would stop this client changing the record at all. A patch naming
 * a union's tag changes the variant, so the rest of the record must fit the
 * new one too. `patched` reads the record once patched, as the app reads it,
 * which says what its variant is; only a union needs it.
 */
export function checkPatch(
  schema: Schema,
  patch: Readonly<Record<string, unknown>>,
  patched: () => unknown,
): readonly SchemaIssue[] {
  const { node } = schema;
  if (node.kind === "object")
    return Object.entries(patch).flatMap(([field, value]) =>
      Object.hasOwn(node.fields, field)
        ? checkPatchField([node.fields[field]], field, value)
        : [{ message: "Not a field of the schema", path: [field] }],
    );
  if (node.kind !== "union") throw new TypeError("Only object and union schemas take patches");
  const record = patched();
  if (!isPlainObject(record)) return [expected("an object", [])];
  const variant = variantOf(node, record);
  const issues = Object.entries(patch).flatMap(([field, value]) => {
    if (field === node.tag)
      return typeof value === "string" && Object.hasOwn(node.variants, value)
        ? []
        : [expected(`one of ${Object.keys(node.variants).join(", ")}`, [field])];
    if (variant && Object.hasOwn(variant.fields, field))
      return checkPatchField([variant.fields[field]], field, value);
    const declaring = Object.values(node.variants).map((known) =>
      Object.hasOwn(known.fields, field) ? known.fields[field] : undefined,
    );
    if (declaring.every((schema) => schema === undefined))
      return [{ message: "Not a field of the schema", path: [field] }];
    if (variant)
      return [{ message: `Not a field of ${node.tag} ${String(record[node.tag])}`, path: [field] }];
    // A variant this client does not know, as a newer app version's: a field must fit
    // some variant that declares it.
    return checkPatchField(declaring, field, value);
  });
  if (!variant || !Object.hasOwn(patch, node.tag)) return issues;
  const named = ({ path }: SchemaIssue) => Object.hasOwn(patch, String(path?.[0]));
  return [
    ...issues,
    ...checkFields(variant.fields, record, [], "may-be-absent").filter((issue) => !named(issue)),
  ];
}

/** Why a patched field's value fits none of the schemas declaring it, checked as the first one. */
function checkPatchField(
  schemas: readonly (Schema | undefined)[],
  field: string,
  value: unknown,
): SchemaIssue[] {
  let firstIssues: SchemaIssue[] = [];
  for (const schema of schemas) {
    if (!schema) continue;
    const issues = check(schema.node, value, [field], "required");
    if (!issues.length) return [];
    if (!firstIssues.length) firstIssues = issues;
  }
  return firstIssues;
}

/** Whether a defaulted field may be absent: in a stored record it may; once validating has filled it, or in a patch, which never fills, it may not. */
type Defaults = "may-be-absent" | "required";

const expected = (what: string, path: readonly PropertyKey[]): SchemaIssue => ({
  message: `Expected ${what}`,
  path,
});

function check(
  node: SchemaNode,
  value: unknown,
  path: readonly PropertyKey[],
  defaults: Defaults,
): SchemaIssue[] {
  switch (node.kind) {
    case "string":
      return typeof value === "string" ? [] : [expected("a string", path)];
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? []
        : [expected("a finite number", path)];
    case "boolean":
      return typeof value === "boolean" ? [] : [expected("a boolean", path)];
    case "null":
      return value === null ? [] : [expected("null", path)];
    case "enum":
      return typeof value === "string" && node.values.includes(value)
        ? []
        : [expected(`one of ${node.values.join(", ")}`, path)];
    case "nullable":
      return value === null ? [] : check(node.inner.node, value, path, defaults);
    case "optional":
      return value === undefined ? [] : check(node.inner.node, value, path, defaults);
    case "default":
      return check(node.inner.node, value, path, defaults);
    case "array":
      if (!Array.isArray(value)) return [expected("an array", path)];
      return value.flatMap((item, index) =>
        check(node.item.node, item, [...path, index], defaults),
      );
    case "record":
      if (!isPlainObject(value)) return [expected("an object", path)];
      return Object.entries(value).flatMap(([key, item]) =>
        check(node.value.node, item, [...path, key], defaults),
      );
    case "object":
      if (!isPlainObject(value)) return [expected("an object", path)];
      return checkFields(node.fields, value, path, defaults);
    case "union": {
      if (!isPlainObject(value)) return [expected("an object", path)];
      const variant = variantOf(node, value);
      if (!variant)
        return [expected(`one of ${Object.keys(node.variants).join(", ")}`, [...path, node.tag])];
      return checkFields(variant.fields, value, path, defaults);
    }
    case "json":
      return isJsonValue(value) ? [] : [expected("a JSON value", path)];
    case "file":
      return isFileRef(value) ? [] : [expected("a file reference", path)];
    default:
      return absurd(node);
  }
}

function checkFields(
  fields: FieldMap,
  value: Record<string, unknown>,
  path: readonly PropertyKey[],
  defaults: Defaults,
): SchemaIssue[] {
  return Object.entries(fields).flatMap(([field, schema]) => {
    const item = value[field];
    // A defaulted field absent from a stored record is one an older record lacks.
    if (item === undefined)
      return schema.node.kind === "optional" ||
        (schema.node.kind === "default" && defaults === "may-be-absent")
        ? []
        : [{ message: "Required", path: [...path, field] }];
    return check(schema.node, item, [...path, field], defaults);
  });
}

/** A write whose record or patch does not fit its collection's schema. */
export class SchemaError extends Error {
  readonly collection: string;
  readonly issues: readonly SchemaIssue[];

  constructor(collection: string, issues: readonly SchemaIssue[]) {
    super(`Invalid ${collection} record: ${issues.map(describeIssue).join("; ")}`);
    this.collection = collection;
    this.issues = issues;
    this.name = "SchemaError";
  }
}

const describeIssue = ({ message, path }: SchemaIssue): string =>
  path?.length ? `${path.map(String).join(".")}: ${message}` : message;
