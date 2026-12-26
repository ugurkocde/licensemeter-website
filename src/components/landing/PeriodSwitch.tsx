export function PeriodSwitch({ name, label }: { name: string; label: string }) {
  return (
    <fieldset className="lm-switch">
      <legend className="sr-only">{label}</legend>
      <label>
        <input
          type="radio"
          name={name}
          value="month"
          defaultChecked
          className="sr-only"
        />
        Monthly
      </label>
      <label>
        <input type="radio" name={name} value="year" className="sr-only" />
        Yearly
      </label>
    </fieldset>
  );
}
