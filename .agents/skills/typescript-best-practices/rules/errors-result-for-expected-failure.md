---
title: Return A Result For Expected Failures
impact: HIGH
impactDescription: puts recoverable failure in the type, where a caller cannot forget it
tags: typescript, errors, result
---

## Return A Result For Expected Failures

A thrown error is invisible to the type system. Nothing in a signature says a
function can fail, nothing forces a caller to handle it, and `try`/`catch`
binds `unknown`, so the handler starts by re-discovering what it caught.

For failures that are part of normal operation — parsing user input, validating
a form, a lookup that may miss — put the failure in the return type. The caller
then cannot reach the value without acknowledging the alternative.

**Incorrect:**

```ts
function parseConfig(input: string): Config {
  const data = JSON.parse(input);
  if (!isValidConfig(data)) throw new ValidationError("Invalid config", "root", "INVALID_FORMAT");
  return data;
}

const config = parseConfig(input); // nothing suggests this can fail
```

**Correct:**

```ts
type Result<T, E = Error> = { success: true; value: T } | { success: false; error: E };

function parseConfig(input: string): Result<Config, ValidationError> {
  try {
    const data: unknown = JSON.parse(input);
    if (!isValidConfig(data)) {
      return {
        success: false,
        error: new ValidationError("Invalid config", "root", "INVALID_FORMAT"),
      };
    }
    return { success: true, value: data };
  } catch {
    return { success: false, error: new ValidationError("Parse failed", "root", "PARSE_ERROR") };
  }
}

const result = parseConfig(input);
if (!result.success) return render(result.error);
use(result.value);
```

The discriminant makes `result.value` unreachable until `success` is checked,
and the error type is known without inspecting a `catch` binding.

This is not an argument against `throw`. Reserve it for the genuinely
exceptional — a broken invariant, a misconfigured environment — where there is
no sensible local recovery and unwinding to a boundary is the right outcome.
