import { BankIcon, WalletIcon } from "@phosphor-icons/react";
import { linkOptions } from "@tanstack/react-router";

/** The app's top-level destinations: the tab bar on phones, the top of the sidebar on desktop. */
export const sections = linkOptions([
  { to: "/", label: "Budget", icon: <WalletIcon /> },
  { to: "/accounts", label: "Accounts", icon: <BankIcon /> },
]);
