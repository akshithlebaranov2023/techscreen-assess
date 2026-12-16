import React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "secondary" | "ghost" | "danger" | "emerald";
    size?: "xs" | "sm" | "md";
  }
> = ({ className, variant = "primary", size = "md", ...props }) => {
  const variants = {
    primary: "bg-blue-600 hover:bg-blue-500 text-white shadow-sm",
    emerald: "bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm",
    secondary: "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/10",
    ghost: "bg-transparent hover:bg-white/5 text-slate-300",
    danger: "bg-red-600 hover:bg-red-500 text-white",
  };
  const sizes = {
    xs: "h-7 px-2.5 text-[11px] rounded-md",
    sm: "h-8 px-3 text-xs rounded-lg",
    md: "h-9 px-4 text-xs sm:text-sm rounded-lg",
  };

  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-1.5 font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
};

export const Badge: React.FC<
  React.HTMLAttributes<HTMLSpanElement> & {
    tone?: "neutral" | "blue" | "emerald" | "amber" | "red";
  }
> = ({ className, tone = "neutral", ...props }) => {
  const tones = {
    neutral: "bg-white/5 text-slate-300 border-white/10",
    blue: "bg-blue-500/15 text-blue-300 border-blue-400/30",
    emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
    amber: "bg-amber-500/15 text-amber-300 border-amber-400/30",
    red: "bg-red-500/15 text-red-300 border-red-400/30",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums",
        tones[tone],
        className
      )}
      {...props}
    />
  );
};

export const StudioCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "bg-[#111827]/90 backdrop-blur-md border border-white/[0.08] rounded-xl",
      className
    )}
    {...props}
  />
);
