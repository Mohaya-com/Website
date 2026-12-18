"use client";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@murshid/ui/dropdown-menu";
import { Building2, Check, ChevronDown } from "lucide-react";
import { useRef } from "react";
import { switchTenantAction } from "@/app/actions";

export function TenantSwitcher({
  current,
  tenants,
  labels,
}: {
  current: { id: string; name: string };
  tenants: Array<{ id: string; name: string; isDemo: boolean }>;
  labels: { switch: string; current: string };
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const single = tenants.length <= 1;
  const trigger = (
    <span className="inline-flex max-w-64 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium">
      <Building2 aria-hidden className="size-4 text-navy-700" />
      <span className="truncate">{current.name}</span>
      {single ? null : <ChevronDown aria-hidden className="size-4 text-muted-foreground" />}
    </span>
  );
  if (single) return <div aria-label={labels.current}>{trigger}</div>;
  return (
    <>
      <form ref={formRef} action={switchTenantAction} className="hidden">
        <input ref={inputRef} type="hidden" name="tenantId" />
      </form>
      <DropdownMenu>
        <DropdownMenuTrigger className="rounded-md hover:bg-muted">
          <span className="sr-only">{`${labels.switch}: `}</span>
          {trigger}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>{labels.switch}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {tenants.map((t) => (
            <DropdownMenuItem
              key={t.id}
              disabled={t.id === current.id}
              onSelect={() => {
                if (!inputRef.current || !formRef.current) return;
                inputRef.current.value = t.id;
                formRef.current.requestSubmit();
              }}
            >
              <span className="size-4">{t.id === current.id ? <Check className="size-4" /> : null}</span>
              {t.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
