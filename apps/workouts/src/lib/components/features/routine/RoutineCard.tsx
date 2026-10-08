import { Card, CardContent, CardHeader, CardTitle } from "@studio/ui";

const DISPLAY_COUNT = 3;

type Props = {
  name: string;
  exercises: string[];
};

export function RoutineCard({ name, exercises }: Props) {
  const overflowCount = exercises.length - DISPLAY_COUNT;

  return (
    // Pressed via the link it sits in, which carries `group`
    <Card className="transition-colors duration-150 group-active:bg-surface-hover motion-reduce:transition-none">
      <CardHeader>
        <CardTitle>{name}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-2">
          {exercises.slice(0, DISPLAY_COUNT).map((exercise) => (
            <li key={exercise}>{exercise}</li>
          ))}
          {overflowCount > 0 && (
            <li className="flex items-center justify-between">
              <span>…</span>
              <span className="rounded-control border border-border px-2 py-0.5 font-display text-caption font-semibold">
                +{overflowCount} more
              </span>
            </li>
          )}
        </ul>
      </CardContent>
    </Card>
  );
}
