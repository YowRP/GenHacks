import { useId, useState } from "react";
import { validBudget } from "./meetupApi";
import outingOptions from "./outingOptions.json";

export const meetupBudgets = [1800, 2000, 3000];
export const outingBudgets = [3000, 5500, 7500];
const maximum = outingOptions.maximumBudgetCents / 100;

export function BudgetField({ label, value, onChange, presets }: {
  label: string;
  value: number;
  onChange: (cents: number) => void;
  presets: number[];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const other = draft !== null || !presets.includes(value);
  const invalid = !validBudget(value);
  const amount = draft ?? (invalid ? "" : String(value / 100));
  const showError = invalid && amount !== "";

  return <div className="cv-budget-field">
    <label>{label}
      <select value={other ? "other" : value} onChange={(event) => {
        const next = event.currentTarget.value;
        setDraft(next === "other" ? "" : null);
        onChange(next === "other" ? -1 : Number(next));
      }}>
        {presets.map((cents) => <option key={cents} value={cents}>Up to S${cents / 100}</option>)}
        <option value="other">Other</option>
      </select>
    </label>
    {other && <>
      <label>Custom budget (S$)
        <input type="number" inputMode="decimal" min={0} max={maximum} step="0.01" required
          autoFocus={draft !== null} value={amount}
          aria-invalid={showError} aria-describedby={showError ? id : undefined}
          onChange={(event) => {
            const input = event.currentTarget;
            setDraft(input.value);
            onChange(input.validity.valid ? Math.round(input.valueAsNumber * 100) : -1);
          }} />
      </label>
      {showError && <small id={id}>Enter S$0 to S${maximum.toLocaleString("en-SG")} with up to two decimal places.</small>}
    </>}
  </div>;
}
