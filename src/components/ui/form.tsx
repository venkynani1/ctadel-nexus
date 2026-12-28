import { Eye, EyeOff } from "lucide-react";
import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn, type FormState } from "@/lib/utils";
import { Button } from "./button";
import { inputClass } from "./form-styles";

export function Field({
  label,
  hint,
  className,
  ...props
}: React.ComponentProps<"input"> & { label: string; hint?: string }) {
  const hintId = useId();
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1 block font-bold text-navy-800">{label}</span>
        <input className={inputClass} aria-describedby={hint && hintId} {...props} />
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A password that can be looked at while typing. */
export function PasswordField(
  props: React.ComponentProps<"input"> & { label: string; hint?: string },
) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative">
      <Field {...props} type={shown ? "text" : "password"} />
      <button
        type="button"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
        className="absolute top-7 right-0 flex size-10 cursor-pointer items-center justify-center text-muted hover:text-navy-800"
      >
        <Icon className="size-4.5" aria-hidden />
      </button>
    </div>
  );
}

export function TextAreaField({
  label,
  hint,
  className,
  ...props
}: React.ComponentProps<"textarea"> & { label: string; hint?: string }) {
  const hintId = useId();
  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1 block font-bold text-navy-800">{label}</span>
        <textarea
          rows={3}
          className={cn(inputClass, "h-auto py-2")}
          aria-describedby={hint && hintId}
          {...props}
        />
      </label>
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: React.ComponentProps<"select"> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-1 block font-bold text-navy-800">{label}</span>
      <select className={inputClass} {...props}>
        {children}
      </select>
    </label>
  );
}

export function Message({ state }: { state: FormState }) {
  if (state?.error)
    return (
      <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-bad">
        {state.error}
      </p>
    );
  if (state?.success)
    return (
      <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-good">
        {state.success}
      </p>
    );
  return null;
}

const never = () => () => {};
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/**
 * A form bound to an action, with its result and pending state.
 * Fields stay disabled until the page is interactive: React would otherwise drop a
 * dropdown choice made earlier. Entries are kept after an error.
 */
export function ActionForm({
  action,
  submit,
  pendingLabel,
  variant,
  resetOnSuccess,
  readOnly,
  className,
  children,
}: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  submit: string;
  pendingLabel: string;
  variant?: "primary" | "outline" | "danger";
  resetOnSuccess?: boolean;
  /** Shows the values without a way to change them. */
  readOnly?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const hydrated = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.success) form.current?.reset();
  }, [resetOnSuccess, state]);
  return (
    <form
      ref={form}
      method="post"
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <fieldset disabled={!hydrated || readOnly} className="min-w-0 space-y-4">
        {children}
        <Message state={state} />
        {!readOnly && (
          <Button type="submit" variant={variant} disabled={pending}>
            {pending ? pendingLabel : submit}
          </Button>
        )}
      </fieldset>
    </form>
  );
}
