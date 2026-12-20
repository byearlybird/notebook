# Requirements

What the package's modules meet. Update this with behavior changes. Part of [`@byearlybird/starling-protocol`](../README.md). Paths are relative to `packages/starling-protocol`.

## IDs (`src/ids.ts`)

- Input that fails to parse is a value saying why, never an exception, so callers at a boundary decide what it becomes
- IDs that share a primitive type cannot be swapped for one another, at no cost at runtime
- Each brand is made only by the function that checks it, or by one that makes a new value

## Account (`src/account.ts`)

- Responses are parsed into trusted values once, on arrival, so a malformed response fails with its cause

## Routes (`src/routes.ts`)

- Client and server name each route from one list, so neither can ask for a path the other does not serve
- A sync's space and database are written and read by one pair of functions
