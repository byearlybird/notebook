import { Card, CardContent, CardHeader, CardTitle } from "@studio/ui";

type Props = {
  header?: string;
  message?: string;
};

export function EmptyMessage({ header, message }: Props) {
  return (
    <Card className="text-center">
      <CardHeader>
        <CardTitle>{header}</CardTitle>
      </CardHeader>
      <CardContent>{message}</CardContent>
    </Card>
  );
}
