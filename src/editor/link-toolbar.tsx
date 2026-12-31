import { ArrowSquareOutIcon } from "@phosphor-icons/react";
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
          className="relative pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5"
          onClick={() => platform.openURL(linkURL)}
        >
          Open
          <ArrowSquareOutIcon />
        </Button>
      </ToolGroup>
    </ToolBar>
  );
}
