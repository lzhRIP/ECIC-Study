import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center whitespace-nowrap rounded-lg text-[12.5px] font-medium ring-offset-background transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-silk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-2 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-[var(--ink)] text-[var(--canvas)] shadow-[0_1px_0_rgba(255,255,255,0.08)_inset] hover:bg-[color:var(--page-ink-secondary,#332f28)] dark:bg-[var(--ink)] dark:text-[#1b1814] dark:hover:bg-[#fff8ec]",
        destructive:
          "bg-[#9b4632] text-[#fcf8f0] hover:bg-[#843a29]",
        outline:
          "border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[color:var(--panel-line-hover,#bdb4a6)] hover:bg-[var(--surface-2)] dark:border-[#3a352c] dark:bg-transparent dark:text-[#e0d5c4] dark:hover:border-[#5c554a] dark:hover:bg-[#24201a]",
        secondary:
          "bg-[var(--surface-2)] text-[var(--ink-2)] hover:bg-[var(--surface-3)] dark:bg-[#2a261f] dark:text-[#eadfce] dark:hover:bg-[#332f27]",
        ghost: "text-[color:var(--page-muted,var(--muted))] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] dark:text-[#aca293] dark:hover:bg-[#26221c] dark:hover:text-[#efe6d8]",
        link: "text-[var(--ink-2)] underline-offset-4 hover:underline dark:text-[#e4dacb]",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-8 rounded-md px-3 text-[11px]",
        lg: "h-10 px-5",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
