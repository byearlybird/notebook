import { testStorage } from "./storage-conformance";
import { memoryStorage } from "./storage-sqlite";

// `sqliteStorage` needs a browser's OPFS and workers, so it is checked where an app's browser
// tests run; `@byearlybird/sqlite`'s browser test covers the files, tabs and deletion beneath it.
testStorage("memory", memoryStorage());
