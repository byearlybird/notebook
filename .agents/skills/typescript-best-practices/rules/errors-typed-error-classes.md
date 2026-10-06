---
title: Give Errors A Class And Fields
impact: HIGH
impactDescription: lets a handler branch on what failed instead of matching message strings
tags: typescript, errors, classes
---

## Give Errors A Class And Fields

`throw new Error(\`Invalid \${field}\`)` records what happened only in prose. A
handler that needs to react — highlight a field, retry, map to a status code —
has to parse the message back apart, which breaks the moment the wording
changes.

A subclass carries the structured facts alongside the message, and gives
`instanceof` something to narrow on.

**Incorrect:**

```ts
throw new Error(`Validation failed on ${field}: invalid format`);
```

```ts
catch (error) {
  if (error instanceof Error && error.message.includes("invalid format")) {
    // string matching as control flow
  }
}
```

**Correct:**

```ts
class ValidationError extends Error {
  field: string;
  code: string;

  constructor(message: string, field: string, code: string) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
    this.code = code;
  }
}
```

```ts
catch (error) {
  if (error instanceof ValidationError) {
    highlight(error.field); // narrowed; field and code are typed
  }
}
```

Declare the fields and assign them in the body. TypeScript's parameter-property
shorthand (`constructor(public field: string)`) is more compact, but it is not
erasable syntax, so it is a compile error under this workspace's
`erasableSyntaxOnly`.

Set `name` explicitly — it is what appears in a stack trace and in most
logging output, and it does not follow from the class name on its own.

A `code` field is worth including from the start. It is the part you can match
on across a process boundary, where `instanceof` no longer applies.
