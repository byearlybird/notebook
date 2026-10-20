# Recipe page import runs on the ai Worker

2026-10-19

Meals imports a recipe from a link. A browser can't read another site's page, so a server has to fetch it, and that server learns which recipes someone looks at. It must keep nothing and know nothing about who asked: the same promise decision 0002 made for extraction. So the fetch is a path on the ai Worker, `POST /import`, under 0002's rules: its own origin, no sign-in, no storage bindings, Workers Logs off, and a request sent with `credentials: "omit"` and a body of `{ url }`. It replies with the page's JSON-LD blocks and nothing else of the page, and Meals finds the schema.org Recipe among them with the same parser it uses for pasted JSON, so there is one mapping to keep.

The Worker is named for its first feature; this one uses no model. It is still the place for work that has to leave the device under these rules, rather than a second Worker with its own domain, deploy and Previews to run.

## Not adopted

| Tried                                                         | Why not                                                                                                                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A route in the Meals Worker                                   | Its Workers Logs are on, keeping each request's metadata for days, and turning them off turns off the relay's too. 0002 declined the same for the notebook                                               |
| `recipe-scrapers` (the TypeScript port of the Python library) | Reads more pages, but returns its own recipe shape, a second mapping beside schema.org, and brings cheerio and zod. Pages without JSON-LD can go through Claude, which writes schema.org JSON on request |
