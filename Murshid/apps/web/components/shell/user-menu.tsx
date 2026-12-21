"use client";
import type { Theme } from "@murshid/shared";
import { Avatar } from "@murshid/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@murshid/ui/dropdown-menu";
import { LogOut, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { setThemeAction } from "@/app/actions";
import { authClient } from "@/lib/auth-client";

export function UserMenu({
  name,
  email,
  theme,
  labels,
}: {
  name: string;
  email: string;
  theme: Theme;
  labels: {
    account: string;
    signOut: string;
    security: string;
    appearance: string;
    classic: string;
    motion: string;
  };
}) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-full">
        <span aria-hidden>
          <Avatar name={name} />
        </span>
        <span className="sr-only">{`${labels.account}: ${name}`}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuLabel className="flex flex-col">
          <span className="text-sm font-semibold text-foreground">{name}</span>
          <span className="truncate font-normal" dir="ltr">
            {email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{labels.appearance}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={async (value) => {
            // Colours and fonts switch at once; the refresh brings the other look's layout.
            document.documentElement.dataset.theme = value;
            await setThemeAction(value);
            router.refresh();
          }}
        >
          <DropdownMenuRadioItem value="classic">{labels.classic}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="motion">{labels.motion}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/mfa/setup")}>
          <ShieldCheck className="size-4" aria-hidden />
          {labels.security}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            await authClient.signOut();
            router.push("/sign-in");
            router.refresh();
          }}
        >
          <LogOut className="size-4" aria-hidden />
          {labels.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
