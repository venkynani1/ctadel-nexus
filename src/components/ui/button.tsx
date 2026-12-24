import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-base font-bold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-blue-600 text-white hover:bg-navy-800",
        outline: "border border-line bg-white text-navy-800 hover:bg-tint-100",
        danger: "border border-bad/40 bg-white text-bad hover:bg-bad-tint",
      },
      size: { md: "h-10", sm: "h-9 px-3" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type Props = React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, ...props }: Props) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
