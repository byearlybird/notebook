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

export function Pressable() {
  return (
    <div className="flex max-w-xs flex-col gap-3">
      <Card interaction="pressable" render={<a href="#first" aria-current="page" />}>
        <CardHeader>
          <CardTitle>Current</CardTitle>
        </CardHeader>
        <CardContent>The link to the page you're on stays highlighted.</CardContent>
      </Card>
      <Card interaction="pressable" render={<a href="#second" />}>
        <CardHeader>
          <CardTitle>Pressable</CardTitle>
        </CardHeader>
        <CardContent>The whole card is the link, and darkens while pressed.</CardContent>
      </Card>
    </div>
  );
}
