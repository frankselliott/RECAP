"use client";
import Link, { useLinkStatus } from "next/link";

/** Shows a small pulsing dot while its page loads, so a click never looks ignored. */
function Pending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className={`ml-1 inline-block h-1.5 w-1.5 rounded-full bg-mint-400 align-middle transition-opacity ${pending ? "animate-pulse opacity-100" : "opacity-0"}`} />;
}

export function NavLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={className}>
      {children}
      <Pending />
    </Link>
  );
}
