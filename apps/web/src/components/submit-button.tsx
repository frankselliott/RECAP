"use client";
import { useFormStatus } from "react-dom";

/** A submit button that is disabled, and says what is happening, while its form is being sent. */
export function SubmitButton({ children, pending, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { pending: string }) {
  const status = useFormStatus();
  return (
    <button type="submit" {...rest} disabled={status.pending || rest.disabled} aria-disabled={status.pending || rest.disabled} className={className}>
      {status.pending ? pending : children}
    </button>
  );
}
