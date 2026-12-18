# ADRs

An ADR records why a decision was made, for a future contributor who asks "why is it like this?" Shared decisions live here; a decision local to one app lives in `<app>/docs/adr/`.

**Length:** 200–500 words. Past 800, move detail to a design doc and link to it.

**Write one when a decision is:**

- Hard or expensive to reverse
- Affecting more than one package, a public API or a file format
- Surprising, or chosen over a serious alternative

**Include:**

1. **Title, status, date**, and links to the PR or issue
2. **Context:** the problem and constraints, in 2–4 sentences
3. **Decision:** 1–3 sentences, starting "We will..."
4. **Alternatives:** 2–3 real options, and why not
5. **Consequences:** good and bad, with at least one real downside
6. **Revisit when:** what would change our minds

**Leave out:**

- Implementation steps (use the PR or issue)
- How the system works today (use the READMEs)
- Setup or usage instructions (use the README)
- Long code samples, full benchmark data or discussion transcripts
- Strawman alternatives
- A second decision (write another ADR)

**Name:** `0007-use-sqlite-for-local-cache.md`. Number in order within each folder and never reuse a number.

**Changing one:** after merge, only fix typos and links or update the status. If the decision changes, write a new ADR and mark the old one "Superseded by NNNN".

**Before merging:** check that each sentence will still be true in two years. Cut or link anything that won't be.
