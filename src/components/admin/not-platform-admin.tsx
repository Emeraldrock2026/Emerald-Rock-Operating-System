import { Link } from "@tanstack/react-router";
import { CenteredPanel } from "@/components/app/centered-panel";
import { Button } from "@/components/ui/button";

export function NotPlatformAdmin() {
  return (
    <CenteredPanel title="No Access" description="Platform administration is only available to platform administrators.">
      <Button asChild className="w-full">
        <Link to="/select-business" search={{ choose: "1" }}>Go To My Businesses</Link>
      </Button>
    </CenteredPanel>
  );
}
