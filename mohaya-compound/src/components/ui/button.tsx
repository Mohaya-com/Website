import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2.5 whitespace-nowrap rounded-sm font-bold transition-[background-color,transform,border-color] duration-200 disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-5 [&_svg]:shrink-0 ",
  {
    variants: {
      variant: {
        primary: "border border-primary bg-primary text-white hover:bg-primary-hover hover:-translate-y-0.5",
        secondary: "border border-primary bg-transparent text-primary hover:bg-[#e5e9e0]",
        light: "border border-ivory bg-ivory text-primary hover:bg-[#eee5d5]",
        quiet: "border border-line bg-transparent text-primary hover:bg-mist",
        danger: "border border-error bg-error text-white hover:bg-[#a83a34]",
        link: "border-0 bg-transparent px-0 text-primary underline underline-offset-4 hover:text-secondary",
      },
      size: {
        sm: "min-h-11 px-3.5 text-sm",
        md: "min-h-[50px] px-5 text-base",
        lg: "min-h-[58px] px-6 text-base",
        xl: "min-h-[72px] px-7 text-lg",
        icon: "size-11 p-0",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, block, asChild = false, loading, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, block }), className)}
        disabled={asChild ? undefined : disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {asChild ? (
          children
        ) : (
          <>
            {loading ? <Spinner /> : null}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-e-transparent"
    />
  );
}

export { buttonVariants };
