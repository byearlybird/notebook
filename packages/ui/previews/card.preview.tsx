import { Card, CardContent, CardHeader, CardImage, CardTitle } from "@studio/ui";

export function Elevation() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Flat</CardTitle>
        </CardHeader>
        <CardContent>The default: grouped content sitting on the page.</CardContent>
      </Card>
      <Card elevation="raised">
        <CardHeader>
          <CardTitle>Raised</CardTitle>
        </CardHeader>
        <CardContent>For a card floating over other content.</CardContent>
      </Card>
    </div>
  );
}

export function WithImage() {
  return (
    <div className="max-w-xs">
      <Card>
        <CardImage />
        <CardHeader>
          <CardTitle>Field notes</CardTitle>
        </CardHeader>
        <CardContent>An empty image frame shows its placeholder fill.</CardContent>
      </Card>
    </div>
  );
}
