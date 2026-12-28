import type { AiConfig } from "@/worker/ai/client";
import { Field, SelectField } from "./ui/form";

export function AiFields({ config, hint }: { config: AiConfig | null; hint: string | null }) {
  return (
    <div className="group space-y-4">
      <SelectField label="Provider" name="provider" defaultValue={config?.provider ?? "anthropic"}>
        <option value="anthropic">Anthropic Claude</option>
        <option value="compatible">Another provider with an OpenAI-compatible address</option>
      </SelectField>
      <Field
        label="Provider address"
        name="baseUrl"
        defaultValue={config?.baseUrl ?? ""}
        placeholder="https://api.example.com/v1"
        className="group-has-[option[value=anthropic]:checked]:hidden"
        hint="The model must support images and JSON schema output."
      />
      <Field
        label="Model"
        name="model"
        defaultValue={config?.model ?? "claude-opus-5-6"}
        required
        hint="For Claude, claude-opus-5-6 is the most capable of these. claude-sonnet-5-6 and claude-haiku-5-5 cost less."
      />
      <Field
        label="API key"
        name="apiKey"
        type="password"
        autoComplete="off"
        hint={
          hint
            ? `Leave blank to keep the key ending in ${hint}.`
            : "Stored encrypted. Only the last four characters are shown again."
        }
      />
    </div>
  );
}
