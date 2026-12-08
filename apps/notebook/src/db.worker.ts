import { serve } from "@starlingdb/worker/serve";
import { databases } from "./db";

serve(databases);
