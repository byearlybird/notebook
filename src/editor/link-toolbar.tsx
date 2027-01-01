import { ExternalLinkIcon } from "lucide-react";
import { Button } from "@byearlybird/ui";
import { platform } from "../platform/platform";
import { ToolBar, ToolGroup } from "./tool-bar";

export function LinkToolbar({ linkURL }: { linkURL: string }) {
  return (
    <ToolBar label="Link tools" align="link">
      <ToolGroup>
        <Button
          intent="ghost"
          aria-label="Open link"
          size="xs"
          onClick={() => platform.openURL(linkURL)}
        >
          Open
          <ExternalLinkIcon />
        </Button>
      </ToolGroup>
    </ToolBar>
  );
}
