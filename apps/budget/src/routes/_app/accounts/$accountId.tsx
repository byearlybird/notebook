import { orThrow } from "@studio/utils";
import { createFileRoute } from "@tanstack/react-router";
import { parseAccountID } from "../../../accounts/account";
import type { AccountID } from "../../../accounts/account";
import { RegisterPage } from "../../../transactions/register-page";

export const Route = createFileRoute("/_app/accounts/$accountId")({
  params: {
    parse: ({ accountId }: { accountId: string }): { accountId: AccountID } => ({
      accountId: orThrow(parseAccountID(accountId), "Account link"),
    }),
    stringify: ({ accountId }: { accountId: AccountID }) => ({ accountId }),
  },
  component: AccountRoute,
});

function AccountRoute() {
  const { accountId } = Route.useParams();
  return <RegisterPage key={accountId} accountId={accountId} />;
}
